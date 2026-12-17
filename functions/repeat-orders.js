// ═══════════════ STANDING ORDERS AND CART REMINDERS ═══════════════
// Standing orders: a customer repeats one of their lists every week or every
// two weeks on a chosen day (standingOrders/{uid}). The day before, they get
// a reminder; one tap puts the list in their cart to check and place, so
// prices, stock and payment go through the normal checkout.
// Cart reminders: a signed-in customer who leaves products in the cart gets
// one reminder a few hours later (carts/{uid}, written by src/lib/store.tsx).
// Used by functions/index.js (standingOrderReminders, cartReminders),
// src/lib/standing-orders.ts and tests/repeat-orders.test.mjs.
'use strict';

const DAY = 86400000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MAX_PLANS = 5;
const CART_WAIT_HOURS = 3;
const CART_MAX_AGE_HOURS = 48;

const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const toMs = (day) => Date.parse(`${day}T00:00:00Z`);
const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (day, n) => fromMs(toMs(day) + n * DAY);

/** The first `weekday` (0 = Sunday) on or after `from`, at least `minDays` ahead. */
function firstDate(weekday, from, minDays = 1) {
  const start = addDays(from, minDays);
  const wd = new Date(toMs(start)).getUTCDay();
  return addDays(start, (Number(weekday) - wd + 7) % 7);
}

/** A standing order made safe to store, or null when it is not valid. */
function cleanPlan(p) {
  if (!p || typeof p !== 'object') return null;
  const weekday = Number(p.weekday);
  const every = Number(p.every);
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return null;
  if (![1, 2].includes(every)) return null;
  if (!isDay(p.nextDate)) return null;
  const items = (Array.isArray(p.items) ? p.items : [])
    .filter((i) => i && i.sku && Number(i.qty) > 0)
    .slice(0, 150)
    .map((i) => ({
      sku: String(i.sku).slice(0, 100),
      unit: i.unit === 'CTN' ? 'CTN' : 'PCS',
      qty: Math.min(99999, Math.floor(Number(i.qty))),
    }));
  if (!items.length) return null;
  return {
    id: String(p.id || '').slice(0, 40) || Math.random().toString(36).slice(2, 10),
    name: String(p.name || 'Standing order').slice(0, 60),
    items,
    weekday,
    every,
    nextDate: p.nextDate,
    active: p.active !== false,
    lastRemindedFor: isDay(p.lastRemindedFor) ? p.lastRemindedFor : '',
  };
}

/**
 * What the daily run does with one plan today: remind (the order is
 * tomorrow), and the plan as it should be stored (a passed date moves on
 * by its interval).
 */
function step(plan, today) {
  const p = {...plan};
  let changed = false;
  while (p.nextDate < today) {
    p.nextDate = addDays(p.nextDate, 7 * p.every);
    changed = true;
  }
  const remind = p.active && p.nextDate === addDays(today, 1) && p.lastRemindedFor !== p.nextDate;
  if (remind) {
    p.lastRemindedFor = p.nextDate;
    changed = true;
  }
  return {plan: p, remind, changed};
}

/** The reminder for a standing order due tomorrow. */
function standingPush(plan) {
  const n = plan.items.length;
  return {
    title: `🔁 ${plan.name} is due tomorrow`,
    body: `${n} ${n === 1 ? 'product' : 'products'}, ${WEEKDAYS[plan.weekday]}. Tap to put it in your cart, change anything and place it.`,
    url: `/quick-order?standing=${encodeURIComponent(plan.id)}`,
    tag: `standing-${plan.id}`,
  };
}

/** Whether a cart is worth one reminder now (ms clock). */
function cartDue(c, now) {
  if (!c || !(Number(c.count) > 0) || c.remindedAt) return false;
  const at =
    c.updatedAt && typeof c.updatedAt.toMillis === 'function'
      ? c.updatedAt.toMillis()
      : Number(c.updatedAt) || 0;
  const age = now - at;
  return age >= CART_WAIT_HOURS * 3600000 && age <= CART_MAX_AGE_HOURS * 3600000;
}

/** The cart reminder. */
function cartPush(count) {
  return {
    title: '🛒 Still want these?',
    body: `You left ${count} ${count === 1 ? 'product' : 'products'} in your cart. Tap to check out before stock runs out.`,
    url: '/cart',
    tag: 'cart-reminder',
  };
}

module.exports = {
  WEEKDAYS,
  MAX_PLANS,
  CART_WAIT_HOURS,
  CART_MAX_AGE_HOURS,
  addDays,
  firstDate,
  cleanPlan,
  step,
  standingPush,
  cartDue,
  cartPush,
};
