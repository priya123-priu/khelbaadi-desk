// Imports the desk register into the bookings table. Rules: docs/register-import-rules.md.
import { clock } from '../clock.js';
import { parseCsv } from '../csv.js';
import { weekdayOf } from '../ist.js';
import { priceFor } from '../tariff.js';
import { getPitch, makeSlotId, openHoursOf } from '../venues.js';
import { isCancelled, normalisePhone, parseDate, parsePaid, parsePitch, parseRecurrence, parseTimeRange } from './parse.js';

export const GO_LIVE = '2026-12-15';
export const OUTCOMES = ['IMPORTED', 'DUPLICATE', 'CONFLICT_ONLINE', 'CONFLICT_REGISTER', 'PAST', 'CLOSED',
  'CANCELLED', 'BAD_DATE', 'BAD_TIME', 'UNKNOWN_PITCH', 'NEEDS_PHONE'];

/** Booking reference for a slot imported from a register row: RG-0412-20261219-18 (rule 4.5). */
export function refFor(rowNo, slotId) {
  const m = /^(.+)-(\d{4})-(\d{2})-(\d{2})-(\d{2})$/.exec(slotId);
  return `RG-${String(rowNo).padStart(4, '0')}-${m[2]}${m[3]}${m[4]}-${m[5]}`;
}

/** '2026-12-31' plus 1 day -> '2027-01-01'. */
export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Imports the register CSV text and returns the report: one entry per line of
 * output/import-report.csv, sorted by row number (rule 6):
 *   { rowNo: 901, slotId: 'VN-C1-2026-12-19-18', outcome: 'IMPORTED', bookingRef: 'RG-0901-20261219-18', note: '' }
 * A row-level outcome (CANCELLED, BAD_DATE, ...) has slotId '' and bookingRef ''.
 *
 * Plan (sections 4 and 5 of the rules):
 *   1. parseCsv(csvText) gives one object per row, keyed by the column names.
 *   2. Start a transaction (all-or-nothing). Load every live booking already in the
 *      database (website bookings, and register bookings from an earlier run).
 *   3. Go through the rows in the order of rule 4.1 (not the file order!).
 *   4. Row checks (rule 4.2), then each slot of the row in date and hour order (rule 4.3).
 *   5. Insert IMPORTED slots with the tariff price and the money already paid (rule 4.4).
 *   6. Commit, then return the report sorted by row number.
 */
export function importRegister(db, csvText) {
  // Earliest form time first, then the smaller row number (rule 4.1).
  const rows = parseCsv(csvText).sort((a, b) => a.entered_at.trim().localeCompare(b.entered_at.trim()) || Number(a.row_no) - Number(b.row_no));
  const byRef = db.prepare('SELECT id FROM bookings WHERE ref = ?');
  const bySlot = db.prepare("SELECT ref, phone, source FROM bookings WHERE slot_id = ? AND status = 'booked'");
  const insert = db.prepare(
    `INSERT INTO bookings (ref, slot_id, pitch_id, date, hour, customer_name, phone, amount_paise, paid_paise, source, register_row, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'register', ?, ?)`,
  );
  const report = [];
  db.exec('BEGIN IMMEDIATE'); // all or nothing (rule 5)
  try {
    for (const row of rows) importRow(row);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return report.sort((a, b) => a.rowNo - b.rowNo);

  function importRow(row) {
    const rowNo = Number(row.row_no);
    const add = (outcome, slotId = '', bookingRef = '', note = '') => report.push({ rowNo, slotId, outcome, bookingRef, note });

    if (isCancelled(row.notes)) return add('CANCELLED');
    const date = parseDate(row.date);
    const repeat = parseRecurrence(row.notes);
    if (!date || repeat === 'BAD') return add('BAD_DATE', '', '', 'fix the date in the sheet');
    const dates = repeat ? [] : [date];
    if (repeat) {
      for (let d = date; d <= repeat.until; d = addDays(d, 1)) if (repeat.days.includes(weekdayOf(d))) dates.push(d);
    }
    if (!dates.length) return add('BAD_DATE', '', '', 'the repeat gives no dates');
    const hours = parseTimeRange(row.time);
    if (!hours) return add('BAD_TIME', '', '', 'fix the time in the sheet');
    const pitchId = parsePitch(row.venue, row.court);
    if (!pitchId) return add('UNKNOWN_PITCH', '', '', 'fix the venue or court');
    const phone = normalisePhone(row.phone);
    if (!phone) return add('NEEDS_PHONE', '', '', 'ask the customer for the mobile number');

    const paid = parsePaid(row.paid);
    let advanceLeft = repeat || paid.kind !== 'advance' ? 0 : paid.paise;
    for (const day of dates) {
      const open = openHoursOf(getPitch(pitchId).venue, day);
      for (const hour of hours) {
        const slotId = makeSlotId(pitchId, day, hour);
        if (day < GO_LIVE) { add('PAST', slotId); continue; }
        if (!open.includes(hour)) { add('CLOSED', slotId); continue; }
        const ref = refFor(rowNo, slotId);
        if (byRef.get(ref)) { add('IMPORTED', slotId, ref); continue; }
        const taken = bySlot.get(slotId);
        if (taken) {
          if (taken.phone === phone) add('DUPLICATE', slotId, taken.ref);
          else add(taken.source === 'online' ? 'CONFLICT_ONLINE' : 'CONFLICT_REGISTER', slotId, taken.ref, 'call the customer');
          continue;
        }
        const price = priceFor(pitchId, day, hour);
        let paidNow = 0;
        if (!repeat && paid.kind === 'full') paidNow = price;
        else if (advanceLeft > 0) paidNow = Math.min(advanceLeft, price);
        advanceLeft -= Math.min(advanceLeft, paidNow);
        insert.run(ref, slotId, pitchId, day, hour, row.customer.trim() || '(no name)', phone, price, paidNow, rowNo, clock.now());
        add('IMPORTED', slotId, ref);
      }
    }
  }
}
