import crypto from 'node:crypto';
import { DIAGNOSTIC_EVENTS } from './diagnostics.js';
import { OUTBOX_DELIVERY_MACHINE } from './state-machines.js';

export class EmailService {
  constructor({
    isFailing = false,
    providerName = 'MockSMTP',
    webhookUrl = process.env.OUTBOX_WEBHOOK_URL || '',
    webhookSecret = process.env.OUTBOX_WEBHOOK_SECRET || '',
    fetchImpl = fetch,
  } = {}) {
    this.isFailing = isFailing;
    this.webhookUrl = String(webhookUrl || '').trim();
    this.webhookSecret = String(webhookSecret || '').trim();
    this.fetchImpl = fetchImpl;
    this.providerName = this.webhookUrl ? 'WebhookMailer' : providerName;
  }

  setFailing(failing) {
    this.isFailing = Boolean(failing);
    console.log(`[EMAIL SERVICE] Provider ${this.providerName} failure simulation: ${this.isFailing ? 'ON' : 'OFF'}`);
  }

  async send({ to, subject, body, metadata = {} } = {}) {
    if (this.isFailing) {
      const err = new Error(`EmailProviderGatewayTimeout: ${this.providerName} unreachable`);
      err.code = 'EMAIL_GATEWAY_TIMEOUT';
      throw err;
    }

    if (this.webhookUrl) {
      const headers = { 'Content-Type': 'application/json' };
      if (this.webhookSecret) {
        headers.Authorization = `Bearer ${this.webhookSecret}`;
      }
      const res = await this.fetchImpl(this.webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          to: Array.isArray(to) ? to : [to].filter(Boolean),
          subject,
          body,
          metadata,
          sent_at: new Date().toISOString(),
        }),
      });
      if (!res || !res.ok) {
        const err = new Error(
          `EmailWebhookDeliveryFailed: HTTP ${res?.status || 'UNKNOWN'} from transactional mail webhook`,
        );
        err.code = `EMAIL_WEBHOOK_HTTP_${res?.status || 'ERROR'}`;
        throw err;
      }
      return {
        messageId: `msg-${crypto.randomUUID().slice(0, 8)}`,
        provider: 'WebhookMailer',
        deliveredAt: new Date().toISOString(),
      };
    }

    return {
      messageId: `msg-${crypto.randomUUID().slice(0, 8)}`,
      provider: this.providerName,
      deliveredAt: new Date().toISOString()
    };
  }
}

export class OutboxService {
  constructor(db, diagnostics, emailService = null) {
    this.db = db;
    this.diagnostics = diagnostics;
    this.emailService = emailService || new EmailService();
    this.maxAttempts = OUTBOX_DELIVERY_MACHINE.maxAttempts;
    this._isPolling = false;
  }

  get isEmailServiceFailing() {
    return this.emailService.isFailing;
  }

  set isEmailServiceFailing(val) {
    this.emailService.setFailing(val);
  }

  setEmailService(emailService) {
    this.emailService = emailService;
  }

  setEmailFailing(failing) {
    this.emailService.setFailing(failing);
  }

  async _claimBatch({ force = false, batchSize = 20 } = {}) {
    const claimSql = force
      ? `
        WITH claimed AS (
          SELECT event_id
          FROM outbox_events
          WHERE status IN ('PENDING', 'FAILED')
             OR (status = 'PROCESSING' AND (locked_at IS NULL OR locked_at < NOW() - INTERVAL '2 minutes'))
          ORDER BY created_at ASC
          LIMIT $1
          FOR UPDATE SKIP LOCKED
        )
        UPDATE outbox_events o
        SET status = 'PROCESSING',
            locked_at = NOW()
        FROM claimed c
        WHERE o.event_id = c.event_id
        RETURNING o.*
      `
      : `
        WITH claimed AS (
          SELECT event_id
          FROM outbox_events
          WHERE (
            (status = 'PENDING' OR (status = 'FAILED' AND attempts < max_attempts))
            AND next_retry_at <= NOW()
          )
             OR (status = 'PROCESSING' AND (locked_at IS NULL OR locked_at < NOW() - INTERVAL '2 minutes'))
          ORDER BY created_at ASC
          LIMIT $1
          FOR UPDATE SKIP LOCKED
        )
        UPDATE outbox_events o
        SET status = 'PROCESSING',
            locked_at = NOW()
        FROM claimed c
        WHERE o.event_id = c.event_id
        RETURNING o.*
      `;

    if (typeof this.db.withTransaction === 'function') {
      return await this.db.withTransaction(async (client) => {
        const res = await client.query(claimSql, [batchSize]);
        return res.rows || [];
      });
    }
    const res = await this.db.query(claimSql, [batchSize]);
    return res.rows || [];
  }

  // Poll and process due outbox events atomically using PostgreSQL FOR UPDATE SKIP LOCKED
  async processPendingEvents(options = {}) {
    const force = options.force === true;
    if (this._isPolling && !force) {
      return [];
    }

    this._isPolling = true;
    try {
      const batchSize = Math.max(1, Math.min(Number(options.batchSize) || 20, 100));
      const events = await this._claimBatch({ force, batchSize });
      if (events.length === 0) return [];

      const results = [];

      for (const evt of events) {
        let payload = evt.payload;
        if (typeof payload === 'string') {
          try {
            payload = JSON.parse(payload);
          } catch (_) {
            payload = {};
          }
        }

        const { recipients = [], title, message, campaign_id, correlation_id } = payload;
        const orgId = evt.org_id || payload.org_id || 'org-demo-bitloggers';
        let allChannelsSucceeded = true;
        let failureReason = null;
        const notifTitle = title || evt.event_type;
        const notifBody = message || '';

        for (const recipientId of recipients) {
          // 1. Dispatch external email channel cleanly
          try {
            await this.emailService.send({
              to: recipientId,
              subject: notifTitle,
              body: notifBody,
              metadata: { campaign_id, correlation_id, org_id: orgId }
            });
          } catch (emailErr) {
            allChannelsSucceeded = false;
            failureReason = emailErr.message || 'EmailProviderGatewayTimeout: SMTP server unreachable';
          }

          // 2. Insert durable in-app notification once per recipient/event without duplicating across retries
          try {
            const existing = await this.db.query(
              `SELECT 1 FROM notifications
               WHERE org_id = $1
                 AND recipient_id = $2
                 AND event_type = $3
                 AND title = $4
                 AND (($5::varchar IS NULL AND campaign_id IS NULL) OR campaign_id = $5)
               LIMIT 1`,
              [orgId, recipientId, evt.event_type, notifTitle, campaign_id || null]
            );
            if (existing.rows.length === 0) {
              const notifId = 'notif-' + crypto.randomUUID().slice(0, 8);
              await this.db.query(
                `INSERT INTO notifications 
                 (notification_id, org_id, recipient_id, campaign_id, event_type, title, body, is_read, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, NOW())`,
                [
                  notifId,
                  orgId,
                  recipientId,
                  campaign_id || null,
                  evt.event_type,
                  notifTitle,
                  notifBody
                ]
              );
            }
          } catch (err) {
            console.error(`[OUTBOX] Failed to insert notification: ${err.message}`);
          }
        }

        if (allChannelsSucceeded) {
          await this.db.query(
            `UPDATE outbox_events 
             SET status = 'PROCESSED', processed_at = NOW(), locked_at = NULL, error_log = NULL
             WHERE event_id = $1`,
            [evt.event_id]
          );
          results.push({ event_id: evt.event_id, status: 'PROCESSED' });
        } else {
          const nextAttempts = (evt.attempts || 0) + 1;
          const cap = evt.max_attempts || this.maxAttempts;
          const backoffSeconds = Math.pow(2, nextAttempts);

          await this.diagnostics.log({
            correlationId: correlation_id,
            campaignId: campaign_id,
            eventType: DIAGNOSTIC_EVENTS.NOTIFICATION_RETRY,
            outcome: 'WARNING',
            errorCategory: 'DELIVERY_FAILURE',
            message: `Notification delivery failed for event ${evt.event_id}. Attempt ${nextAttempts}/${cap}. Error: ${failureReason}. Retry scheduled in ${backoffSeconds}s`
          });

          const newStatus = (this.isEmailServiceFailing || nextAttempts >= cap) ? 'FAILED' : 'PENDING';
          await this.db.query(
            `UPDATE outbox_events
             SET status = $1, attempts = $2, error_log = $3, locked_at = NULL, next_retry_at = NOW() + ($4 || ' seconds')::INTERVAL
             WHERE event_id = $5`,
            [newStatus, nextAttempts, failureReason, backoffSeconds.toString(), evt.event_id]
          );
          results.push({ event_id: evt.event_id, status: newStatus, error: failureReason, attempts: nextAttempts });
        }
      }

      return results;
    } catch (err) {
      console.error('[OUTBOX] Error in processPendingEvents:', err.message);
      return [];
    } finally {
      this._isPolling = false;
    }
  }
}
