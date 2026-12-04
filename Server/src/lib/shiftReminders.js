/**
 * Clock-in reminders: 15 minutes before the recorded shift start, and again at the start, for people who haven't
 * clocked in yet. Only people who clock in at the office (hasOfficeAttendance, not exempt), on a working day with no
 * day off, approved leave, holiday / WFH day or emergency holiday. Each reminder goes once a day (bell + phone).
 * Still not clocked in 10 minutes after the start: an urgent reminder (loud channel) every 10 minutes for 2 hours.
 */
const { query } = require('../config/db');
const { cairoParts, hasOfficeAttendance, isScheduledDayOff, shiftOf } = require('./hrRules');
const { holidayFor, listEmergencyHolidays } = require('./emergencyHolidays');
const { notifyStaff } = require('../services/pmsNotifications');

const BEFORE_MIN = 15;
/** Reminders go out during these minutes, so a minute the job misses (restart) is still covered. */
const WINDOW_MIN = 10;

/** Which reminder (if any) is due for a shift starting at `start` minutes, at `minutes` past midnight. */
function dueStage(start, minutes) {
  if (minutes >= start - BEFORE_MIN && minutes < start - BEFORE_MIN + WINDOW_MIN && minutes < start) return 1;
  if (minutes >= start && minutes < start + WINDOW_MIN) return 2;
  return 0;
}

const LATE_EVERY_MIN = 10;
const LATE_FOR_MIN = 120;

/** Late reminders: stage 3, 4, … one per 10 minutes from 10 minutes after the start, for 2 hours. */
function lateStage(start, minutes) {
  const late = minutes - start;
  if (late < LATE_EVERY_MIN || late >= LATE_FOR_MIN) return 0;
  return 2 + Math.floor(late / LATE_EVERY_MIN);
}

async function sendShiftReminders({ now = new Date() } = {}) {
  const { date, minutes } = cairoParts(now);
  const { rows: staff } = await query(
    `SELECT su.id, su.full_name, su.role, su.shift_start::text AS shift_start, su.shift_end::text AS shift_end,
            COALESCE(su.days_off, '{}') AS days_off, COALESCE(su.office_attendance_exempt, false) AS exempt,
            EXISTS (SELECT 1 FROM staff_clock_events e WHERE e.staff_user_id = su.id AND e.work_date = $1::date AND e.kind = 'in') AS clocked,
            EXISTS (SELECT 1 FROM staff_attendance a WHERE a.staff_user_id = su.id AND a.work_date = $1::date
                      AND a.status IN ('holiday', 'wfh', 'day_off')) AS off_today,
            EXISTS (SELECT 1 FROM staff_leave_requests l WHERE l.staff_user_id = su.id AND l.status = 'approved'
                      AND l.start_date <= $1::date AND COALESCE(l.end_date, l.start_date) >= $1::date
                      AND l.leave_type IN ('casual', 'annual', 'unpaid', 'sick', 'mission')) AS on_leave
       FROM staff_users su
      WHERE COALESCE(su.is_active, 1)::int = 1 AND su.role NOT IN ('admin', 'owner')`,
    [date]
  );
  const holidays = await listEmergencyHolidays(query, date, date).catch(() => []);
  let sent = 0;
  for (const s of staff) {
    if (s.clocked || s.off_today || s.on_leave || s.exempt || !hasOfficeAttendance(s.role)) continue;
    if (isScheduledDayOff(s.days_off, date) || holidayFor(holidays, s, date)) continue;
    const shift = shiftOf(s);
    const stage = dueStage(shift.start, minutes) || lateStage(shift.start, minutes);
    const late = stage >= 3;
    if (!stage) continue;
    const created = await notifyStaff({
      userIds: [s.id],
      type: 'shift_reminder',
      title: late ? "You're late: clock in now" : stage === 1 ? `Your shift starts at ${shift.startText}` : 'Your shift has started',
      message: late
        ? `Your shift started at ${shift.startText}, ${minutes - shift.start} minutes ago. Clock in from the app now.`
        : stage === 1 ? 'Clock in from the app when you arrive at the office.' : `It's ${shift.startText}. Don't forget to clock in.`,
      entity_type: 'shift',
      entity_id: stage,
      dedupeSameDay: true,
      urgent: late,
    });
    sent += created.length;
  }
  return sent;
}

module.exports = { dueStage, lateStage, sendShiftReminders, BEFORE_MIN };
