// Order by photo or voice note (functions/list-orders.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../functions/list-orders.js');
const roles = require('../functions/staff-roles.js');

test('what a customer sends: up to 5 uploaded photos or voice notes, or a note', () => {
  assert.match(L.checkSend({}).error, /photo of your list/);
  assert.deepEqual(L.checkSend({note: ' 2 ctn milk '}), {paths: [], note: '2 ctn milk'});
  const p = (i, ext = 'jpg') => `lists/abcdef0123456789abcd${i}.${ext}`;
  assert.equal(L.checkSend({paths: [p(1), p(2, 'webm'), p(3, 'm4a')]}).paths.length, 3);
  assert.match(L.checkSend({paths: [1, 2, 3, 4, 5, 6].map((i) => p(i))}).error, /Up to 5/);
  assert.match(L.checkSend({paths: [p(1), p(1)]}).error, /did not upload/);
  for (const bad of [
    'problems/abcdef0123456789abcd1.jpg',
    'lists/../x.jpg',
    'lists/abcdef0123456789abcd1.pdf',
  ])
    assert.match(L.checkSend({paths: [bad]}).error, /did not upload/, bad);
  assert.equal(L.kindOf('image/jpeg'), 'photo');
  assert.equal(L.kindOf('audio/webm'), 'voice');
  assert.equal(L.kindOf('application/pdf'), '');
});

test('staff lines: known products, whole quantities, then a Quick order link', () => {
  const known = new Set(['A1', 'B2']);
  const lines = L.cleanLines(
    [
      {sku: 'A1', qty: 2.7, unit: 'CTN'},
      {sku: 'B2', qty: 5},
      {sku: 'ZZ', qty: 1},
      {sku: 'A1', qty: 0},
      {sku: 'B2', qty: -3},
    ],
    known,
  );
  assert.deepEqual(lines, [
    {sku: 'A1', qty: 2, unit: 'CTN'},
    {sku: 'B2', qty: 5, unit: 'PCS'},
  ]);
  const path = L.listPath(lines, 'L-AB12CD');
  assert.ok(path.startsWith('/quick-order?lines='));
  const q = new URLSearchParams(path.split('?')[1]);
  assert.equal(q.get('lines'), 'A1\t2\tc\nB2\t5\tp');
  assert.equal(q.get('from'), 'L-AB12CD');
  assert.equal(L.listRef('ab12cd34ef'), 'L-AB12CD');
});

test('which job roles prepare lists, and the pushes', () => {
  const p = (role, staffRole) => ({role, staffRole, active: true});
  assert.equal(roles.canPrepareLists(p('admin')), true);
  assert.equal(roles.canPrepareLists(p('staff', 'office')), true);
  assert.equal(roles.canPrepareLists(p('staff', 'sr')), true);
  assert.equal(roles.canPrepareLists(p('staff', 'delivery')), false);
  assert.equal(roles.canPrepareLists(p('staff', 'storeman')), false);
  assert.equal(roles.canPrepareLists(p('customer')), false);
  assert.equal(roles.canPrepareLists({...p('admin'), active: false}), false);
  assert.match(L.staffPush('Kedai Ali', 'L-1').body, /Kedai Ali sent L-1/);
  assert.equal(L.readyPush('L-1', '/quick-order?lines=x').url, '/quick-order?lines=x');
  assert.match(L.closedPush('L-1', '').body, /chat with us/);
});

test('the pages, the callables and the rules are wired', () => {
  const fn = fs.readFileSync(new URL('../functions/index.js', import.meta.url), 'utf8');
  assert.match(fn, /exports\.sendOrderList = onCall/);
  assert.match(fn, /exports\.prepareOrderList = onCall/);
  assert.match(fn, /canPrepareLists\(me\.data\(\)\)/);
  const fr = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.match(fr, /match \/listOrders\/\{id\} \{[\s\S]*?allow write: if false;/);
  const sr = fs.readFileSync(new URL('../storage.rules', import.meta.url), 'utf8');
  assert.match(sr, /match \/lists\/\{file\} \{[\s\S]*?request\.auth != null/);
  assert.ok(fs.existsSync(new URL('../src/app/send-list/page.tsx', import.meta.url)));
  const admin = fs.readFileSync(new URL('../src/app/admin/page.tsx', import.meta.url), 'utf8');
  assert.match(admin, /shown === 'Lists' && <ListsAdmin \/>/);
});
