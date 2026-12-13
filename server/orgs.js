import crypto from 'node:crypto';
import { authError, generateOpaqueToken, hashToken, isValidEmail, normalizeEmail } from './auth.js';
import { ORG_ROLES, evaluateOrgCapabilities, normalizeRole } from './state-machines.js';

const INVITE_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export class OrganizationService {
  constructor(db, outbox = null) {
    this.db = db;
    this.outbox = outbox;
  }

  _id(prefix) {
    return `${prefix}-${crypto.randomUUID().slice(0, 10)}`;
  }

  _parseJson(val, fallback) {
    if (!val) return fallback;
    if (typeof val === 'string') {
      try {
        return JSON.parse(val);
      } catch (_) {
        return fallback;
      }
    }
    return val;
  }

  _assertCanManageRole(actor, requestedRole = null, existingTargetRole = null) {
    const actorCaps = evaluateOrgCapabilities(actor);
    const actorRole = actorCaps.role;
    const scope = actorCaps.team_management_scope;

    if (scope === 'none') {
      throw authError(403, 'FORBIDDEN', `Role "${actorCaps.role_label}" cannot manage teams or member roles.`);
    }

    const reqNorm = requestedRole ? normalizeRole(requestedRole) : null;
    const curNorm = existingTargetRole ? normalizeRole(existingTargetRole) : null;

    if (actorRole === 'org_admin') {
      if (curNorm === 'org_owner') {
        throw authError(403, 'FORBIDDEN', 'Org Admin cannot modify or demote an Org Owner.');
      }
      if (reqNorm === 'org_owner') {
        throw authError(403, 'FORBIDDEN', 'Only an Org Owner can promote another Org Owner.');
      }
    }

    if (actorRole === 'workspace_manager') {
      if (curNorm && ['org_owner', 'org_admin', 'workspace_manager'].includes(curNorm)) {
        throw authError(403, 'FORBIDDEN', 'Workspace Manager cannot modify peers or senior organization administrators.');
      }
      if (reqNorm && ['org_owner', 'org_admin', 'workspace_manager'].includes(reqNorm)) {
        throw authError(403, 'FORBIDDEN', 'Workspace Manager can only assign Contributor, Reviewer, External Client, or Stakeholder roles.');
      }
    }
  }

  async getCurrentOrganization(orgId, user) {
    const res = await this.db.query(`SELECT * FROM organizations WHERE org_id = $1`, [orgId]);
    const org = res.rows[0];
    if (!org) {
      throw authError(404, 'ORG_NOT_FOUND', 'Workspace organization does not exist.');
    }
    const ceiling = Number(org.spend_ceiling_usd || 50000);
    return {
      organization: {
        ...org,
        spend_ceiling_usd: ceiling,
        approval_policy: this._parseJson(org.approval_policy, {}),
      },
      capabilities: evaluateOrgCapabilities(user, { spendCeilingUsd: ceiling }),
    };
  }

  async updateOrganization(orgId, actor, patch = {}) {
    const actorCaps = evaluateOrgCapabilities(actor);
    if (!actorCaps.can_manage_billing_sso) {
      throw authError(403, 'FORBIDDEN', 'Only Org Owner or Org Admin can update organization governance & spend policies.');
    }

    const currentRes = await this.db.query(`SELECT * FROM organizations WHERE org_id = $1`, [orgId]);
    const current = currentRes.rows[0];
    if (!current) {
      throw authError(404, 'ORG_NOT_FOUND', 'Organization not found.');
    }

    const nextName = patch.name !== undefined ? String(patch.name).trim() : current.name;
    if (!nextName || nextName.length < 2) {
      throw authError(400, 'INVALID_ORG_NAME', 'Organization name must be at least 2 characters.');
    }
    const nextIndustry = patch.industry !== undefined ? String(patch.industry).trim() : current.industry;
    const nextCurrency = patch.default_currency !== undefined ? String(patch.default_currency).trim().toUpperCase().slice(0, 8) : current.default_currency;
    const nextCeiling =
      patch.spend_ceiling_usd !== undefined
        ? Math.max(1000, Number(patch.spend_ceiling_usd) || Number(current.spend_ceiling_usd))
        : Number(current.spend_ceiling_usd);
    const mergedPolicy = {
      ...this._parseJson(current.approval_policy, {}),
      ...(patch.approval_policy && typeof patch.approval_policy === 'object' ? patch.approval_policy : {}),
    };

    const updatedRes = await this.db.query(
      `UPDATE organizations
       SET name = $1, industry = $2, default_currency = $3, spend_ceiling_usd = $4, approval_policy = $5, updated_at = NOW()
       WHERE org_id = $6
       RETURNING *`,
      [nextName, nextIndustry, nextCurrency, nextCeiling, JSON.stringify(mergedPolicy), orgId],
    );
    const org = updatedRes.rows[0];
    return {
      organization: {
        ...org,
        spend_ceiling_usd: Number(org.spend_ceiling_usd),
        approval_policy: this._parseJson(org.approval_policy, {}),
      },
      capabilities: evaluateOrgCapabilities(actor, { spendCeilingUsd: Number(org.spend_ceiling_usd) }),
    };
  }

  async deleteOrganization(orgId, actor) {
    const actorCaps = evaluateOrgCapabilities(actor);
    if (!actorCaps.can_delete_org) {
      throw authError(403, 'ORG_DELETE_FORBIDDEN', 'Only the Org Owner can permanently delete an organization. Org Admins cannot delete the organization.');
    }
    return this.db.withTransaction(async (client) => {
      const res = await client.query(`DELETE FROM organizations WHERE org_id = $1 RETURNING org_id, name`, [orgId]);
      if (res.rows.length === 0) {
        throw authError(404, 'ORG_NOT_FOUND', 'Organization not found.');
      }
      return { deleted: true, org_id: res.rows[0].org_id, name: res.rows[0].name };
    });
  }

  async listTeams(orgId) {
    const res = await this.db.query(
      `SELECT t.*, lu.name as lead_name,
              COUNT(m.membership_id) FILTER (WHERE m.status = 'active') as member_count
       FROM teams t
       LEFT JOIN users lu ON t.lead_user_id = lu.user_id
       LEFT JOIN org_memberships m ON t.team_id = m.team_id
       WHERE t.org_id = $1
       GROUP BY t.team_id, lu.name
       ORDER BY t.name ASC`,
      [orgId],
    );
    return res.rows.map((r) => ({ ...r, member_count: Number(r.member_count || 0) }));
  }

  async createTeam(orgId, actor, { name, department = 'Marketing', leadUserId = null }) {
    this._assertCanManageRole(actor);
    const cleanName = String(name || '').trim();
    if (!cleanName || cleanName.length < 2) {
      throw authError(400, 'INVALID_TEAM_NAME', 'Team name must be at least 2 characters.');
    }
    const teamId = this._id('team');
    const res = await this.db.query(
      `INSERT INTO teams (team_id, org_id, name, department, lead_user_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [teamId, orgId, cleanName, String(department || 'Marketing').trim(), leadUserId || null],
    );
    return res.rows[0];
  }

  async listMembers(orgId) {
    const res = await this.db.query(
      `SELECT m.membership_id, m.org_id, m.user_id, m.team_id, m.role, m.title, m.reports_to_user_id,
              m.assigned_client_ids, m.status, m.created_at,
              u.name, u.email, u.email_verified, u.avatar_url,
              t.name as team_name, t.department as team_department,
              mgr.name as manager_name
       FROM org_memberships m
       JOIN users u ON m.user_id = u.user_id
       LEFT JOIN teams t ON m.team_id = t.team_id
       LEFT JOIN users mgr ON m.reports_to_user_id = mgr.user_id
       WHERE m.org_id = $1 AND u.status != 'deleted'
       ORDER BY m.created_at ASC`,
      [orgId],
    );
    return res.rows.map((r) => {
      const roleNorm = normalizeRole(r.role);
      return {
        ...r,
        id: r.user_id,
        role: roleNorm,
        role_label: ORG_ROLES[roleNorm]?.label || r.role,
        rank: ORG_ROLES[roleNorm]?.rank || 100,
        assigned_client_ids: this._parseJson(r.assigned_client_ids, []),
      };
    });
  }

  async updateMember(orgId, actor, targetUserId, patch = {}) {
    return this.db.withTransaction(async (client) => {
      const memRes = await client.query(
        `SELECT * FROM org_memberships WHERE org_id = $1 AND user_id = $2`,
        [orgId, targetUserId],
      );
      const target = memRes.rows[0];
      if (!target) {
        throw authError(404, 'MEMBER_NOT_FOUND', 'Organization member not found.');
      }

      const nextRole = patch.role !== undefined ? normalizeRole(patch.role) : normalizeRole(target.role);
      this._assertCanManageRole(actor, nextRole, target.role);

      // Guard against leaving zero active Org Owners
      if (normalizeRole(target.role) === 'org_owner' && (nextRole !== 'org_owner' || patch.status === 'suspended')) {
        const otherOwners = await client.query(
          `SELECT COUNT(*) as cnt FROM org_memberships
           WHERE org_id = $1 AND user_id != $2 AND status = 'active' AND role IN ('org_owner', 'owner')`,
          [orgId, targetUserId],
        );
        if (Number(otherOwners.rows[0]?.cnt || 0) === 0) {
          throw authError(409, 'SOLE_OWNER_LOCK', 'Organization must retain at least one active Org Owner.');
        }
      }

      const nextTeamId = patch.team_id !== undefined ? patch.team_id : target.team_id;
      const nextMgr = patch.reports_to_user_id !== undefined ? patch.reports_to_user_id : target.reports_to_user_id;
      const nextTitle = patch.title !== undefined ? patch.title : target.title;
      const nextClients =
        patch.assigned_client_ids !== undefined
          ? JSON.stringify(Array.isArray(patch.assigned_client_ids) ? patch.assigned_client_ids : [])
          : JSON.stringify(this._parseJson(target.assigned_client_ids, []));
      const nextStatus = patch.status === 'suspended' ? 'suspended' : patch.status === 'active' ? 'active' : target.status;

      const updatedRes = await client.query(
        `UPDATE org_memberships
         SET role = $1, team_id = $2, reports_to_user_id = $3, title = $4, assigned_client_ids = $5::jsonb, status = $6, updated_at = NOW()
         WHERE membership_id = $7
         RETURNING *`,
        [nextRole, nextTeamId || null, nextMgr || null, nextTitle || null, nextClients, nextStatus, target.membership_id],
      );

      await client.query(`UPDATE users SET role = $1 WHERE user_id = $2`, [nextRole, targetUserId]);

      if (nextStatus === 'suspended') {
        await client.query(`UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = $1 AND org_id = $2 AND revoked_at IS NULL`, [targetUserId, orgId]);
      }

      const row = updatedRes.rows[0];
      return {
        ...row,
        role: normalizeRole(row.role),
        role_label: ORG_ROLES[normalizeRole(row.role)]?.label,
        assigned_client_ids: this._parseJson(row.assigned_client_ids, []),
      };
    });
  }

  async listInvitations(orgId, actor) {
    this._assertCanManageRole(actor);
    const res = await this.db.query(
      `SELECT i.invite_id, i.org_id, i.team_id, i.email, i.target_role, i.status, i.expires_at, i.accepted_at, i.created_at,
              u.name as invited_by_name, t.name as team_name
       FROM team_invitations i
       JOIN users u ON i.invited_by = u.user_id
       LEFT JOIN teams t ON i.team_id = t.team_id
       WHERE i.org_id = $1
       ORDER BY i.created_at DESC`,
      [orgId],
    );
    return res.rows.map((r) => ({
      ...r,
      target_role_label: ORG_ROLES[normalizeRole(r.target_role)]?.label || r.target_role,
    }));
  }

  async createInvitation(orgId, actor, { email, targetRole = 'contributor', teamId = null }) {
    const cleanEmail = normalizeEmail(email);
    if (!isValidEmail(cleanEmail)) {
      throw authError(400, 'INVALID_EMAIL', 'Please enter a valid work email address.');
    }
    const roleNorm = normalizeRole(targetRole);
    if (roleNorm === 'org_owner') {
      throw authError(400, 'INVALID_INVITE_ROLE', 'Direct team invitations cannot grant Org Owner; invite as Org Admin and transfer ownership afterward.');
    }
    this._assertCanManageRole(actor, roleNorm, null);

    return this.db.withTransaction(async (client) => {
      const orgRes = await client.query(`SELECT name FROM organizations WHERE org_id = $1`, [orgId]);
      const orgName = orgRes.rows[0]?.name || 'CampaignGrid Workspace';

      const rawToken = generateOpaqueToken(24);
      const digest = hashToken(rawToken);
      const inviteId = this._id('inv');
      const expiresAt = new Date(Date.now() + INVITE_TTL_SECONDS * 1000).toISOString();

      await client.query(
        `INSERT INTO team_invitations (invite_id, org_id, team_id, email, target_role, token_hash, invited_by, status, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING', $8)`,
        [inviteId, orgId, teamId || null, cleanEmail, roleNorm, digest, actor.id, expiresAt],
      );

      const appUrl = String(process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
      const inviteLink = appUrl ? ` Join link: ${appUrl}/?invite=${rawToken}` : '';
      await client.query(
        `INSERT INTO outbox_events (event_id, org_id, event_type, payload, status, created_at, next_retry_at)
         VALUES ($1, $2, 'TEAM_INVITATION_EMAIL', $3, 'PENDING', NOW(), NOW())`,
        [
          this._id('outbox'),
          orgId,
          JSON.stringify({
            recipients: [actor.id],
            recipient_emails: [cleanEmail],
            title: `Invitation to join ${orgName}`,
            message: `${actor.name} invited you as ${ORG_ROLES[roleNorm]?.label || roleNorm}. Invite token: ${rawToken}${inviteLink}`,
          }),
        ],
      );

      return {
        invite_id: inviteId,
        org_id: orgId,
        team_id: teamId || null,
        email: cleanEmail,
        target_role: roleNorm,
        target_role_label: ORG_ROLES[roleNorm]?.label,
        status: 'PENDING',
        expires_at: expiresAt,
        ...(process.env.NODE_ENV !== 'production' ? { invite_token: rawToken } : {}),
      };
    });
  }

  async revokeInvitation(orgId, actor, inviteId) {
    this._assertCanManageRole(actor);
    const res = await this.db.query(
      `UPDATE team_invitations SET status = 'REVOKED'
       WHERE invite_id = $1 AND org_id = $2 AND status = 'PENDING'
       RETURNING invite_id`,
      [inviteId, orgId],
    );
    if (res.rows.length === 0) {
      throw authError(404, 'INVITE_NOT_FOUND', 'Pending invitation not found.');
    }
    return { revoked: true, invite_id: inviteId };
  }

  async acceptInvitation(user, { inviteToken }) {
    if (!inviteToken) {
      throw authError(400, 'MISSING_INVITE_TOKEN', 'Invitation token is required.');
    }
    const digest = hashToken(inviteToken);
    return this.db.withTransaction(async (client) => {
      const res = await client.query(`SELECT * FROM team_invitations WHERE token_hash = $1`, [digest]);
      const inv = res.rows[0];
      if (!inv || inv.status !== 'PENDING') {
        throw authError(400, 'INVALID_INVITE', 'Invitation is invalid or has already been claimed.');
      }
      if (new Date(inv.expires_at) <= new Date()) {
        await client.query(`UPDATE team_invitations SET status = 'EXPIRED' WHERE invite_id = $1`, [inv.invite_id]);
        throw authError(400, 'INVITE_EXPIRED', 'Invitation has expired.');
      }
      if (normalizeEmail(inv.email) !== normalizeEmail(user.email)) {
        throw authError(403, 'INVITE_EMAIL_MISMATCH', `Invitation is bound to ${inv.email}.`);
      }

      const memId = this._id('mem');
      await client.query(
        `INSERT INTO org_memberships (membership_id, org_id, user_id, team_id, role, status)
         VALUES ($1, $2, $3, $4, $5, 'active')
         ON CONFLICT (org_id, user_id) DO UPDATE SET role = EXCLUDED.role, team_id = COALESCE(EXCLUDED.team_id, org_memberships.team_id), status = 'active'`,
        [memId, inv.org_id, user.id, inv.team_id || null, normalizeRole(inv.target_role)],
      );
      await client.query(`UPDATE team_invitations SET status = 'ACCEPTED', accepted_at = NOW() WHERE invite_id = $1`, [inv.invite_id]);
      return { joined: true, org_id: inv.org_id, role: normalizeRole(inv.target_role) };
    });
  }
}
