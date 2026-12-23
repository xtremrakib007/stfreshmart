// Shop offers (functions/offers.js): quantity steps and mix and match, the
// "add more" hints, and the search suggestions when nothing is found.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const O = require('../functions/offers.js');
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

const single = {
  id: 'o1',
  name: 'Fish ball deal',
  kind: 'single',
  skus: ['fb'],
  unit: 'CTN',
  steps: [
    {minQty: 10, pct: 2},
    {minQty: 5, off: 5},
  ],
  active: true,
};
const mix = {
  id: 'o2',
  name: 'Frozen mix',
  kind: 'mix',
  skus: ['fb', 'nug', 'saus'],
  unit: 'CTN',
  steps: [{minQty: 6, pct: 3}],
  active: true,
};
const ctn = (sku, qty, price = 100) => ({sku, unit: 'CTN', qty, price, pieces: qty * 10});
const ctx = {tier: 'member', date: '2026-12-22', currency: 'RM'};

test('steps: cleaned, smallest first; a step is a % or an amount off', () => {
  assert.deepEqual(O.cleanSteps(single.steps), [
    {minQty: 5, off: 5},
    {minQty: 10, pct: 2},
  ]);
  assert.deepEqual(
    O.cleanSteps([
      {minQty: 0, pct: 5},
      {minQty: 3, pct: 80},
      {minQty: 3},
      {minQty: 2.5, off: 1},
      null,
    ]),
    [],
  );
  assert.deepEqual(
    O.cleanSteps([
      {minQty: 3, pct: 5},
      {minQty: 3, off: 9},
    ]),
    [{minQty: 3, pct: 5}],
  );
  assert.equal(O.reward({pct: 2}, 'RM'), '2% off');
  assert.equal(O.reward({off: 5}, 'RM'), 'RM5.00 off');
});

test('live: active, dates, customer types; never for staff', () => {
  assert.equal(O.isLive(single, ctx), true);
  assert.equal(O.isLive({...single, active: false}, ctx), false);
  assert.equal(O.isLive({...single, startDate: '2026-12-23'}, ctx), false);
  assert.equal(O.isLive({...single, endDate: '2026-12-21'}, ctx), false);
  assert.equal(O.isLive({...single, endDate: '2026-12-22'}, ctx), true);
  assert.equal(O.isLive({...single, tiers: ['wholesale']}, ctx), false);
  assert.equal(O.isLive({...single, tiers: ['member']}, ctx), true);
  assert.equal(O.isLive(single, {...ctx, tier: 'staff'}), false);
  assert.equal(O.isLive({...single, steps: []}, ctx), false);
  assert.equal(O.isLive({...single, unit: 'BOX'}, ctx), false);
});

test('one product: 5 CTN takes RM5 off, 10 CTN 2 %', () => {
  assert.deepEqual(O.apply([single], [ctn('fb', 4)], ctx), {amount: 0, applied: []});
  assert.deepEqual(O.apply([single], [ctn('fb', 5)], ctx), {
    amount: 5,
    applied: [{id: 'o1', name: 'Fish ball deal', label: 'RM5.00 off', amount: 5}],
  });
  assert.equal(O.apply([single], [ctn('fb', 10)], ctx).amount, 20);
  // Pieces do not count for a carton offer.
  assert.equal(
    O.apply([single], [ctn('fb', 4), {sku: 'fb', unit: 'PCS', qty: 50, price: 10}], ctx).amount,
    0,
  );
  // A fixed amount never goes above the lines' value.
  assert.equal(
    O.apply([{...single, steps: [{minQty: 1, off: 500}]}], [ctn('fb', 1)], ctx).amount,
    100,
  );
});

test('mix and match: the products count together', () => {
  const r = O.apply([mix], [ctn('fb', 2), ctn('nug', 2), ctn('saus', 2), ctn('other', 9)], ctx);
  assert.deepEqual(r.applied, [{id: 'o2', name: 'Frozen mix', label: '3% off', amount: 18}]);
  assert.equal(O.apply([mix], [ctn('fb', 2), ctn('nug', 3)], ctx).amount, 0);
});

test('a line counts for one offer only: the one worth most first', () => {
  // fb 10 CTN: single gives 2 % = 20; mix (fb 10 + nug 2 = 12 ≥ 6) gives 3 % of 1200 = 36.
  const r = O.apply([single, mix], [ctn('fb', 10), ctn('nug', 2)], ctx);
  assert.deepEqual(
    r.applied.map((a) => [a.id, a.amount]),
    [['o2', 36]],
  );
  assert.equal(r.amount, 36);
});

test('PCS offers count pieces, cartons as the pieces they hold', () => {
  const o = {...single, unit: 'PCS', steps: [{minQty: 30, pct: 10}]};
  assert.equal(
    O.apply([o], [{sku: 'fb', unit: 'PCS', qty: 10, price: 10}, ctn('fb', 2)], ctx).amount,
    30,
  );
});

test('hints: how many more for the next step, with the mix products', () => {
  const h = O.hints([single, mix], [ctn('fb', 5)], ctx);
  assert.deepEqual(
    h.map((x) => [x.id, x.need, x.label, x.reached, x.kind]),
    [
      ['o2', 1, '3% off', '', 'mix'],
      ['o1', 5, '2% off', 'RM5.00 off', 'single'],
    ],
  );
  assert.deepEqual(h[0].skus, ['fb', 'nug', 'saus']);
  assert.deepEqual(O.hints([single], [ctn('fb', 10)], ctx), [], 'top step reached');
  assert.deepEqual(O.hints([single], [ctn('x', 1)], ctx), [], 'nothing of the offer in the cart');
  assert.equal(O.hints([single], [], {...ctx, sku: 'fb'})[0].need, 5, 'on the product page');
  assert.deepEqual(O.hints([single], [ctn('fb', 1)], {...ctx, tier: 'staff'}), []);
});

test('search: close matches when nothing is found', async () => {
  const S = await import('../src/lib/search.ts');
  const p = (id, name, category = '', stock = 5) => ({id, name, category, stock});
  const list = [
    p('a', 'Fish Ball 500g', 'Frozen'),
    p('b', 'Chicken Nugget 1kg', 'Frozen'),
    p('c', 'Sausage Chicken', 'Frozen', 0),
    p('d', 'Basmati Rice 5kg', 'Dry'),
  ];
  assert.deepEqual(
    S.related('fishbal', list).map((x) => x.id),
    ['a'],
    'words run together',
  );
  assert.deepEqual(
    S.related('nuget', list).map((x) => x.id),
    ['b'],
    'a spelling mistake',
  );
  assert.deepEqual(
    S.related('chiken sosej', list).map((x) => x.id),
    ['c', 'b'],
    'spelling and the Malay word',
  );
  assert.deepEqual(
    S.related('basmathi', list).map((x) => x.id),
    ['d'],
  );
  assert.deepEqual(S.related('zzz', list), []);
});

test('wiring: checkout, rules, pages', () => {
  const idx = read('functions/index.js');
  assert.match(idx, /const offerResult = shopOffers\.apply\(/);
  assert.match(idx, /subtotal: afterOffers,/, 'a voucher counts on what is left after the offers');
  assert.match(
    idx,
    /order\.total = (withFee\()?Math\.round\(\(afterOffers - d\.amount\) \* 100\) \/ 100\)?;/,
  );
  assert.match(
    read('firestore.rules'),
    /match \/offers\/\{offerId\} \{\s*allow read: if true;\s*allow write: if false;/,
  );
  assert.match(
    read('src/lib/store.tsx'),
    /const offerDiscount = applyOffers\(offers, offerLines, offerCtx\);/,
  );
  assert.match(read('src/app/cart/page.tsx'), /<CartOfferHints \/>/);
  assert.match(read('src/app/product/page.tsx'), /<ProductOffers p=\{p\} \/>/);
  assert.match(read('src/app/promotions/page.tsx'), /<OffersList \/>/);
  assert.match(read('src/app/checkout/page.tsx'), /subtotal: afterOffers, phone/);
  assert.match(read('src/app/page.tsx'), /const close = related\(q, pool, 8\);/);
});
