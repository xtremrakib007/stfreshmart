// Several buyers per business (functions/buyers.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const B = require('../functions/buyers.js');

const owner = {
  uid: 'm60111',
  role: 'customer',
  active: true,
  name: 'Kedai Ali',
  erpOutletId: 'O1',
  priceTier: 'wholesale',
};

test("only an outlet's own, set-up account has buyers", () => {
  assert.equal(B.canHaveBuyers(owner), true);
  assert.equal(B.canHaveBuyers({...owner, buyerOf: 'x'}), false, 'buyers do not add buyers');
  assert.equal(B.canHaveBuyers({...owner, signupPending: true}), false);
  assert.equal(B.canHaveBuyers({...owner, mustChangePassword: true}), false);
  assert.equal(B.canHaveBuyers({...owner, erpOutletId: ''}), false);
  assert.equal(B.canHaveBuyers({...owner, active: false}), false);
  assert.equal(B.canHaveBuyers({...owner, role: 'staff'}), false);
});

test("a buyer gets the business's outlet and prices, and follows changes", () => {
  const b = B.buyerDoc(owner, {name: ' Siti ', phone: '60122', limit: 500}, 'T');
  assert.equal(b.buyerOf, 'm60111');
  assert.equal(b.erpOutletId, 'O1');
  assert.deepEqual(b.erpOutletIds, ['O1']);
  assert.equal(b.priceTier, 'wholesale');
  assert.equal(b.name, 'Siti');
  assert.equal(b.mustChangePassword, true);
  assert.equal(b.portalUrl, undefined, 'no balance page');
  assert.deepEqual(B.followOwner(owner, b), {});
  assert.deepEqual(B.followOwner({...owner, erpOutletId: 'O2', priceTier: 'member'}, b), {
    erpOutletId: 'O2',
    erpOutletIds: ['O2'],
    priceTier: 'member',
  });
  assert.equal(B.followOwner({...owner, active: false}, b).active, false);
  assert.equal(B.followOwner(null, b).active, false, 'a deleted business closes its buyers');
});

test('limits and approvals', () => {
  assert.equal(B.cleanLimit(''), null);
  assert.equal(B.cleanLimit(undefined), null);
  assert.equal(B.cleanLimit('250.555'), 250.56);
  assert.equal(B.cleanLimit(0), 0);
  assert.equal(B.cleanLimit(-1), undefined);
  assert.equal(B.cleanLimit('abc'), undefined);
  const buyer = {buyerOf: 'm1', orderLimit: 500};
  assert.equal(B.needsApproval(buyer, 500), false);
  assert.equal(B.needsApproval(buyer, 500.01), true);
  assert.equal(B.needsApproval({buyerOf: 'm1', orderLimit: null}, 99999), false);
  assert.equal(B.needsApproval({buyerOf: 'm1', orderLimit: 0}, 1), true, '0 = every order');
  assert.equal(B.needsApproval({orderLimit: 1}, 99), false, 'owners never need it');
  const now = Date.UTC(2026, 0, 10);
  const a = {status: 'approved', buyerUid: 'b1', total: 800, answeredAt: now - 3600e3};
  assert.equal(B.approvalCovers(a, 'b1', 800, now), true);
  assert.equal(B.approvalCovers(a, 'b1', 650, now), true, 'less than approved is fine');
  assert.equal(B.approvalCovers(a, 'b1', 800.01, now), false);
  assert.equal(B.approvalCovers(a, 'b2', 100, now), false, 'another buyer');
  assert.equal(B.approvalCovers({...a, usedBy: 'o1'}, 'b1', 100, now), false, 'used once');
  assert.equal(B.approvalCovers({...a, status: 'waiting'}, 'b1', 100, now), false);
  assert.equal(B.approvalCovers(a, 'b1', 100, now + 4 * 86400e3), false, 'expired after 3 days');
  assert.deepEqual(
    B.cleanAskLines([
      {sku: 'A', qty: 2.9, unit: 'CTN'},
      {sku: '', qty: 1},
      {sku: 'B', qty: 0},
      {sku: 'C', qty: 3},
    ]),
    [
      {sku: 'A', qty: 2, unit: 'CTN'},
      {sku: 'C', qty: 3, unit: 'PCS'},
    ],
  );
});

test('checkout, rules and pages are wired', () => {
  const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  const fn = read('../functions/index.js');
  for (const name of [
    'addBuyer',
    'updateBuyer',
    'askOrderApproval',
    'answerOrderApproval',
    'buyersFollowOwner',
  ])
    assert.match(fn, new RegExp(`exports\\.${name} = `), name);
  assert.match(fn, /if \(useCredit && memberUid && !buyer &&/);
  assert.match(
    fn,
    /buyers\.approvalCovers\(\s*aSnap\.exists \? aSnap\.data\(\) : null,\s*buyer\.uid,\s*order\.total,/,
  );
  assert.match(fn, /tx\.update\(approvalRef, \{\s*status: 'used',\s*usedBy: ref\.id/);
  const rules = read('../firestore.rules');
  assert.match(rules, /resource\.data\.get\('buyerOf', ''\) == request\.auth\.uid/);
  assert.match(rules, /match \/orderApprovals\/\{id\} \{[\s\S]*?allow write: if false;/);
  assert.match(rules, /me\(\)\.get\('buyerOf', ''\) == ''/, 'buyers do not read the credit');
  assert.match(read('../src/app/checkout/page.tsx'), /disabled=\{busy \|\| !agree \|\| needsAsk\}/);
  assert.match(read('../src/app/account/page.tsx'), /<BuyersCard uid=\{user\.uid\}/);
});
