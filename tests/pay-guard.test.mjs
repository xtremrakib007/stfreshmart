// Cash on delivery only while the ERP account allows it (functions/pay-guard.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const G = require('../functions/pay-guard.js');

test('no account standing (visitors, cash outlets, before the ERP sends it): allowed', () => {
  assert.equal(G.codAllowed(null, 100).ok, true);
  assert.equal(G.codAllowed({payLater: true, room: null}, 9999).ok, true);
});

test('overdue bills: pay now, with the amount and the oldest bill', () => {
  const g = G.codAllowed(
    {payLater: false, reason: 'overdue', overdueAmount: 420.5, oldest: '2026-11-01'},
    50,
    'RM',
  );
  assert.equal(g.ok, false);
  assert.equal(g.reason, 'overdue');
  assert.equal(
    g.message,
    'You have bills past their due date: RM420.50 (oldest from 2026-11-01). Cash on delivery comes back once they are paid. Please pay this order now, online or by QR.',
  );
  for (const r of ['stopped', 'not_approved', 'promises', 'slipping', 'other'])
    assert.equal(G.codAllowed({payLater: false, reason: r}, 1).ok, false, r);
});

test('credit limit: only what fits in the room left', () => {
  assert.equal(G.codAllowed({payLater: true, room: 100}, 100).ok, true);
  const g = G.codAllowed({payLater: true, room: 100}, 100.01, 'RM');
  assert.equal(g.reason, 'limit');
  assert.match(g.message, /past its credit limit \(RM100\.00 left\)/);
});

test('checkout hides cash on delivery; createOrder refuses it too', () => {
  const src = fs.readFileSync(new URL('../functions/index.js', import.meta.url), 'utf8');
  assert.match(
    src,
    /if \(memberUid && order\.payment\.method === 'cod' && \/\^\[A-Za-z0-9_-\]\{1,100\}\$\/\.test\(outletId\)\) \{/,
  );
  assert.match(src, /if \(!g\.ok\) throw new HttpsError\('failed-precondition', g\.message\);/);
  const page = fs.readFileSync(new URL('../src/app/checkout/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /\.\.\.\(codCheck\.ok\s*\?/);
  assert.match(page, /const payChoice = !codCheck\.ok && pay === 'cod'/);
});
