export function pad(n) {
  return String(n).padStart(2, '0');
}

export function todayISO(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function nowTime(date = new Date()) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseISODate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, days) {
  const date = parseISODate(iso);
  date.setDate(date.getDate() + days);
  return todayISO(date);
}

export function weekdayIndex(iso) {
  return parseISODate(iso).getDay();
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatLong(iso) {
  return parseISODate(iso).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
}

export function formatShort(iso) {
  return parseISODate(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric'
  });
}

export function combineDateTime(dateISO, timeHHMM) {
  const [h, m] = (timeHHMM || '09:00').split(':').map(Number);
  const date = parseISODate(dateISO);
  date.setHours(h || 0, m || 0, 0, 0);
  return date;
}

export function lastNDates(n, endISO = todayISO()) {
  const dates = [];
  for (let i = n - 1; i >= 0; i -= 1) dates.push(addDays(endISO, -i));
  return dates;
}

export function uid(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function nextWeekdayOnOrAfter(iso, weekday) {
  const date = parseISODate(iso);
  const delta = (weekday - date.getDay() + 7) % 7;
  date.setDate(date.getDate() + delta);
  return todayISO(date);
}
