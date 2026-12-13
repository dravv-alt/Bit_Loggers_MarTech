import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:bit_loggers_app/main.dart';
import 'package:bit_loggers_app/models/models.dart';
import 'package:bit_loggers_app/services/api_service.dart';
import 'package:bit_loggers_app/services/secure_token_store.dart';

void main() {
  testWidgets('Bit Loggers App opens Auth Onboarding cleanly when signed out on mobile viewport', (WidgetTester tester) async {
    tester.view.physicalSize = const Size(800, 1800);
    tester.view.devicePixelRatio = 2.0;
    addTearDown(tester.view.resetPhysicalSize);

    final signedOutApi = ApiService(tokenStore: InMemoryTokenStore());
    await tester.pumpWidget(BitLoggersApp(api: signedOutApi));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.text('CampaignGrid'), findsWidgets);
    expect(find.text('Sign in'), findsWidgets);
  });

  testWidgets('Bit Loggers App launches V3 Shell cleanly when authenticated on mobile viewport', (WidgetTester tester) async {
    tester.view.physicalSize = const Size(800, 1800);
    tester.view.devicePixelRatio = 2.0;
    addTearDown(tester.view.resetPhysicalSize);

    final signedInApi = ApiService(tokenStore: InMemoryTokenStore())
      ..currentUser = User(
        id: 'usr-owner-1',
        name: 'Devon Brooks',
        email: 'devon@bitloggers.com',
        role: 'org_owner',
        orgId: 'org-demo-bitloggers',
      );
    await tester.pumpWidget(BitLoggersApp(api: signedInApi, skipAuthGate: true));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.text('Pipeline'), findsWidgets);
  });
}
