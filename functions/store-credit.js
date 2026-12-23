// Account credit on the website: what a business customer has in hand with
// us (credit notes and payments beyond what they were billed), spent at
// checkout.
//
// The ERP works the balance out from its statement (sts functions/shop-credit.js)
// and keeps customerCredit/{erpOutletId} up to date:
//   {available, entries: [{date, ref, detail, amount}], asOf, pending: {orderId: amount}}
// `available` already counts credit used on orders the ERP has. `pending`
// holds credit used on website orders the ERP has not taken yet, so the same
// credit cannot be spent twice; createOrder adds to it, a cancelled order
// gives it back (orderCreditRelease) and the ERP clears it once it has the order.
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round(n(v) * 100) / 100;

/** Credit the customer can spend now. */
function usable(doc) {
  if (!doc || typeof doc !== 'object') return 0;
  const held = Object.values(
    doc.pending && typeof doc.pending === 'object' ? doc.pending : {},
  ).reduce((s, v) => s + Math.max(0, n(v)), 0);
  return Math.max(0, r2(n(doc.available) - held));
}

/**
 * How much credit goes on this order, and what is left to pay.
 * @param {object|null} doc customerCredit doc
 * @param {number} total the order total (goods, offers, voucher, delivery fee)
 * @return {{credit: number, toPay: number}}
 */
function applyCredit(doc, total) {
  const t = Math.max(0, r2(total));
  const credit = Math.min(usable(doc), t);
  return {credit: r2(credit), toPay: r2(t - credit)};
}

/** The payment for an order paid in full from credit. */
const PAID_BY_CREDIT = {method: 'credit', status: 'paid'};

/** The line for the order message (the ERP reads it in the order's notes). */
function creditLine(credit, toPay, currency) {
  if (!(credit > 0)) return '';
  return `Paid from account credit: -${currency}${r2(credit).toFixed(2)}\n${
    toPay > 0 ? `Left to pay: ${currency}${r2(toPay).toFixed(2)}` : 'Nothing left to pay'
  }`;
}

module.exports = {usable, applyCredit, PAID_BY_CREDIT, creditLine};
