'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./pricing.js');

// 1 CTN = 24 PCS. Visitor: RM10/pc, promo 9, RM220/ctn, slabs 10+ pcs @ 8.5, 5+ ctn @ 200.
const product = {
  retailPrice: 10,
  promoPrice: 9,
  ctnSize: 24,
  ctnPrice: 220,
  priceSlabs: [
    {minQty: 10, price: 8.5},
    {unit: 'CTN', minQty: 5, price: 200},
  ],
};
const member = {price: 9.5, ctnPrice: 210, slabs: [{unit: 'PCS', minQty: 10, price: 8}]};
const wholesale = {
  price: 8,
  ctnPrice: 180,
  slabs: [
    {unit: 'PCS', minQty: 50, price: 7},
    {unit: 'CTN', minQty: 10, price: 170},
  ],
};
const staff = {price: 7.5};
const price = (tier, unit, qty, extra = {}) =>
  P.unitPrice({product, unit, qty, tier, member, wholesale, staff, ...extra});

test('visitors: slab for the unit, else promo (pieces only), else list price', () => {
  assert.equal(price('visitor', 'PCS', 1), 9, 'promo');
  assert.equal(price('visitor', 'PCS', 10), 8.5, 'piece slab');
  assert.equal(price('visitor', 'CTN', 1), 220, 'carton price, promo is per piece');
  assert.equal(price('visitor', 'CTN', 5), 200, 'carton slab');
  assert.equal(price('visitor', 'PCS', 5 * 24), 8.5, 'carton slabs do not count pieces');
  // Visitors never get member or wholesale lists, even if passed.
  assert.equal(price('visitor', 'PCS', 100), 8.5);
});

test('members: lowest of visitor and member lists', () => {
  assert.equal(price('member', 'PCS', 1), 9, 'promo 9 beats member 9.5');
  assert.equal(price('member', 'PCS', 10), 8, 'member slab 8 beats visitor slab 8.5');
  assert.equal(price('member', 'CTN', 1), 210);
  assert.equal(price('member', 'CTN', 5), 200, 'visitor carton slab beats member carton price');
});

test('wholesale: lowest of visitor, member and wholesale lists', () => {
  assert.equal(price('wholesale', 'PCS', 1), 8);
  assert.equal(price('wholesale', 'PCS', 10), 8, 'member slab ties wholesale price');
  assert.equal(price('wholesale', 'PCS', 50), 7);
  assert.equal(price('wholesale', 'CTN', 1), 180);
  assert.equal(price('wholesale', 'CTN', 10), 170);
  // No wholesale list for this product: member prices still apply.
  assert.equal(price('wholesale', 'PCS', 10, {wholesale: null}), 8);
});

test('a better customer type never pays more', () => {
  for (const unit of ['PCS', 'CTN'])
    for (const qty of [1, 2, 5, 9, 10, 11, 49, 50, 100, 500]) {
      const v = price('visitor', unit, qty);
      const m = price('member', unit, qty);
      const w = price('wholesale', unit, qty);
      assert.ok(m <= v && w <= m, `${unit} x${qty}: ${v} ${m} ${w}`);
    }
});

test('staff: staff price, carton = staff carton price or price × carton size', () => {
  assert.equal(price('staff', 'PCS', 100), 7.5, 'no slabs for staff');
  assert.equal(price('staff', 'CTN', 1), 180, '7.5 × 24');
  assert.equal(price('staff', 'CTN', 1, {staff: {price: 7.5, ctnPrice: 175}}), 175);
  assert.equal(
    price('staff', 'PCS', 1, {staff: {price: 0}}),
    0,
    'a staff price of 0 is honoured, as before',
  );
  assert.equal(price('staff', 'PCS', 10, {staff: null}), 8.5, 'no staff price: visitor rules');
});

test('cartons only when the product has a carton size of 2+ and a carton price', () => {
  assert.ok(Number.isNaN(price('visitor', 'CTN', 1, {product: {...product, ctnSize: 1}})));
  assert.ok(Number.isNaN(price('visitor', 'CTN', 1, {product: {...product, ctnPrice: 0}})));
  assert.ok(Number.isNaN(price('wholesale', 'CTN', 1, {product: {retailPrice: 5}})));
  assert.equal(P.sellsCartons(product), true);
  assert.equal(P.piecesFor(product, 'CTN', 3), 72);
  assert.equal(P.piecesFor(product, 'PCS', 3), 3);
});

test('price lists saved before this change keep their old meaning', () => {
  const old = {
    retailPrice: 10,
    promoPrice: 0,
    priceSlabs: [
      {minQty: 5, price: 7},
      {minQty: 10, price: 6},
    ],
  };
  const q = (qty, tier = 'visitor', m = null) => P.unitPrice({product: old, qty, tier, member: m});
  assert.deepEqual(
    [q(1), q(4), q(5), q(9), q(10)],
    [10, 10, 7, 7, 6],
    'slabs without a unit are pieces',
  );
  assert.equal(q(1, 'member', {price: 9, setInShop: true}), 9, 'old member doc {price}');
  assert.equal(q(10, 'member', {price: 9}), 6, 'member price only when lower');
  assert.equal(q(1, 'member', {price: 0}), 10, 'member price 0 = none');
  // Bad slab rows are ignored.
  const bad = {
    ...old,
    priceSlabs: [
      {minQty: 0, price: 1},
      {minQty: 3, price: -1},
      {minQty: 'x', price: 2},
    ],
  };
  assert.equal(P.unitPrice({product: bad, qty: 5, tier: 'visitor'}), 10);
});

test('price breaks for the product page slab table', () => {
  assert.deepEqual(P.priceBreaks({product, unit: 'PCS', tier: 'visitor'}), [
    {minQty: 1, price: 9},
    {minQty: 10, price: 8.5},
  ]);
  assert.deepEqual(P.priceBreaks({product, unit: 'PCS', tier: 'wholesale', member, wholesale}), [
    {minQty: 1, price: 8},
    {minQty: 50, price: 7},
  ]);
  assert.deepEqual(P.priceBreaks({product, unit: 'CTN', tier: 'member', member}), [
    {minQty: 1, price: 210},
    {minQty: 5, price: 200},
  ]);
  assert.deepEqual(
    P.priceBreaks({
      product,
      unit: 'CTN',
      tier: 'visitor',
      ctnSize: 1,
      ...{product: {retailPrice: 1}},
    }),
    [],
  );
});

test('carton-only products: no single pieces, for anyone; ignored without cartons', () => {
  const only = {...product, cartonOnly: true};
  for (const tier of ['visitor', 'member', 'wholesale', 'staff'])
    assert.ok(Number.isNaN(price(tier, 'PCS', 10, {product: only})), tier);
  assert.equal(price('wholesale', 'CTN', 1, {product: only}), 180);
  assert.equal(P.sellsPieces(only), false);
  assert.equal(P.sellsPieces(product), true);
  // Marked carton-only but no carton to sell: pieces stay, or it could not be bought at all.
  assert.equal(P.sellsPieces({retailPrice: 5, cartonOnly: true}), true);
  assert.equal(
    P.unitPrice({product: {retailPrice: 5, cartonOnly: true}, qty: 1, tier: 'visitor'}),
    5,
  );
  assert.deepEqual(P.priceBreaks({product: only, unit: 'PCS', tier: 'visitor'}), []);
});

test("a customer's own ERP price list: the lowest price wins", () => {
  const p0 = {retailPrice: 10, promoPrice: 9, ctnSize: 12, ctnPrice: 110};
  const customer = {price: 8, ctnPrice: 96};
  const m = {price: 9.5};
  assert.equal(P.unitPrice({product: p0, qty: 1, tier: 'member', member: m, customer}), 8);
  assert.equal(
    P.unitPrice({product: p0, unit: 'CTN', qty: 1, tier: 'wholesale', member: m, customer}),
    96,
  );
  // Visitors never get it, and a promotion lower than the list stays
  assert.equal(P.unitPrice({product: p0, qty: 1, tier: 'visitor', customer}), 9);
  assert.equal(P.unitPrice({product: {...p0, promoPrice: 7}, qty: 1, tier: 'member', customer}), 7);
});
