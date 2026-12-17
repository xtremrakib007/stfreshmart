// Standing orders, cart reminders and favourites (functions/repeat-orders.js,
// src/lib/standing-orders.ts, src/lib/favourites.tsx).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const R = require('../functions/repeat-orders.js');
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const plan = (o = {}) =>
  R.cleanPlan({
    id: 'p1',
    name: 'Weekly',
    items: [{sku: 'S1', unit: 'PCS', qty: 2}],
    weekday: 1,
    every: 1,
    nextDate: '2026-12-21',
    ...o,
  });

test('a standing order needs a day, every 1 or 2 weeks, a date and products', () => {
  assert.equal(plan().weekday, 1);
  assert.equal(plan({weekday: 7}), null);
  assert.equal(plan({every: 3}), null);
  assert.equal(plan({nextDate: 'soon'}), null);
  assert.equal(plan({items: [{sku: 'S1', qty: 0}]}), null);
  assert.equal(plan({items: [{sku: 'S1', unit: 'BOX', qty: 2.7}]}).items[0].unit, 'PCS');
  assert.equal(R.firstDate(1, '2026-12-17'), '2026-12-21', 'the Monday after Thursday');
  assert.equal(R.firstDate(5, '2026-12-17'), '2026-12-18', 'tomorrow at the soonest');
});

test('reminded the day before, once; passed dates move on by the interval', () => {
  const s = R.step(plan(), '2026-12-20');
  assert.equal(s.remind, true);
  assert.equal(s.plan.lastRemindedFor, '2026-12-21');
  assert.equal(R.step(s.plan, '2026-12-20').remind, false, 'only once');
  const later = R.step(s.plan, '2026-12-22');
  assert.equal(later.plan.nextDate, '2026-12-28');
  assert.equal(R.step(plan({every: 2}), '2026-12-22').plan.nextDate, '2027-01-04');
  assert.equal(R.step(plan({active: false}), '2026-12-20').remind, false, 'paused');
  const n = R.standingPush(plan());
  assert.match(n.url, /^\/quick-order\?standing=p1$/);
  assert.match(n.body, /Monday/);
});

test('a cart gets one reminder after 3 hours, not after 2 days', () => {
  const now = Date.parse('2026-12-17T08:00:00Z');
  const at = (h) => ({toMillis: () => now - h * 3600000});
  assert.equal(R.cartDue({count: 3, updatedAt: at(4)}, now), true);
  assert.equal(R.cartDue({count: 3, updatedAt: at(1)}, now), false, 'too soon');
  assert.equal(R.cartDue({count: 3, updatedAt: at(50)}, now), false, 'too old');
  assert.equal(R.cartDue({count: 0, updatedAt: at(4)}, now), false, 'empty');
  assert.equal(R.cartDue({count: 3, updatedAt: at(4), remindedAt: 'x'}, now), false, 'once');
  assert.match(R.cartPush(1).body, /1 product in your cart/);
});

test('wiring: schedules, order clears the cart reminder, rules, pages', () => {
  const fn = read('functions/index.js');
  assert.match(fn, /exports\.standingOrderReminders = onSchedule\(/);
  assert.match(fn, /exports\.cartReminders = onSchedule\(/);
  assert.match(
    fn,
    /async function rememberPurchase\(uid, lines\) \{\s*\/\/ The cart became an order[\s\S]{0,80}\.doc\(`carts\/\$\{uid\}`\)/,
  );
  assert.match(fn, /if \(hour < 9 \|\| hour >= 21\) continue;/, 'quiet at night');
  const rules = read('firestore.rules');
  for (const m of ['favourites', 'standingOrders', 'carts'])
    assert.match(rules, new RegExp(`match /${m}/\\{uid\\}`));
  assert.match(rules, /match \/carts\/\{uid\} \{\s*allow read: if false;/);
  assert.match(read('src/lib/store.tsx'), /setDoc\(doc\(db, 'carts', cartUid\)/);
  assert.match(read('src/app/product-card.tsx'), /<FavouriteButton sku=\{p\.id\}/);
  assert.match(read('src/app/layout.tsx'), /<FavouritesProvider>/);
  assert.match(read('src/app/quick-order/page.tsx'), /get\('standing'\)/);
  assert.match(read('src/app/favourites/layout.tsx'), /robots: \{index: false, follow: false\}/);
});
