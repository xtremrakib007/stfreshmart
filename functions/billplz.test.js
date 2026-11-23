'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const B = require('./billplz.js');

test('callback signature: Billplz key+value pairs, sorted, joined with |, HMAC-SHA256', () => {
  const key = 'S-test-xsignature-key';
  const fields = {
    id: 'W_79pJDk',
    collection_id: 'inbmmepb',
    paid: 'true',
    state: 'paid',
    amount: '20000',
    paid_amount: '20000',
    paid_at: '2026-11-24 10:00:00 +0800',
    transaction_id: 'TX1',
    transaction_status: 'completed',
  };
  const sig = B.signature(fields, key);
  assert.match(sig, /^[a-f0-9]{64}$/);
  // Same as computing it by hand.
  const src = Object.keys(fields)
    .map((k) => k + fields[k])
    .sort()
    .join('|');
  assert.equal(sig, require('crypto').createHmac('sha256', key).update(src).digest('hex'));
  assert.ok(B.verify({...fields, x_signature: sig}, key));
  assert.ok(!B.verify({...fields, paid_amount: '1', x_signature: sig}, key), 'changed amount');
  assert.ok(!B.verify({...fields, x_signature: sig}, 'other-key'), 'wrong key');
  assert.ok(!B.verify({...fields}, key), 'no signature');
  assert.ok(!B.verify({...fields, x_signature: sig}, ''), 'no key set up');
});

test('ready only with every setting and the switch on', () => {
  const cfg = {
    enabled: true,
    apiKey: 'abcdefghij123',
    collectionId: 'inbmmepb',
    xSignatureKey: 'S-1234567890',
  };
  assert.ok(B.ready(cfg));
  assert.ok(!B.ready({...cfg, enabled: false}));
  assert.ok(!B.ready({...cfg, apiKey: ''}));
  assert.ok(!B.ready(null));
  assert.equal(B.base(true), 'https://www.billplz-sandbox.com/api/v3');
  assert.equal(B.base(false), 'https://www.billplz.com/api/v3');
});
