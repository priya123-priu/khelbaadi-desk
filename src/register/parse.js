// Reading the messy cells of the desk register. Rules: docs/register-import-rules.md, section 3.
// Every function returns null (or false) when the text cannot be read. None of them throw.
// The examples in test/parse.test.js show exactly what each function must return.
export { normalisePhone } from '../phone.js';
import { isValidDate } from '../ist.js';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const clean = (text) => String(text ?? '').trim().toLowerCase();
const monthNumber = (name) => (name === 'sept' ? 9 : MONTHS.findIndex((m) => m === name || m.slice(0, 3) === name) + 1);

function makeDate(day, month, year) {
  if (!month) return null;
  let y = year;
  // No year written: only December 2026 and January 2027 can be read.
  if (y === undefined) y = month === 12 ? '2026' : month === 1 ? '2027' : null;
  if (y === null) return null;
  if (y.length === 2) y = `20${y}`;
  const date = `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return isValidDate(date) ? date : null;
}

/**
 * Rule 3.1. Returns 'YYYY-MM-DD' or null.
 * '19/12/2026', '19/12/26', '19-12-2026', '2026-12-19', '19 Dec', 'Dec 19', '19-Dec-26' -> '2026-12-19'
 * The day always comes first in number dates. No year: December is 2026, January is 2027.
 */
export function parseDate(text) {
  const s = clean(text);
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return isValidDate(s) ? s : null;
  m = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4}|\d{2})$/.exec(s); // day first
  if (m) return makeDate(m[1], Number(m[3]), m[4]);
  m = /^(\d{1,2})[\s-]+([a-z]+)(?:[\s-]+(\d{4}|\d{2}))?$/.exec(s); // 19 Dec
  if (m) return makeDate(m[1], monthNumber(m[2]), m[3]);
  m = /^([a-z]+)[\s-]+(\d{1,2})(?:[\s,-]+(\d{4}|\d{2}))?$/.exec(s); // Dec 19
  if (m) return makeDate(m[2], monthNumber(m[1]), m[3]);
  return null;
}

/**
 * Rule 3.2. Returns the start hours of the one-hour slots, or null.
 * '6-7 pm' -> [18], '7 to 9 PM' -> [19, 20], '11pm-12am' -> [23], '18:00-20:00' -> [18, 19],
 * '7-8' -> [7] (no am/pm means the 24-hour clock), '6 pm' -> [18] (one hour).
 */
export function parseTimeRange(text) {
  const sides = clean(text).replace(/noon/g, 'pm').split(/to|[-–—]/).map((x) => x.trim());
  if (sides.length > 2) return null;
  const parts = sides.map((x) => /^(\d{1,2})(?::00)?\s*(am|pm)?$/.exec(x));
  if (parts.some((p) => !p)) return null;
  const [first, last] = parts;
  const marked = parts.some((p) => p[2]);
  if (parts.some((p) => (marked ? Number(p[1]) < 1 || Number(p[1]) > 12 : Number(p[1]) > 24))) return null;
  const to24 = (hour, half) => (half ? (Number(hour) % 12) + (half === 'pm' ? 12 : 0) : Number(hour));
  const toEnd = (hour, half) => (half === 'am' && Number(hour) === 12 ? 24 : to24(hour, half));

  let start;
  let end;
  if (!last) {
    start = to24(first[1], first[2]);
    end = start + 1;
  } else {
    end = toEnd(last[1], last[2] ?? first[2]);
    start = to24(first[1], first[2] ?? last[2]);
    if (!first[2] && last[2] && start >= end) start = to24(first[1], last[2] === 'am' ? 'pm' : 'am');
  }
  if (start >= end || end > 24 || end - start > 3) return null;
  return Array.from({ length: end - start }, (_, i) => start + i);
}

/** Rule 3.3. ('Vijay Nagar', 'box-1') -> 'VN-C1'. Null for an unknown venue or court. */
export function parsePitch(venueText, courtText) {
  const key = (text) => clean(text).replace(/[\s._-]/g, '');
  const venue = { vn: 'VN', vijaynagar: 'VN', rau: 'RAU', pl: 'PL', palasia: 'PL' }[key(venueText)];
  const courts = {
    VN: { 'VN-C1': ['box1', 'b1', 'c1', 'cricket1', 'cricketbox1'], 'VN-C2': ['box2', 'b2', 'c2', 'cricket2', 'cricketbox2'] },
    RAU: { 'RAU-C1': ['cricket', 'box', 'c1', 'cricketbox', 'boxcricket'], 'RAU-F1': ['football', 'fb', 'futsal', '5s', '5aside', 'f1'] },
    PL: { 'PL-F1': ['', 'rooftop', 'terrace', 'football', 'f1', 'fb'] },
  }[venue];
  if (!courts) return null;
  return Object.keys(courts).find((id) => courts[id].includes(key(courtText))) ?? null;
}

/** Rule 3.5. True for 'cancelled', 'CXL', 'shifted to 24 Dec'. False for 'shifted from 19th'. */
export function isCancelled(notes) {
  return /\bcancel|\bcxl\b|\bshifted\s+to\b/.test(clean(notes));
}

/**
 * Rule 3.6. 'every Tue & Thu till 28 Jan' -> { days: ['Tue', 'Thu'], until: '2027-01-28' }.
 * null when the note has no every/weekly phrase; the text 'BAD' when it has one that cannot be read.
 */
export function parseRecurrence(notes) {
  const s = clean(notes);
  const start = /\b(every|weekly)\b/.exec(s);
  if (!start) return null;
  const m = /^(.*?)\btill\b(.*)$/.exec(s.slice(start.index + start[0].length));
  if (!m) return 'BAD';
  const words = m[1].split(/[\s,&/]+/).filter((w) => w && w !== 'and');
  const days = words.map((w) => (w.length >= 3 ? WEEKDAYS.find((d) => d.startsWith(w)) : undefined));
  const until = parseDate(m[2]);
  if (!days.length || days.includes(undefined) || !until) return 'BAD';
  return { days: days.map((d) => d[0].toUpperCase() + d.slice(1, 3)), until };
}

/**
 * Rule 3.7. Returns { kind: 'full' | 'advance' | 'none', paise }.
 * 'Y', 'paid', 'PAID (UPI)' -> full; 'adv 500', '₹300 adv' -> advance (50000 / 30000 paise); anything else -> none.
 */
export function parsePaid(text) {
  const s = clean(text);
  const advance = /\badv(?:ance)?\b\.?\s*(?:₹|rs\.?)?\s*(\d[\d,]*)/.exec(s) ?? /(\d[\d,]*)\s*adv(?:ance)?\b/.exec(s);
  if (advance) return { kind: 'advance', paise: Number(advance[1].replace(/,/g, '')) * 100 };
  if (/^(y|paid|full|done)/.test(s)) return { kind: 'full', paise: 0 };
  return { kind: 'none', paise: 0 };
}
