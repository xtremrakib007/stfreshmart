// Voucher codes (Admin → Vouchers): what a code takes off an order. Pure
// logic shared by checkVoucher (checkout shows the discount) and createOrder
// (which applies it inside the order's transaction).
'use strict';

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const millis = (t) =>
  !t ? 0 : typeof t.toMillis === 'function' ? t.toMillis() : Date.parse(t) || 0;

/** A code as stored: upper case letters, digits and - _ (3–30). */
function cleanCode(code) {
  const c = String(code || '')
    .trim()
    .toUpperCase();
  return /^[A-Z0-9_-]{3,30}$/.test(c) ? c : '';
}

/**
 * The discount a voucher gives on a subtotal, or why it does not apply.
 * @param {object|null} v vouchers/{code}
 * @param {object} p
 * @param {number} p.subtotal Order value before the discount.
 * @param {number} p.now Milliseconds.
 * @param {boolean} [p.firstOrder] This customer has no earlier order.
 * @param {boolean} [p.usedBefore] This customer already used this code.
 * @param {string} [p.currency]
 * @return {{amount: number, label: string}|{error: string}}
 */
function voucherDiscount(
  v,
  {subtotal, now, firstOrder = true, usedBefore = false, currency = 'RM'},
) {
  const money = (x) => `${currency}${r2(x).toFixed(2)}`;
  if (!v || v.active !== true) return {error: 'This voucher code is not valid.'};
  if (millis(v.startsAt) && now < millis(v.startsAt))
    return {error: 'This voucher is not active yet.'};
  if (millis(v.endsAt) && now > millis(v.endsAt)) return {error: 'This voucher has expired.'};
  if (Number(v.maxUses) > 0 && Number(v.uses || 0) >= Number(v.maxUses))
    return {error: 'This voucher has been fully used.'};
  if (v.firstOrderOnly && !firstOrder) return {error: 'This voucher is for your first order only.'};
  if (v.oncePerCustomer && usedBefore) return {error: 'You have already used this voucher.'};
  const min = Number(v.minSpend) || 0;
  if (subtotal < min) return {error: `Spend at least ${money(min)} to use this voucher.`};
  const value = Number(v.value) || 0;
  let amount = v.type === 'percent' ? (subtotal * Math.min(100, value)) / 100 : value;
  if (Number(v.maxDiscount) > 0) amount = Math.min(amount, Number(v.maxDiscount));
  amount = r2(Math.max(0, Math.min(amount, subtotal)));
  if (!amount) return {error: 'This voucher does not apply to this order.'};
  const label = v.type === 'percent' ? `${value}% off` : `${money(value)} off`;
  return {amount, label};
}

module.exports = {cleanCode, voucherDiscount};
