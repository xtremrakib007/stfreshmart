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

// ───────── Delivery slots, fees and substitutions ─────────
// Admin → Settings → Delivery: time slots the customer picks for Standard
// delivery (each with an optional limit of orders), a delivery fee by
// postcode area, and free delivery above an amount. createOrder checks the
// same rules and counts each slot in deliverySlots/{date}.

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The time slots, cleaned: [{id: '0900-1200', from, to, label, max}], by start time.
 * @param {object} s settings/main
 * @return {{id: string, from: string, to: string, label: string, max: number}[]}
 */
function slotList(s) {
  const raw = Array.isArray(s && s.deliverySlots) ? s.deliverySlots : [];
  const out = [];
  for (const r of raw.slice(0, 12)) {
    const from = String((r && r.from) || '');
    const to = String((r && r.to) || '');
    if (!HHMM.test(from) || !HHMM.test(to) || to <= from) continue;
    const id = `${from.replace(':', '')}-${to.replace(':', '')}`;
    if (out.some((x) => x.id === id)) continue;
    out.push({id, from, to, label: `${from}–${to}`, max: Math.max(0, Math.floor(num(r.max)))});
  }
  return out.sort((a, b) => a.from.localeCompare(b.from));
}

/**
 * Each slot with how many orders it can still take (Infinity without a limit).
 * @param {object[]} slots slotList
 * @param {object} [counts] deliverySlots/{date}.counts
 * @return {object[]}
 */
function slotsLeft(slots, counts) {
  const c = counts || {};
  return slots.map((x) => {
    const left = x.max ? Math.max(0, x.max - Math.max(0, num(c[x.id]))) : Infinity;
    return {...x, left, full: left <= 0};
  });
}

/** True when a postcode is in a list like '50000-50999, 52100, 47*'. */
function postcodeIn(list, postcode) {
  const pc = String(postcode || '')
    .trim()
    .toUpperCase();
  if (!pc) return false;
  for (const part of String(list || '').split(/[,;\s]+/)) {
    const p = part.trim().toUpperCase();
    if (!p) continue;
    const range = p.match(/^(\d+)-(\d+)$/);
    if (range) {
      if (/^\d+$/.test(pc) && pc.length === range[1].length) {
        const v = Number(pc);
        if (v >= Number(range[1]) && v <= Number(range[2])) return true;
      }
    } else if (p.endsWith('*')) {
      if (pc.startsWith(p.slice(0, -1))) return true;
    } else if (p === pc) return true;
  }
  return false;
}

/**
 * The fee settings, cleaned.
 * @param {object} s settings/main
 * @return {{fee: number, freeOver: number, zones: {name: string, postcodes: string, fee: number}[], zonesOnly: boolean}}
 */
function feeConfig(s) {
  const d = s || {};
  const money = (v) => Math.max(0, Math.round(num(v) * 100) / 100);
  const zones = (Array.isArray(d.feeZones) ? d.feeZones : [])
    .slice(0, 30)
    .map((z) => ({
      name: String((z && z.name) || '').slice(0, 60),
      postcodes: String((z && z.postcodes) || '').slice(0, 1000),
      fee: money(z && z.fee),
    }))
    .filter((z) => z.postcodes.trim());
  return {
    fee: money(d.deliveryFee),
    freeOver: money(d.freeDeliveryOver),
    zones,
    zonesOnly: d.zonesOnly === true && zones.length > 0,
  };
}

/**
 * The delivery fee for an order.
 * @param {object} fc feeConfig
 * @param {object} o
 * @param {string} o.method
 * @param {number} o.goods what the goods come to (after shop offers, before a voucher)
 * @param {string} [o.postcode]
 * @return {{fee: number, base: number, zone: string, free: boolean, short: number, error: string}}
 */
function deliveryFee(fc, {method, goods, postcode}) {
  const none = {fee: 0, base: 0, zone: '', free: false, short: 0, error: ''};
  if (kind(method) === 'pickup') return none;
  const zone = fc.zones.find((z) => postcodeIn(z.postcodes, postcode));
  if (!zone && fc.zonesOnly && String(postcode || '').trim())
    return {
      ...none,
      error: `We do not deliver to postcode ${String(postcode).trim()} yet. Choose Pickup, or call us.`,
    };
  const base = zone ? zone.fee : fc.fee;
  if (!base) return {...none, zone: zone ? zone.name : ''};
  const g = Math.round(num(goods) * 100) / 100;
  const free = fc.freeOver > 0 && g + 1e-9 >= fc.freeOver;
  return {
    fee: free ? 0 : base,
    base,
    zone: zone ? zone.name : '',
    free,
    short: fc.freeOver > 0 && !free ? Math.round((fc.freeOver - g) * 100) / 100 : 0,
    error: '',
  };
}

/**
 * Why the slot cannot be used ('' when it can). Slots are for Standard delivery.
 * @param {object[]} slots slotsLeft
 * @param {string} method
 * @param {string} [slot] the chosen slot id
 * @return {string}
 */
function slotProblem(slots, method, slot) {
  if (kind(method) !== 'standard' || !slots.length) return '';
  if (!slot) return 'Choose a delivery time.';
  const x = slots.find((s) => s.id === slot);
  if (!x) return 'That delivery time is no longer offered. Choose another.';
  if (x.full)
    return `The ${x.label} delivery time is full on that day. Choose another time or day.`;
  return '';
}

// What we do when an item is out of stock or short: the customer chooses.
const SUBSTITUTE = {
  similar: 'Replace with a similar item',
  call: 'Call me first',
  refund: 'Leave it out (no charge)',
};
/**
 * Cleans the customer's choices: {SKU: 'similar' | 'call' | 'refund'} for products in the order.
 * @param {object} raw
 * @param {string[]} skus the order's SKUs (upper case)
 * @return {object|null} null when the input is not valid
 */
function cleanSubstitutions(raw, skus) {
  if (raw == null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const allowed = new Set(skus.map((x) => String(x).toUpperCase()));
  const out = {};
  for (const [sku, v] of Object.entries(raw)) {
    const k = String(sku).toUpperCase();
    if (!allowed.has(k) || !Object.prototype.hasOwnProperty.call(SUBSTITUTE, v)) return null;
    out[k] = v;
  }
  return out;
}

module.exports = {
  WEEKDAYS,
  slotList,
  slotsLeft,
  slotProblem,
  postcodeIn,
  feeConfig,
  deliveryFee,
  SUBSTITUTE,
  cleanSubstitutions,
  deliveryConfig,
  addDays,
  earliestDelivery,
  deliveryDates,
  dayNames,
  isDeliveryDay,
  checkOrder,
};
