// Account credit at checkout (functions/store-credit.js): what can be spent,
// held for orders the ERP has not taken yet, paid in full or in part.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const SC = require('../functions/store-credit.js');
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('credit held for other orders cannot be spent again', () => {
  assert.equal(SC.usable(null), 0);
  assert.equal(SC.usable({available: 50}), 50);
  assert.equal(SC.usable({available: 50, pending: {a: 20, b: 5.5}}), 24.5);
  assert.equal(SC.usable({available: 10, pending: {a: 20}}), 0);
  assert.equal(SC.usable({available: 10, pending: {a: -5}}), 10, 'nothing negative is held');
});

test('the order takes what it needs; the rest is paid as chosen', () => {
  assert.deepEqual(SC.applyCredit({available: 50, pending: {a: 20}}, 40), {credit: 30, toPay: 10});
  assert.deepEqual(SC.applyCredit({available: 50}, 12.345), {credit: 12.35, toPay: 0});
  assert.deepEqual(SC.applyCredit(null, 40), {credit: 0, toPay: 40});
  assert.match(
    SC.creditLine(30, 10, 'RM'),
    /Paid from account credit: -RM30\.00\nLeft to pay: RM10\.00/,
  );
  assert.match(SC.creditLine(10, 0, 'RM'), /Nothing left to pay/);
  assert.equal(SC.creditLine(0, 10, 'RM'), '');
});

test('wiring: checkout, the hold, its release, online payment, pages and rules', () => {
  const idx = read('functions/index.js');
  // Read and held in the order's transaction; only for an ERP account.
  assert.match(
    idx,
    /if \(useCredit && memberUid && !buyer && \/\^\[A-Za-z0-9_-\]\{1,100\}\$\/\.test\(outletId\)\)/,
  );
  assert.match(idx, /const creditSnap = await tx\.get\(creditRef\);/);
  assert.match(idx, /\{pending: \{\[ref\.id\]: order\.creditApplied\}/);
  assert.match(
    idx,
    /if \(c\.toPay === 0\) order\.payment = \{\.\.\.storeCredit\.PAID_BY_CREDIT\};/,
  );
  // Online: the bill is for what is left, and the callback checks that amount.
  assert.match(idx, /amount: result\.creditApplied > 0 \? result\.toPay : result\.total,/);
  assert.match(idx, /Number\(o\.creditApplied\) > 0 \? o\.toPay : o\.total/);
  assert.match(idx, /exports\.orderCreditRelease = onDocumentUpdated\(/);
  assert.match(idx, /\[`pending\.\$\{event\.params\.id\}`\]: FieldValue\.delete\(\)/);
  const checkout = read('src/app/checkout/page.tsx');
  assert.match(checkout, /Use my account credit/);
  assert.match(checkout, /\.\.\.\(creditUse > 0 \? \{useCredit: true\} : \{\}\)/);
  assert.match(read('src/app/account/page.tsx'), /💳 Account credit/);
  assert.match(read('src/app/track/page.tsx'), /Paid from your account credit/);
  assert.match(read('src/lib/store.tsx'), /doc\(db, 'customerCredit', outletId\)/);
  const rules = read('firestore.rules');
  assert.match(
    rules,
    /match \/customerCredit\/\{outletId\} \{[\s\S]*?me\(\)\.get\('erpOutletId', ''\) == outletId\)\);\s*allow write: if false;/,
  );
});
