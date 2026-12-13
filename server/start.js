import 'dotenv/config';
import { createApp, seedDemoCampaigns, seedCalendarFlights } from './index.js';
import { generateEnterpriseSyntheticData } from './synthetic-data.js';

const PORT = process.env.PORT || 3000;

async function bootstrap() {
  const { app, db, workflow, outbox } = await createApp();

  // Seed initial enterprise synthetic data only in development or when explicitly opted in
  if (process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO_DATA === 'true') {
    try {
      await generateEnterpriseSyntheticData(workflow, db);
    } catch (err) {
      console.warn('[BOOTSTRAP] Could not run synthetic data generation:', err.message);
    }
  }

  // Background worker polling transactional outbox every 4 seconds
  const outboxTimer = setInterval(async () => {
    try {
      await outbox.processPendingEvents();
    } catch (err) {
      console.error('Error during background outbox poll:', err.message);
    }
  }, 4000);

  const server = app.listen(PORT, () => {
    console.log(`\n🚀 Bit Loggers Backend API running on http://localhost:${PORT}`);
    console.log(`🐘 Connected to PostgreSQL + TimescaleDB`);
    console.log(`📡 Transactional Outbox Worker active (polling interval: 4s)`);
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[SHUTDOWN] Received ${signal}. Draining HTTP server and database pool...`);
    clearInterval(outboxTimer);
    server.close(async () => {
      try {
        if (db?.pool) {
          await db.pool.end();
        }
        console.log('✅ [SHUTDOWN] Clean exit complete.');
        process.exit(0);
      } catch (err) {
        console.error('[SHUTDOWN] Error closing pool:', err.message);
        process.exit(1);
      }
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('[FATAL] Failed to start server:', err);
  process.exit(1);
});
