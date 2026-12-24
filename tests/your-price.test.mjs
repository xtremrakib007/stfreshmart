// "Your price" labels, My prices and the statements card (src/app/account/documents.tsx).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const P = require('../functions/pricing.js');

test("a price is the customer's own only when their list makes it lower", () => {
  const product = {id: 'A', price: 10, retailPrice: 10, stock: 9};
  const own = {price: 8};
  const withList = P.unitPrice({product, tier: 'member', customer: own, qty: 1});
  const without = P.unitPrice({product, tier: 'member', customer: null, qty: 1});
  assert.equal(withList, 8);
  assert.equal(without, 10);
  // A list price above the normal one is never charged, so it is not "your price".
  assert.equal(P.unitPrice({product, tier: 'member', customer: {price: 12}, qty: 1}), 10);
});

test('statement links: this month, last month, last 3 months', () => {
  const src = fs.readFileSync(new URL('../src/app/account/documents.tsx', import.meta.url), 'utf8');
  const months = new Function(
    'now',
    src
      .match(/export function statementMonths[\s\S]*?\n\}/)[0]
      .replace(/^export function statementMonths\(now: Date\): \{[^}]*\} \{/, '')
      .replace(/\(d: Date\)/g, '(d)')
      .replace(/\n\}$/, ''),
  );
  assert.deepEqual(months(new Date(2026, 0, 15)), {thisMonth: '2026-01', lastMonth: '2025-12'});
  assert.deepEqual(months(new Date(2026, 6, 31)), {thisMonth: '2026-07', lastMonth: '2026-06'});
  assert.match(src, /\$\{portalUrl\}&stmt=\$\{encodeURIComponent\(stmt\)\}/);
});

test('the card, the product page and My account use them', () => {
  const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.match(read('../src/app/product-card.tsx'), /const own = ownPrice\(p, 1, mainUnit\)/);
  assert.match(read('../src/app/product/page.tsx'), /\(your own prices\)/);
  const acc = read('../src/app/account/page.tsx');
  assert.match(acc, /<DocumentsCard portalUrl=\{portalUrl\} \/>/);
  assert.match(acc, /<MyPricesCard \/>/);
  assert.match(read('../src/lib/store.tsx'), /customer: null, unit, qty/);
});
