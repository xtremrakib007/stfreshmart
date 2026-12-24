// Reorder reminders (functions/reorder.js): the usual gap, when to remind,
// the link, and the wiring (createOrder, the daily job, the opt-out).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const R = require('../functions/reorder.js');
const D = R.DAY;
const T0 = Date.UTC(2026, 0, 1);
const build = (days) => days.reduce((o, d) => R.addOrder(o, T0 + d * D), []);

test('the usual gap: the median from the third order, 2 to 60 days', () => {
  assert.equal(R.usualGap(build([0, 7])), null, 'two orders are not enough');
  assert.equal(R.usualGap(build([0, 7, 14, 21])), 7);
  assert.equal(R.usualGap(build([0, 7, 14, 45])), 7, 'one long break does not move it');
  assert.equal(R.usualGap(build([0, 1, 1.5, 2])), null, 'under 2 days: no reminders');
  assert.equal(R.usualGap(build([0, 90, 180])), null, 'over 60 days: no reminders');
});

test('orders the same day count once; the last 8 are kept', () => {
  assert.equal(build([0, 0.2, 7]).length, 2);
  assert.equal(build([0, 7, 14, 21, 28, 35, 42, 49, 56, 63]).length, R.KEEP);
});

test('remind when late by a fifth of the gap, at least a day', () => {
  const o = build([0, 7, 14, 21]);
  assert.equal(R.dueAt(o, 7), T0 + 21 * D + Math.round(8.4 * D));
  const short = build([0, 3, 6]);
  assert.equal(R.dueAt(short, 3), T0 + 6 * D + 4 * D, 'gap + 1 day when a fifth is less');
  assert.equal(R.dueAt(o, null), null);
});

test('the link opens quick order with the last order filled in', () => {
  const path = R.reorderPath([
    {sku: 'A1', qty: 2, unit: 'CTN'},
    {sku: 'B 2', qty: 5.7, unit: 'PCS'},
    {sku: '', qty: 1},
  ]);
  const lines = decodeURIComponent(path.split('lines=')[1]);
  assert.equal(lines, 'A1\t2\tc\nB 2\t5\tp');
  assert.match(R.reorderPush(7, path).body, /every 7 days/);
  assert.deepEqual(R.config({}), {enabled: true, whatsapp: false});
  assert.deepEqual(R.config({reorder: {enabled: false, whatsapp: true}}), {
    enabled: false,
    whatsapp: true,
  });
});

test('wiring: each order updates the watch; one reminder per order; customers can turn it off', () => {
  const src = fs.readFileSync(new URL('../functions/index.js', import.meta.url), 'utf8');
  assert.match(
    src,
    /const orders = reorder\.addOrder\(w\.exists \? w\.data\(\)\.orders : \[\], Date\.now\(\)\);/,
  );
  assert.match(src, /exports\.reorderReminders = onSchedule\(/);
  assert.match(src, /w\.off !== true &&\s*w\.remindedFor !== last &&/);
  assert.match(src, /\.doc\(`reorderNudges\/\$\{d\.id\}_\$\{last\}`\)/);
  assert.match(src, /exports\.setReorderReminders = onCall\(opt/);
  const rules = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.match(
    rules,
    /match \/reorderWatch\/\{uid\} \{\n      allow read: if request\.auth != null && request\.auth\.uid == uid;\n      allow write: if false;/,
  );
  assert.doesNotMatch(rules, /match \/reorderNudges/);
});
