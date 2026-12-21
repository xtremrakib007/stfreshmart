// Urgent delivery: normal orders come on the delivery days; an urgent order
// goes by rented transport, with a charge quoted each time on WhatsApp.
// The ERP copies the quote to the shop order as `urgent` (functions/urgent.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const U = require('../functions/urgent.js');
const I = require('../src/lib/i18n.js');
for (const c of ['ms', 'bn', 'hi', 'ur', 'ne', 'th']) require(`../src/lib/i18n/${c}.js`);
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('the urgent view: only urgent orders, charge owed once agreed', () => {
  assert.equal(U.urgentView({method: 'STANDARD DELIVERY', urgent: {state: 'accepted'}}), null);
  assert.deepEqual(U.urgentView({method: 'URGENT DELIVERY'}), {
    state: 'requested',
    charge: 0,
    owed: 0,
  });
  assert.deepEqual(
    U.urgentView({method: 'URGENT DELIVERY', urgent: {state: 'quoted', charge: 45}}),
    {
      state: 'quoted',
      charge: 45,
      owed: 0,
    },
  );
  for (const state of ['accepted', 'sent'])
    assert.equal(
      U.urgentView({method: 'URGENT DELIVERY', urgent: {state, charge: '45.005'}}).owed,
      45.01,
    );
  for (const state of ['declined', 'withdrawn'])
    assert.equal(U.urgentView({method: 'URGENT DELIVERY', urgent: {state, charge: 45}}).owed, 0);
  assert.equal(
    U.urgentView({method: 'URGENT DELIVERY', urgent: {state: 'weird'}}).state,
    'requested',
  );
  assert.equal(
    U.urgentView({method: 'URGENT DELIVERY', urgent: {state: 'quoted', charge: -3}}).charge,
    0,
  );
});

test('the total adds an agreed charge to the goods (as delivered)', () => {
  assert.equal(U.totalWithUrgent({method: 'STANDARD DELIVERY', total: 100}), 100);
  assert.equal(
    U.totalWithUrgent({
      method: 'URGENT DELIVERY',
      total: 100,
      urgent: {state: 'quoted', charge: 30},
    }),
    100,
  );
  assert.equal(
    U.totalWithUrgent({
      method: 'URGENT DELIVERY',
      total: 100,
      deliveredTotal: 90,
      urgent: {state: 'sent', charge: 30},
    }),
    120,
  );
});

test('Track your order shows the quote and the charge', () => {
  const f = read('functions/index.js');
  assert.match(f, /total: urgentDelivery\.totalWithUrgent\(o\),/);
  assert.match(f, /urgent: urgentDelivery\.urgentView\(o\),/);
  const t = read('src/app/track/page.tsx');
  assert.match(t, /function urgentText\(/);
  for (const s of ['quoted', 'accepted', 'sent', 'declined', 'withdrawn'])
    assert.match(t, new RegExp(`case '${s}':`));
  assert.match(t, /o\.urgent && o\.urgent\.owed > 0/);
});

test('checkout, the delivery page and admin explain urgent delivery', () => {
  const c = read('src/app/checkout/page.tsx');
  assert.match(c, /Urgent orders go by rented transport and cost extra\./);
  assert.match(c, /done\.method === M\.urgent/);
  assert.match(read('src/app/delivery/page.tsx'), /'Can you deliver urgently\?'/);
  const a = read('src/app/admin/orders.tsx');
  assert.match(a, /const URGENT_STATE: Record<string, string> = \{/);
  assert.match(a, /\(invOrder\.total \|\| 0\) \+ urgentOwed\(invOrder\)/);
});

test('the urgent texts read in each language', () => {
  assert.equal(
    I.translate(
      'Urgent delivery charge: RM45.00. Please answer on WhatsApp to agree or say no.',
      'ms',
    ),
    'Caj penghantaran segera: RM45.00. Sila jawab di WhatsApp untuk setuju atau tolak.',
  );
  assert.equal(
    I.translate('Sent by urgent transport (RM30.00).', 'bn'),
    'জরুরি গাড়িতে পাঠানো হয়েছে (RM30.00)।',
  );
  assert.equal(I.translate('Can you deliver urgently?', 'th'), 'จัดส่งด่วนได้ไหม?');
});
