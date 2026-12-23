// Loyalty points (functions/loyalty.js): what can be spent at checkout, what a
// delivered order earns, and the wiring in createOrder and orderLoyalty.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../functions/loyalty.js');
const on = L.config({loyalty: {enabled: true}});

test('off unless switched on; defaults and limits', () => {
  assert.equal(L.config({}).enabled, false);
  assert.deepEqual(L.redeem(L.config({}), {balance: 5000}, 100), {points: 0, value: 0});
  assert.deepEqual(on, {
    enabled: true,
    earnRate: 1,
    redeemRate: 100,
    minRedeem: 500,
    maxShare: 50,
    referralPoints: 1000,
  });
  const c = L.config({loyalty: {enabled: true, earnRate: -3, redeemRate: 0, maxShare: 300}});
  assert.equal(c.earnRate, 0);
  assert.equal(c.redeemRate, 1);
  assert.equal(c.maxShare, 100);
});

test('spends what is usable, up to the share of the goods, from the minimum', () => {
  assert.equal(L.usable({balance: 1234, held: {a: 200, b: 34}}), 1000);
  assert.equal(L.usable({balance: 100, held: {a: 500}}), 0);
  assert.deepEqual(L.redeem(on, {balance: 1234}, 100), {points: 1234, value: 12.34});
  // 50% of RM20 = RM10 = 1000 points, though they have 9000.
  assert.deepEqual(L.redeem(on, {balance: 9000}, 20), {points: 1000, value: 10});
  // 800 held for another order leaves 434: under the 500 minimum.
  assert.deepEqual(L.redeem(on, {balance: 1234, held: {x: 800}}, 100), {points: 0, value: 0});
  // Only whole cents: 3 points at 2 points per cent is never charged as 1.5 cents.
  const odd = L.config({loyalty: {enabled: true, redeemRate: 200, minRedeem: 1}});
  assert.deepEqual(L.redeem(odd, {balance: 3}, 100), {points: 2, value: 0.01});
  assert.equal(L.valueOf(on, 250), 2.5);
});

test('earns on the goods paid for: not delivery, not what points paid, less on a short delivery', () => {
  assert.equal(L.earnFor(on, {total: 58.9, deliveryFee: {amount: 5}}), 53);
  assert.equal(L.earnFor(on, {total: 40, deliveredTotal: 30}), 30);
  assert.equal(L.earnFor(L.config({loyalty: {enabled: true, earnRate: 2}}), {total: 10.5}), 21);
  assert.equal(L.earnFor(L.config({}), {total: 100}), 0);
  assert.equal(L.pointsLine(500, 5, 'RM'), 'Loyalty points: 500 points = -RM5.00');
  assert.equal(L.pointsLine(0, 0, 'RM'), '');
});

test('checkout holds the points; delivery spends and earns once; cancelling gives them back', () => {
  const src = fs.readFileSync(new URL('../functions/index.js', import.meta.url), 'utf8');
  assert.match(src, /const usePoints = data\.usePoints === true;/);
  assert.match(src, /usePoints \? \{points: true\} : \{\}/, 'part of the order fingerprint');
  assert.match(src, /if \(usePoints && memberUid\)/, 'logged-in customers only');
  assert.match(src, /held: \{\[ref\.id\]: order\.points\.used\}/);
  assert.match(src, /exports\.orderLoyalty = onDocumentUpdated/);
  assert.match(src, /if \(!o\.exists \|\| o\.data\(\)\.loyaltyDone\) return;/, 'only once');
  assert.match(src, /\[`held\.\$\{id\}`\]: FieldValue\.delete\(\)/, 'cancelled gives back');
  assert.match(
    src,
    /exports\.adjustPoints = onCall\(opt, async \(req\) => \{\n  await guard\(req\);/,
  );
  const rules = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.match(
    rules,
    /match \/loyalty\/\{uid\} \{\n      allow read: if request\.auth != null && \(request\.auth\.uid == uid \|\| isStaff\(\)\);\n      allow write: if false;/,
  );
});
