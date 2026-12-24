// Several buyers per business: the owner of a business account (made by the
// ERP from an outlet) adds buyer logins for their staff. Buyers order at the
// business's prices and are charged to the same outlet, but do not see its
// balance or spend its credit. An order above a buyer's limit waits for the
// owner's approval (orderApprovals/{id}); once approved, the buyer can place
// one order up to the approved amount within 3 days.
//
//   users/{buyerUid}  + buyerOf: ownerUid, orderLimit: number | null (null = no limit)
//   orderApprovals/{id} = {ownerUid, buyerUid, buyerName, lines: [{sku, name, unit, qty}],
//                          total, note, status: waiting | approved | declined | used,
//                          reply, answeredAt, usedBy (order id)}

const MAX_BUYERS = 10;
const APPROVAL_DAYS = 3;
const DAY = 24 * 3600 * 1000;
const str = (v) => (v == null ? '' : String(v));
const r2 = (v) => Math.round(Number(v) * 100) / 100;

/** The limit an owner typed: null (no limit) or an amount of 0 or more. */
function cleanLimit(v) {
  if (v == null || str(v).trim() === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 10000000) return undefined;
  return r2(n);
}

/** Whether this profile owns a business account that can have buyers. */
function canHaveBuyers(u) {
  return (
    !!u &&
    u.role === 'customer' &&
    u.active === true &&
    !u.buyerOf &&
    u.signupPending !== true &&
    u.mustChangePassword !== true &&
    !!str(u.erpOutletId)
  );
}

/** The buyer's users doc, from the owner's account. */
function buyerDoc(owner, {name, phone, limit}, nowIso) {
  return {
    role: 'customer',
    active: true,
    name: str(name).trim().slice(0, 80),
    phone,
    buyerOf: owner.uid,
    businessName: str(owner.name).slice(0, 120),
    orderLimit: limit,
    erpOutletId: str(owner.erpOutletId),
    erpOutletIds: [str(owner.erpOutletId)],
    priceTier: owner.priceTier === 'wholesale' ? 'wholesale' : 'member',
    mustChangePassword: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/** What a buyer copies from the owner's account when it changes ({} = nothing). */
function followOwner(owner, buyer) {
  const want = {
    erpOutletId: str(owner && owner.erpOutletId),
    priceTier: owner && owner.priceTier === 'wholesale' ? 'wholesale' : 'member',
    businessName: str(owner && owner.name).slice(0, 120),
  };
  const out = {};
  for (const [k, v] of Object.entries(want)) if (str(buyer[k]) !== v) out[k] = v;
  if (out.erpOutletId != null) out.erpOutletIds = [out.erpOutletId];
  // A closed business account closes its buyers too.
  if ((!owner || owner.active !== true) && buyer.active === true) out.active = false;
  return out;
}

/** Whether a buyer's order of this total needs the owner's approval. */
function needsApproval(buyer, total) {
  if (!buyer || !buyer.buyerOf) return false;
  const limit = buyer.orderLimit;
  return limit != null && Number.isFinite(Number(limit)) && r2(total) > Number(limit);
}

/** Whether an approval lets this buyer place an order of this total now. */
function approvalCovers(a, buyerUid, total, nowMs) {
  if (!a || a.status !== 'approved' || a.buyerUid !== buyerUid || a.usedBy) return false;
  const at = a.answeredAt && a.answeredAt.toMillis ? a.answeredAt.toMillis() : Number(a.answeredAt);
  if (!(at > 0) || nowMs - at > APPROVAL_DAYS * DAY) return false;
  return r2(total) <= r2(a.total);
}

/** The lines a buyer asks approval for: known products, whole quantities. */
function cleanAskLines(lines) {
  const out = [];
  for (const l of Array.isArray(lines) ? lines.slice(0, 100) : []) {
    const sku = str(l && l.sku).slice(0, 100);
    const qty = Math.floor(Number(l && l.qty));
    if (!sku || !(qty > 0) || qty > 99999) continue;
    out.push({sku, qty, unit: l.unit === 'CTN' ? 'CTN' : 'PCS'});
  }
  return out;
}

const money = (currency, v) => `${currency}${r2(v).toFixed(2)}`;
const askPush = (buyerName, total, currency) => ({
  title: '🛒 An order waits for your approval',
  body: `${str(buyerName).slice(0, 60) || 'A buyer'} wants to order ${money(currency, total)}.`,
  url: '/account#buyers',
  tag: 'order-approval',
});
const answerPush = (approved, total, currency, reply) => ({
  title: approved ? '✅ Your order is approved' : 'Your order was not approved',
  body: approved
    ? `You can place it now (up to ${money(currency, total)}), within ${APPROVAL_DAYS} days.`
    : str(reply).slice(0, 140) || 'Please talk to the business owner.',
  url: approved ? '/checkout' : '/cart',
  tag: 'order-approval',
});

module.exports = {
  MAX_BUYERS,
  APPROVAL_DAYS,
  cleanLimit,
  canHaveBuyers,
  buyerDoc,
  followOwner,
  needsApproval,
  approvalCovers,
  cleanAskLines,
  askPush,
  answerPush,
};
