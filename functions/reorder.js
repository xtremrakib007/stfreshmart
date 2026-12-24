// Reorder reminders: the shop learns how often each business orders (the
// usual gap between its orders) and, once it is late by a fifth of that gap,
// sends one reminder with its last order ready to add to the cart: a push to
// its devices and, when switched on, a WhatsApp from the ERP
// (Admin → Settings → Reorder reminders).
//
//   reorderWatch/{uid} = {orders: [ms…] (last 8), gap (days), dueAt, last: [{sku, unit, qty}],
//                         lastRef, name, phone, remindedFor (ms of the order reminded about)}
//   reorderNudges/{id} = {uid, phone, name, path, lastRef, days, status: 'new'} for the ERP's WhatsApp

const DAY = 86400000;
const KEEP = 8;

/** Reminder settings, with defaults (push on, WhatsApp off). */
function config(settings) {
  const r = (settings && settings.reorder) || {};
  return {enabled: r.enabled !== false, whatsapp: r.whatsapp === true};
}

/** Order times (ms), newest last, at most KEEP; orders the same day count once. */
function addOrder(orders, at) {
  const list = (Array.isArray(orders) ? orders : []).map(Number).filter((v) => v > 0);
  if (list.length && at - list[list.length - 1] < DAY / 2) return list.slice(-KEEP);
  return [...list, at].sort((a, b) => a - b).slice(-KEEP);
}

/**
 * The usual gap (days) between orders: the median of the gaps, from 3
 * orders on; between 2 and 60 days, else null (no reminder).
 */
function usualGap(orders) {
  const list = (orders || []).slice(-KEEP);
  if (list.length < 3) return null;
  const gaps = list
    .slice(1)
    .map((t, i) => (t - list[i]) / DAY)
    .sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const g = gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
  if (!(g >= 2) || g > 60) return null;
  return Math.round(g * 10) / 10;
}

/** When to remind: late by a fifth of the gap (at least a day); null for no reminder. */
function dueAt(orders, gap) {
  if (!gap || !orders || !orders.length) return null;
  return orders[orders.length - 1] + Math.round(Math.max(gap * 1.2, gap + 1) * DAY);
}

/** The quick-order link with the last order filled in (src/lib/quick-order.ts readReorder). */
function reorderPath(last, ref) {
  const lines = (last || [])
    .filter((l) => l && l.sku && Number(l.qty) > 0)
    .slice(0, 80)
    .map((l) => `${l.sku}\t${Math.floor(Number(l.qty))}\t${l.unit === 'CTN' ? 'c' : 'p'}`)
    .join('\n');
  return `/quick-order?lines=${encodeURIComponent(lines)}${ref ? `&from=${encodeURIComponent(String(ref).slice(0, 40))}` : ''}`;
}

/** The push. */
function reorderPush(gap, path) {
  return {
    title: '🛒 Time to restock?',
    body: `You usually order every ${Math.round(gap)} days. Your last order is ready: tap to check it and order again.`,
    url: path,
    tag: 'reorder-reminder',
  };
}

module.exports = {DAY, KEEP, config, addOrder, usualGap, dueAt, reorderPath, reorderPush};
