// Delivery rules, shared by the website (src/lib/delivery.ts) and checkout
// (createOrder), so the shop shows exactly what an order is checked against.
// Set in Admin → Settings: a minimum order for delivery, the delivery days
// and the daily cut-off. Pickup is never limited. Nothing is enforced until
// the admin sets them (no minimum, every day).
'use strict';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/**
 * The delivery settings from settings/main.
 * @param {object} s
 * @return {{minOrder: number, days: number[], cutoffHour: number}}
 */
function deliveryConfig(s) {
  const d = s || {};
  const days = Array.isArray(d.deliveryDays)
    ? [
        ...new Set(
          d.deliveryDays.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6),
        ),
      ].sort()
    : [];
  const cut = Math.floor(num(d.cutoffHour));
  return {
    minOrder: Math.max(0, Math.round(num(d.minOrder) * 100) / 100),
    days: days.length === 7 ? [] : days,
    cutoffHour: d.cutoffHour == null || d.cutoffHour === '' || cut < 0 || cut > 23 ? 16 : cut,
  };
}

/** 'YYYY-MM-DD' + n days (calendar only). */
function addDays(ymd, n) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  const p = (x) => String(x).padStart(2, '0');
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`;
}
const weekday = (ymd) => {
  const [y, m, d] = String(ymd).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
const isDeliveryDay = (cfg, ymd) => !cfg.days.length || cfg.days.includes(weekday(ymd));

/**
 * The first day an order placed now can be delivered: tomorrow, or the day
 * after once the cut-off has passed; then the next delivery day.
 * @param {{days: number[], cutoffHour: number}} cfg
 * @param {string} today 'YYYY-MM-DD' (the company's day)
 * @param {number} hour the company's hour now (0–23)
 * @return {string}
 */
function earliestDelivery(cfg, today, hour) {
  let d = addDays(today, hour < cfg.cutoffHour ? 1 : 2);
  for (let i = 0; i < 7 && !isDeliveryDay(cfg, d); i++) d = addDays(d, 1);
  return d;
}

/** The next `count` delivery dates an order can choose. */
function deliveryDates(cfg, today, hour, count = 10) {
  const out = [];
  let d = earliestDelivery(cfg, today, hour);
  for (let i = 0; out.length < count && i < 60; i++, d = addDays(d, 1))
    if (isDeliveryDay(cfg, d)) out.push(d);
  return out;
}

/** 'Mon, Wed, Fri' (every day: ''). */
const dayNames = (cfg) => cfg.days.map((x) => WEEKDAYS[x]).join(', ');

const kind = (method) => {
  const m = String(method || '').toUpperCase();
  return m.includes('PICKUP') ? 'pickup' : m.includes('URGENT') ? 'urgent' : 'standard';
};

/**
 * Why an order cannot be delivered as asked ('' when it can).
 * @param {object} cfg deliveryConfig
 * @param {object} o
 * @param {string} o.method 'standard' | 'urgent' | 'pickup' (or the order's method)
 * @param {number} o.total
 * @param {string} [o.date] the chosen delivery date
 * @param {string} o.today
 * @param {number} o.hour
 * @param {string} [o.currency]
 * @return {string}
 */
function checkOrder(cfg, {method, total, date, today, hour, currency = ''}) {
  const k = kind(method);
  if (k === 'pickup') return '';
  const money = (v) => `${currency}${v.toFixed(2)}`;
  if (cfg.minOrder > 0 && num(total) + 1e-9 < cfg.minOrder)
    return `Minimum order for delivery is ${money(cfg.minOrder)}. Add ${money(cfg.minOrder - num(total))} more, or choose Pickup.`;
  // Urgent orders may ask for any day; standard ones follow the delivery days.
  if (k === 'standard' && cfg.days.length && date) {
    if (!isDeliveryDay(cfg, date))
      return `We deliver on ${dayNames(cfg)}. Choose one of these days.`;
    const first = earliestDelivery(cfg, today, hour);
    if (date < first) return `The earliest delivery date is ${first}.`;
  }
  return '';
}

module.exports = {
  WEEKDAYS,
  deliveryConfig,
  addDays,
  earliestDelivery,
  deliveryDates,
  dayNames,
  isDeliveryDay,
  checkOrder,
};
