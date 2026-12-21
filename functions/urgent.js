// Urgent delivery as the customer sees it on Track your order.
// Normal orders come on the distribution delivery days. An urgent order goes
// by rented transport: the store quotes a charge each time (ERP → ⚡ Urgent
// deliveries) and the customer agrees or says no on WhatsApp. The ERP copies
// the quote's state and charge to the shop order as `urgent` (stfm-sales
// functions/shop-sync.js shopUrgentPatch); this reads it.
'use strict';

const STATES = ['requested', 'quoted', 'accepted', 'declined', 'withdrawn', 'sent'];
// The charge is owed only once the customer agreed.
const CHARGED = ['accepted', 'sent'];

const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;

/**
 * The urgent part of a shop order, or null for a normal order.
 * @param {object} o shop order
 * @return {{state: string, charge: number, owed: number}|null}
 */
function urgentView(o) {
  if (!o || o.method !== 'URGENT DELIVERY') return null;
  const u = o.urgent && typeof o.urgent === 'object' ? o.urgent : {};
  const state = STATES.includes(u.state) ? u.state : 'requested';
  const charge = r2(u.charge) > 0 ? r2(u.charge) : 0;
  return {state, charge, owed: CHARGED.includes(state) ? charge : 0};
}

/**
 * Order total the customer pays: goods (as delivered) plus an agreed urgent charge.
 * @param {object} o shop order
 * @return {number}
 */
function totalWithUrgent(o) {
  const v = urgentView(o);
  return r2((Number(o.deliveredTotal ?? o.total) || 0) + (v ? v.owed : 0));
}

module.exports = {STATES, CHARGED, urgentView, totalWithUrgent};
