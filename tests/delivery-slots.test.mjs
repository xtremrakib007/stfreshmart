// Delivery time slots, delivery fees by postcode area, free delivery and the
// customer's out-of-stock choice (functions/delivery.js), and where they are
// wired: createOrder, checkout, admin settings and orders, the rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const D = require('../functions/delivery.js');
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('slots: cleaned, sorted, bad ones dropped, places left counted', () => {
  const slots = D.slotList({
    deliverySlots: [
      {from: '14:00', to: '17:00', max: 2},
      {from: '09:00', to: '12:00'},
      {from: '12:00', to: '11:00'},
      {from: '9am', to: '12:00'},
      {from: '09:00', to: '12:00', max: 5},
    ],
  });
  assert.deepEqual(
    slots.map((x) => [x.id, x.label, x.max]),
    [
      ['0900-1200', '09:00–12:00', 0],
      ['1400-1700', '14:00–17:00', 2],
    ],
  );
  const left = D.slotsLeft(slots, {'1400-1700': 2, '0900-1200': 40});
  assert.equal(left[0].full, false);
  assert.equal(left[0].left, Infinity);
  assert.equal(left[1].full, true);
  assert.equal(D.slotsLeft(slots, {'1400-1700': 1})[1].left, 1);
  assert.deepEqual(D.slotList({}), []);
});

test('slots: required for Standard delivery only, full slots refused', () => {
  const left = D.slotsLeft(D.slotList({deliverySlots: [{from: '09:00', to: '12:00', max: 1}]}), {
    '0900-1200': 1,
  });
  assert.equal(D.slotProblem(left, 'STANDARD DELIVERY', ''), 'Choose a delivery time.');
  assert.match(D.slotProblem(left, 'STANDARD DELIVERY', '0900-1200'), /full/);
  assert.match(D.slotProblem(left, 'standard', '1400-1700'), /no longer offered/);
  assert.equal(D.slotProblem(left, 'SELF PICKUP', ''), '');
  assert.equal(D.slotProblem(left, 'URGENT DELIVERY', ''), '');
  assert.equal(D.slotProblem([], 'STANDARD DELIVERY', ''), '');
  const open = D.slotsLeft(D.slotList({deliverySlots: [{from: '09:00', to: '12:00', max: 2}]}), {
    '0900-1200': 1,
  });
  assert.equal(D.slotProblem(open, 'STANDARD DELIVERY', '0900-1200'), '');
});

test('postcodes: exact, ranges and prefixes', () => {
  const list = '50000-50999, 52100; 47*';
  assert.ok(D.postcodeIn(list, '50450'));
  assert.ok(D.postcodeIn(list, '52100'));
  assert.ok(D.postcodeIn(list, '47301'));
  assert.ok(!D.postcodeIn(list, '51000'));
  assert.ok(!D.postcodeIn(list, '5045'));
  assert.ok(!D.postcodeIn(list, ''));
});

test('fee: by area, standard fee otherwise, free above the amount, never for pickup', () => {
  const fc = D.feeConfig({
    deliveryFee: 8,
    freeDeliveryOver: 150,
    feeZones: [
      {name: 'KL', postcodes: '50000-50999', fee: 5},
      {name: 'empty', postcodes: '  ', fee: 1},
    ],
  });
  assert.equal(fc.zones.length, 1);
  assert.deepEqual(
    D.deliveryFee(fc, {method: 'STANDARD DELIVERY', goods: 100, postcode: '50450'}),
    {
      fee: 5,
      base: 5,
      zone: 'KL',
      free: false,
      short: 50,
      error: '',
    },
  );
  const other = D.deliveryFee(fc, {method: 'URGENT DELIVERY', goods: 20, postcode: '43000'});
  assert.equal(other.fee, 8);
  assert.equal(other.zone, '');
  const free = D.deliveryFee(fc, {method: 'standard', goods: 150, postcode: '43000'});
  assert.equal(free.fee, 0);
  assert.equal(free.free, true);
  assert.equal(D.deliveryFee(fc, {method: 'SELF PICKUP', goods: 1, postcode: ''}).fee, 0);
  // No fee set: nothing to pay, no free-delivery nudge.
  const none = D.deliveryFee(D.feeConfig({}), {method: 'standard', goods: 10, postcode: '1'});
  assert.equal(none.fee + none.base + none.short, 0);
});

test('fee: "only these areas" refuses other postcodes', () => {
  const fc = D.feeConfig({feeZones: [{name: 'KL', postcodes: '50*', fee: 0}], zonesOnly: true});
  assert.match(
    D.deliveryFee(fc, {method: 'standard', goods: 10, postcode: '81000'}).error,
    /81000/,
  );
  assert.equal(D.deliveryFee(fc, {method: 'standard', goods: 10, postcode: '50100'}).error, '');
  assert.equal(D.deliveryFee(fc, {method: 'SELF PICKUP', goods: 10, postcode: '81000'}).error, '');
  // Without areas the setting does nothing.
  assert.equal(D.feeConfig({zonesOnly: true}).zonesOnly, false);
});

test('substitutions: only known choices for products in the order', () => {
  assert.deepEqual(D.cleanSubstitutions({abc: 'similar', XYZ: 'refund'}, ['ABC', 'XYZ']), {
    ABC: 'similar',
    XYZ: 'refund',
  });
  assert.deepEqual(D.cleanSubstitutions(undefined, ['ABC']), {});
  assert.equal(D.cleanSubstitutions({ABC: 'free'}, ['ABC']), null);
  assert.equal(D.cleanSubstitutions({OTHER: 'call'}, ['ABC']), null);
  assert.equal(D.cleanSubstitutions(['call'], ['ABC']), null);
  assert.deepEqual(Object.keys(D.SUBSTITUTE), ['similar', 'call', 'refund']);
});

test('createOrder checks slots, counts places, adds the fee and keeps choices', () => {
  const src = read('functions/index.js');
  const co = src.slice(
    src.indexOf('exports.createOrder'),
    src.indexOf('async function countSales'),
  );
  assert.match(co, /deliveryRules\.cleanSubstitutions\(/);
  assert.match(co, /deliveryRules\.deliveryFee\(deliveryRules\.feeConfig\(shopSettings\)/);
  assert.match(co, /deliveryRules\.slotProblem\(/);
  assert.match(co, /tx\.get\(slotRef\)/);
  assert.match(co, /counts: \{\[slot\.id\]: FieldValue\.increment\(1\)\}/);
  assert.match(co, /total: withFee\(afterOffers\)/);
  assert.match(co, /order\.total = withFee\(/);
  assert.match(co, /line\.substitute = subs\[line\.sku\]/);
  // The slot count is read before the first write of the transaction.
  assert.ok(co.indexOf('tx.get(slotRef)') < co.indexOf('tx.update(voucherWrite.vRef'));
  // A cancelled order gives its place back, once.
  assert.match(src, /exports\.orderSlotRelease = onDocumentUpdated/);
  assert.match(src, /FieldValue\.increment\(-1\)/);
  assert.match(src, /slotReleased: true/);
});

test('website, admin and rules are wired', () => {
  const co = read('src/app/checkout/page.tsx');
  assert.match(co, /doc\(db, 'deliverySlots', slotDate\)/);
  assert.match(co, /substitutions: Object\.fromEntries/);
  assert.match(co, /slotProblem\(slots, M\[m\], slot\)/);
  assert.match(read('src/app/delivery-note.tsx'), /more for free delivery/);
  assert.match(read('src/app/admin/settings.tsx'), /function DeliveryExtras/);
  assert.match(
    read('src/app/admin/orders.tsx'),
    /If out of stock: \$\{SUBSTITUTE\[i\.substitute\]\}/,
  );
  const rules = read('firestore.rules');
  assert.match(
    rules,
    /match \/deliverySlots\/\{date\} \{\s*allow read: if true;\s*allow write: if false;/,
  );
});
