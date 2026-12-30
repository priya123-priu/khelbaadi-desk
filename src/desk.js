// The front-desk day sheet, check-in and desk payments. Rules: docs/desk-rules.md.
import { ApiError } from './http.js';
import { istMs, istParts, isValidDate, weekdayOf } from './ist.js';
import { getVenue, openHoursOf } from './venues.js';

const notWritten = (what) => new ApiError(501, 'NOT_WRITTEN', `Not written yet: ${what}`);

/** Rule D2: what the desk may see about one booking (a row of the bookings table). */
export function bookingView(row) {
  return {
    id: row.id, ref: row.ref, slotId: row.slot_id, start: `${String(row.hour).padStart(2, '0')}:00`,
    name: row.customer_name, phoneLast4: row.phone.slice(-4), source: row.source,
    amountPaise: row.amount_paise, paidPaise: row.paid_paise, duePaise: row.amount_paise - row.paid_paise,
    checkin: row.checkin,
  };
}

/** Rules D1 and D3: GET /api/desk/day?venue=VN&date=2026-12-19 */
export function daySheet(db, venueId, date) {
  const venue = getVenue(venueId);
  if (!venue) throw new ApiError(404, 'NO_SUCH_VENUE', 'No such venue.');
  if (!isValidDate(date)) throw new ApiError(400, 'INVALID_INPUT', 'Give the date as YYYY-MM-DD.');
  const find = db.prepare("SELECT * FROM bookings WHERE pitch_id = ? AND date = ? AND hour = ? AND status = 'booked'");
  const totals = { bookings: 0, arrived: 0, noShow: 0, amountPaise: 0, paidPaise: 0, duePaise: 0 };
  const hh = (h) => `${String(h).padStart(2, '0')}:00`;
  const rows = openHoursOf(venue, date).map((hour) => ({
    start: hh(hour),
    end: hh(hour + 1),
    cells: venue.pitches.map((pitch) => {
      const row = find.get(pitch.id, date, hour);
      if (!row) return null;
      const b = bookingView(row);
      totals.bookings += 1;
      if (b.checkin === 'arrived') totals.arrived += 1;
      if (b.checkin === 'no_show') totals.noShow += 1;
      totals.amountPaise += b.amountPaise;
      totals.paidPaise += b.paidPaise;
      totals.duePaise += b.duePaise;
      return b;
    }),
  }));
  return {
    venue: { id: venue.id, name: venue.name }, date, weekday: weekdayOf(date), closed: rows.length === 0,
    pitches: venue.pitches.map((p) => ({ id: p.id, label: p.label })), rows, totals,
  };
}

/** Rule D4: POST /api/desk/bookings/:id/checkin  { "status": "arrived" | "no_show" | null } */
export function setCheckin(db, id, body, now) {
  throw notWritten('setCheckin (rule D4)');
}

/** Rule D5: POST /api/desk/bookings/:id/payments  { "amountPaise": 50000, "method": "cash" | "upi" } */
export function addPayment(db, id, body, now) {
  throw notWritten('addPayment (rule D5)');
}
