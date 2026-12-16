require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });

const http = require('http');
const bcrypt = require('bcryptjs');
const { createApp } = require('./app');
const { runMigrations, query } = require('./config/db');
const { ensureStaffTaskTables } = require('./lib/staffTaskSchema');
const { initSocket } = require('./config/socket');
const { startBookingHoldExpiryJob } = require('./jobs/bookingHoldExpiry');
const { startPmsReminderJobs } = require('./jobs/pmsReminders');
const { startHousekeepingTaskJob } = require('./jobs/housekeepingTasks');
const { startDataRetentionJob } = require('./jobs/dataRetention');
const { startReservationSettlementJob } = require('./jobs/reservationSettlement');
const { startMonthlySalaryExpenseJob } = require('./jobs/monthlySalaryExpenses');
const { startChannelSyncJob } = require('./jobs/channelSync');
const { startGuestCareJobs } = require('./jobs/guestCare');
const { startDataCleanerJob } = require('./jobs/dataCleaner');
const { startLedgerReconciliationJob } = require('./jobs/ledgerReconciliation');
const { startScorecardAutoSyncJob } = require('./jobs/kpiScorecardAutoSync');
const { startClockShiftEndJob } = require('./lib/clockAutoOut');
const { startInboxSlaLoop } = require('./lib/inbox/sla');
const { syncAllUnitListingStatusesOnBoot } = require('./lib/bootUnitStatusSync');

async function seedAdmin() {
  const username = process.env.ADMIN_USERNAME || 'admin';
  const email = process.env.ADMIN_EMAIL || 'admin@soulhospitality.co';
  const isProd = process.env.NODE_ENV === 'production';
  const password = process.env.ADMIN_PASSWORD;

  const { rows } = await query(`SELECT id FROM staff_users WHERE username = $1`, [username]);
  if (rows.length) {
    // Never overwrite an existing admin password on boot.
    if (email) {
      await query(
        `UPDATE staff_users
         SET email = COALESCE($1, email), role = 'admin', is_active = 1, updated_at = now()
         WHERE username = $2 AND id = $3`,
        [email, username, rows[0].id]
      );
    }
    return;
  }

  if (!password) {
    if (isProd) {
      throw new Error('ADMIN_PASSWORD is required to create the initial admin in production');
    }
    console.warn(
      `[seed] Skipping admin create for "${username}" — set ADMIN_PASSWORD to create the initial admin`
    );
    return;
  }

  const hash = await bcrypt.hash(password, 10);
  await query(
    `INSERT INTO staff_users (username, password_hash, email, full_name, role)
     VALUES ($1,$2,$3,$4,'admin')`,
    [username, hash, email, 'System Admin']
  );
  console.log(`[seed] Created staff admin user "${username}"`);
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.warn('[boot] DATABASE_URL not set — migrations/API will fail until configured');
  } else {
    await runMigrations();
    try {
      await ensureStaffTaskTables();
    } catch (err) {
      console.error('[boot] staff task tables ensure failed:', err.message);
    }
    await seedAdmin();
    try {
      // One-time: approve old two-step requests that already have the line manager's approval.
      // Second pass (migration 198): pending holidays, excuses, loans and WFH with that approval.
      const { runOneApprovalCatchUp, runPendingCatchUp } = require('./jobs/oneApprovalCatchUp');
      const { requestApprovalHelpers } = require('./routes/pms/hr');
      const { notifyRequestReviewed } = require('./lib/requestNotifications');
      await runOneApprovalCatchUp({ helpers: requestApprovalHelpers, notify: notifyRequestReviewed });
      await runPendingCatchUp({ helpers: requestApprovalHelpers, notify: notifyRequestReviewed });
    } catch (err) {
      console.error('[boot] one-approval catch-up failed:', err.message);
    }
    try {
      // One-time: merge repeated scorecard rows and translate the items to English (backup: migration 201).
      await require('./jobs/scorecardEnglish').runScorecardEnglish();
    } catch (err) {
      console.error('[boot] scorecard merge and translation failed:', err.message);
    }
    try {
      await syncAllUnitListingStatusesOnBoot();
    } catch (err) {
      console.error('[boot] Unit listing sync failed:', err.message);
    }
  }

  const app = createApp();
  const server = http.createServer(app);
  initSocket(server);
  startBookingHoldExpiryJob();
  require('./lib/requestClock').startRequestClockJob();
  require('./lib/guestReminders').startGuestReminderJob();
  if (process.env.DATABASE_URL) startClockShiftEndJob();
  startPmsReminderJobs();
  startHousekeepingTaskJob();
  startDataRetentionJob();
  startReservationSettlementJob();
  startMonthlySalaryExpenseJob();
  if (process.env.DATABASE_URL) startChannelSyncJob();
  if (process.env.DATABASE_URL) startInboxSlaLoop();
  if (process.env.DATABASE_URL) startGuestCareJobs();
  if (process.env.DATABASE_URL) startDataCleanerJob();
  if (process.env.DATABASE_URL) startLedgerReconciliationJob();
  if (process.env.DATABASE_URL) startScorecardAutoSyncJob();

  const port = Number(process.env.PORT || 5000);
  server.listen(port, () => {
    console.log(`[main-soul] API listening on :${port}`);
    console.log(
      `[main-soul] commit=${process.env.RAILWAY_GIT_COMMIT_SHA || process.env.RENDER_GIT_COMMIT || 'local'}`
    );
  });
}

main().catch((err) => {
  console.error('[boot] fatal', err);
  process.exit(1);
});
