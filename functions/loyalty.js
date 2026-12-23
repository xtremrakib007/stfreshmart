// Loyalty points on the website: logged-in customers earn points on
// delivered orders and spend them at checkout (Admin → Settings → Loyalty points).
//
//   settings/main.loyalty = {enabled, earnRate, redeemRate, minRedeem, maxShare}
//     earnRate   points for each 1 (currency) paid for goods (default 1)
//     redeemRate points that make 1 (currency) off (default 100)
//     minRedeem  fewest points that can be spent (default 500)
//     maxShare   most of the goods (%) that points can pay (default 50)
//     referralPoints points for each side of a referral (default 1000; functions/referrals.js)
//   loyalty/{uid} = {balance, held: {orderId: points}}
//   loyalty/{uid}/history/{id} = {type: earn|spend|adjust, points, orderId, ref, note, at}
//
// createOrder holds the points it uses (held), so they cannot be spent twice;
// when the order is delivered they are taken off and its points are added
// (orderLoyalty); a cancelled order gives them back. Points only change on
// delivery, so nothing is earned on an order that never arrives.
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round(n(v) * 100) / 100;
const clamp = (v, lo, hi, d) =>
  Number.isFinite(Number(v)) && v !== '' && v != null ? Math.min(hi, Math.max(lo, Number(v))) : d;

/** The loyalty settings, with defaults; enabled only when switched on. */
function config(settings) {
  const l = (settings && settings.loyalty) || {};
  return {
    enabled: l.enabled === true,
    earnRate: clamp(l.earnRate, 0, 100, 1),
    redeemRate: clamp(l.redeemRate, 1, 100000, 100),
    minRedeem: Math.floor(clamp(l.minRedeem, 0, 1000000, 500)),
    maxShare: clamp(l.maxShare, 0, 100, 50),
    // Points each side gets when a referred business's first order is delivered.
    referralPoints: Math.floor(clamp(l.referralPoints, 0, 1000000, 1000)),
  };
}

/** Points the customer can spend now (points held for orders on their way taken off). */
function usable(doc) {
  if (!doc || typeof doc !== 'object') return 0;
  const held = Object.values(doc.held && typeof doc.held === 'object' ? doc.held : {}).reduce(
    (s, v) => s + Math.max(0, Math.floor(n(v))),
    0,
  );
  return Math.max(0, Math.floor(n(doc.balance)) - held);
}

/** What `points` are worth (to the cent, rounded down). */
function valueOf(cfg, points) {
  return Math.floor((Math.max(0, n(points)) / cfg.redeemRate) * 100 + 1e-9) / 100;
}

/**
 * Points to spend on an order: all the customer can, up to maxShare of the
 * goods, and only from minRedeem points.
 * @param {object} cfg config()
 * @param {object|null} doc loyalty/{uid}
 * @param {number} goods the goods after offers and voucher
 * @return {{points: number, value: number}}
 */
function redeem(cfg, doc, goods) {
  if (!cfg.enabled) return {points: 0, value: 0};
  const cap = Math.floor(((Math.max(0, n(goods)) * cfg.maxShare) / 100) * cfg.redeemRate + 1e-9);
  const want = Math.min(usable(doc), cap);
  const value = valueOf(cfg, want);
  // Only whole cents: the points that make exactly that value.
  const points = Math.ceil(value * cfg.redeemRate - 1e-9);
  if (points < Math.max(1, cfg.minRedeem) || !(value > 0)) return {points: 0, value: 0};
  return {points, value};
}

/**
 * Points a delivered order earns: on the goods paid for (by money or account
 * credit), not the delivery fee or what points paid.
 * @param {object} cfg
 * @param {object} order the shop order
 * @return {number}
 */
function earnFor(cfg, order) {
  if (!cfg.enabled || !(cfg.earnRate > 0)) return 0;
  const fee = order.deliveryFee ? n(order.deliveryFee.amount) : 0;
  let base = n(order.total) - fee;
  if (order.deliveredTotal != null) base = Math.min(base, n(order.deliveredTotal) - fee);
  return Math.max(0, Math.floor(r2(base) * cfg.earnRate + 1e-9));
}

/** The line for the order message (the ERP reads it in the order's notes). */
function pointsLine(points, value, currency) {
  return points > 0 ? `Loyalty points: ${points} points = -${currency}${r2(value).toFixed(2)}` : '';
}

module.exports = {config, usable, valueOf, redeem, earnFor, pointsLine};
