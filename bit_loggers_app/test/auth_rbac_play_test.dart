import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:bit_loggers_app/models/models.dart';
import 'package:bit_loggers_app/services/api_service.dart';
import 'package:bit_loggers_app/services/secure_token_store.dart';
import 'package:bit_loggers_app/state/campaign_state_machine.dart';
import 'package:bit_loggers_app/v3/v3_auth_onboarding.dart';
import 'package:bit_loggers_app/v3/v3_org_settings_sheet.dart';
import 'package:bit_loggers_app/v3/v3_tokens.dart';

void main() {
  group('Prod Fix #6 — Single-Flight JWT Refresh & TokenStore', () {
    test('coalesces concurrent 401 responses into a single /api/auth/refresh call', () async {
      int refreshCalls = 0;
      int protectedCalls = 0;
      final tokenStore = InMemoryTokenStore(
        const StoredAuthTokens(
          accessToken: 'expired-jwt-token',
          refreshToken: 'valid-refresh-1',
          activeOrgId: 'org-alpha',
          userId: 'usr-owner-1',
        ),
      );

      final client = MockClient((req) async {
        if (req.url.path == '/api/auth/refresh') {
          refreshCalls++;
          await Future<void>.delayed(const Duration(milliseconds: 25));
          return http.Response(
            jsonEncode({
              'user': {
                'user_id': 'usr-owner-1',
                'name': 'Devon Brooks',
                'email': 'devon@acme.io',
                'role': 'org_owner',
                'org_id': 'org-alpha',
              },
              'organization': {
                'org_id': 'org-alpha',
                'name': 'Acme Alpha',
                'slug': 'acme-alpha',
                'spend_ceiling_usd': 75000,
              },
              'accessToken': 'fresh-jwt-token',
              'refreshToken': 'rotated-refresh-2',
              'expiresIn': 900,
            }),
            200,
          );
        }

        if (req.url.path == '/api/campaigns') {
          protectedCalls++;
          final authHdr = req.headers['Authorization'];
          if (authHdr != 'Bearer fresh-jwt-token') {
            return http.Response(
              jsonEncode({'error': {'code': 'TOKEN_EXPIRED', 'message': 'Expired'}}),
              401,
            );
          }
          return http.Response(jsonEncode({'campaigns': []}), 200);
        }

        return http.Response('{}', 404);
      });

      final api = ApiService(
        httpClient: client,
        tokenStore: tokenStore,
        overrideBaseUrl: 'https://api.campaigngrid.io',
      );

      final results = await Future.wait([
        api.getCampaigns(),
        api.getCampaigns(),
        api.getCampaigns(),
      ]);

      expect(results.length, 3);
      expect(refreshCalls, 1, reason: 'Concurrent 401s must coalesce into one refresh POST');
      expect(protectedCalls, 6, reason: '3 initial 401 attempts + 3 authenticated retries');
      final persisted = await tokenStore.read();
      expect(persisted?.accessToken, 'fresh-jwt-token');
      expect(persisted?.refreshToken, 'rotated-refresh-2');
      expect(api.currentOrganization?.spendCeilingUsd, 75000.0);
    });

    test('revoked refresh token clears TokenStore and notifies auth expiry', () async {
      bool expiredNotified = false;
      final tokenStore = InMemoryTokenStore(
        const StoredAuthTokens(
          accessToken: 'stale-jwt',
          refreshToken: 'revoked-refresh',
          activeOrgId: 'org-alpha',
          userId: 'usr-1',
        ),
      );

      final client = MockClient((req) async {
        if (req.url.path == '/api/auth/refresh') {
          return http.Response(
            jsonEncode({'error': {'code': 'TOKEN_REUSED', 'message': 'Revoked'}}),
            401,
          );
        }
        return http.Response(
          jsonEncode({'error': {'code': 'UNAUTHORIZED', 'message': 'Expired'}}),
          401,
        );
      });

      final api = ApiService(
        httpClient: client,
        tokenStore: tokenStore,
        overrideBaseUrl: 'https://api.campaigngrid.io',
      );
      api.subscribeAuthExpired(() => expiredNotified = true);

      await expectLater(
        () => api.getCampaigns(),
        throwsA(isA<WorkflowApiException>()),
      );
      expect(expiredNotified, isTrue);
      expect(await tokenStore.read(), isNull);
    });
  });

  group('Prod Fix #6 — 7-Role x 9-Domain RBAC Matrix Parity', () {
    Campaign buildCamp({
      required String status,
      double budget = 25000,
      String ownerId = 'usr-contrib-1',
      bool clientGateEnabled = false,
    }) {
      return Campaign(
        campaignId: 'cmp-rbac-1',
        title: 'RBAC Matrix Probe',
        ownerId: ownerId,
        ownerName: 'Alice Contributor',
        status: status,
        currentVersionId: 'ver-1',
        clientId: 'client-acme',
        clientGateEnabled: clientGateEnabled,
        budget: budget,
        currentVersion: CampaignVersion(
          versionId: 'ver-1',
          campaignId: 'cmp-rbac-1',
          versionNo: 1,
          objective: 'Launch',
          targetAudience: 'Lookalike',
          channel: 'Social',
          budget: budget,
          kpiProjected: KpiMetrics.fromJson(null),
          createdBy: ownerId,
          createdAt: '2026-12-01T00:00:00Z',
        ),
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      );
    }

    test('distinguishes org_owner from org_admin and workspace_manager Tier-1 spend cap', () {
      final owner = User(id: 'u-own', name: 'Owner', email: 'o@x.io', role: 'org_owner');
      final admin = User(id: 'u-adm', name: 'Admin', email: 'a@x.io', role: 'org_admin');
      final mgr = User(id: 'u-mgr', name: 'Manager', email: 'm@x.io', role: 'workspace_manager');

      final ownerCaps = CampaignStateMachine.evaluateOrgCapabilities(owner);
      final adminCaps = CampaignStateMachine.evaluateOrgCapabilities(admin);
      expect(ownerCaps.canDeleteOrg, isTrue);
      expect(adminCaps.canDeleteOrg, isFalse);
      expect(adminCaps.canManageBillingSso, isTrue);

      final underCapCaps = CampaignStateMachine.evaluate(
        buildCamp(status: 'Submitted', budget: 25000),
        mgr,
        spendCeilingUsd: 50000,
      );
      final overCapCaps = CampaignStateMachine.evaluate(
        buildCamp(status: 'Submitted', budget: 80000),
        mgr,
        spendCeilingUsd: 50000,
      );
      final adminOverride = CampaignStateMachine.evaluate(
        buildCamp(status: 'Submitted', budget: 80000),
        admin,
        spendCeilingUsd: 50000,
      );

      expect(underCapCaps.canReview, isTrue);
      expect(overCapCaps.canReview, isFalse);
      expect(overCapCaps.reviewBlockedReason, contains('Tier-1 manager'));
      expect(adminOverride.canReview, isTrue);
    });

    test('enforces client_guest isolation, stakeholder read-only, and analytics visibility', () {
      final client = User(
        id: 'u-cli',
        name: 'Client',
        email: 'c@brand.io',
        role: 'client_guest',
        assignedClientIds: const ['client-acme'],
      );
      final outsider = User(
        id: 'u-cli-2',
        name: 'Other Client',
        email: 'c2@other.io',
        role: 'client_guest',
        assignedClientIds: const ['client-other'],
      );
      final stakeholder = User(
        id: 'u-stk',
        name: 'Stakeholder',
        email: 's@x.io',
        role: 'stakeholder',
      );
      final contributor = User(
        id: 'u-con',
        name: 'Contributor',
        email: 'con@x.io',
        role: 'contributor',
      );

      final clientOrgCaps = CampaignStateMachine.evaluateOrgCapabilities(client);
      final stakeholderOrgCaps = CampaignStateMachine.evaluateOrgCapabilities(stakeholder);
      final contribOrgCaps = CampaignStateMachine.evaluateOrgCapabilities(contributor);

      expect(clientOrgCaps.canViewInternalNotes, isFalse);
      expect(clientOrgCaps.canViewCrossClientAnalytics, isFalse);
      expect(stakeholderOrgCaps.canViewCrossClientAnalytics, isTrue);
      expect(stakeholderOrgCaps.canPostClientComments, isFalse);
      expect(stakeholderOrgCaps.canPostInternalNotes, isFalse);
      expect(contribOrgCaps.canViewCrossClientAnalytics, isFalse);

      expect(
        CampaignStateMachine.evaluate(
          buildCamp(status: 'Submitted', clientGateEnabled: true),
          client,
        ).canReview,
        isTrue,
      );
      expect(
        CampaignStateMachine.evaluate(
          buildCamp(status: 'Submitted', clientGateEnabled: false),
          outsider,
        ).canReview,
        isFalse,
      );
      expect(
        CampaignStateMachine.evaluate(
          buildCamp(status: 'Scheduled', ownerId: 'u-own'),
          contributor,
        ).canComplete,
        isFalse,
      );
    });
  });

  group('Prod Fix #6 — Apple HIG Auth & Governance Widgets', () {
    testWidgets('V3AuthOnboardingScreen renders Sign In and switches to Join Invite via token', (tester) async {
      tester.view.physicalSize = const Size(1000, 1800);
      tester.view.devicePixelRatio = 2.0;
      addTearDown(tester.view.resetPhysicalSize);

      final api = ApiService(tokenStore: InMemoryTokenStore());
      await tester.pumpWidget(
        MaterialApp(
          home: V3AuthOnboardingScreen(
            api: api,
            palette: V3Palette.light,
            isDark: false,
            onToggleDark: (_) {},
            onAuthenticated: (_) {},
            initialInviteToken: 'inv-tok-777',
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Accept invite & join workspace'), findsOneWidget);
      expect(find.text('inv-tok-777'), findsOneWidget);
    });

    testWidgets('V3OrgSettingsSheet exposes Delete Organization to Org Owner only', (tester) async {
      tester.view.physicalSize = const Size(1280, 1600);
      tester.view.devicePixelRatio = 2.0;
      addTearDown(tester.view.resetPhysicalSize);

      final ownerApi = ApiService(tokenStore: InMemoryTokenStore())
        ..currentUser = User(
          id: 'u-own',
          name: 'Devon Brooks',
          email: 'devon@x.io',
          role: 'org_owner',
          orgId: 'org-1',
        );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: V3OrgSettingsSheet(
              api: ownerApi,
              palette: V3Palette.light,
              isDark: false,
              onToggleDark: (_) {},
              activeVersion: 'v3',
              onSwitchVersion: (_) {},
              onWorkspaceUpdated: () async {},
              onSignedOut: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Delete organization'), findsOneWidget);

      final adminApi = ApiService(tokenStore: InMemoryTokenStore())
        ..currentUser = User(
          id: 'u-adm',
          name: 'Sarah Jenkins',
          email: 'sarah@x.io',
          role: 'org_admin',
          orgId: 'org-1',
        );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: V3OrgSettingsSheet(
              api: adminApi,
              palette: V3Palette.light,
              isDark: false,
              onToggleDark: (_) {},
              activeVersion: 'v3',
              onSwitchVersion: (_) {},
              onWorkspaceUpdated: () async {},
              onSignedOut: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Delete organization'), findsNothing);
    });
  });
}
