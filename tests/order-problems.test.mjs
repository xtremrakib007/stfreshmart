// Report a problem with a delivered order (functions/order-problems.js),
// the tracking page form and the admin list.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const OP = require('../functions/order-problems.js');
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

const NOW = Date.parse('2026-12-20T10:00:00+08:00');
const order = {
  ref: 'WEB-ABCDE12345',
  status: 'Delivered',
  erpOrderId: 'WEB-ABCDE12345',
  customer: {name: 'Kedai Ali', phone: '012-3456789'},
  delivery: {date: '2026-12-18'},
  items: [
    {sku: 'FB1', name: 'Fish ball 1kg', unit: 'PKT', qty: 4, price: 12.5},
    {
      sku: 'FB1',
      name: 'Fish ball 1kg',
      unit: 'CTN',
      qty: 2,
      price: 140,
      byCarton: true,
      ctnSize: 12,
    },
    {sku: 'PR2', name: 'Prawn', unit: 'PKT', qty: 1, price: 40},
  ],
};
const req = (lines, more = {}) => ({resolution: 'refund', lines, ...more});

test('only delivered orders, within 14 days of delivery', () => {
  assert.equal(OP.cannotReport(order, NOW), '');
  assert.match(
    OP.cannotReport({...order, status: 'Out For Delivery'}, NOW),
    /once the order is delivered/,
  );
  assert.match(OP.cannotReport(order, Date.parse('2027-01-02T10:00:00+08:00')), /up to 14 days/);
});

test('pieces and cartons are separate lines; the ERP gets pieces', () => {
  const r = OP.check(
    order,
    req([
      {sku: 'FB1', unit: 'PCS', qty: 2, reason: 'damaged'},
      {sku: 'FB1', unit: 'CTN', qty: 1, reason: 'expired'},
    ]),
  );
  assert.equal(r.error, undefined);
  assert.deepEqual(
    r.lines.map((l) => [l.unit, l.qty, l.pieces, l.reason]),
    [
      ['PKT', 2, 2, 'damaged'],
      ['CTN', 1, 12, 'expired'],
    ],
  );
  assert.equal(r.value, 165);
});

test('no more than ordered, less what was already reported (turned-down reports do not count)', () => {
  const earlier = [
    {status: 'received', lines: [{sku: 'FB1', unit: 'PKT', qty: 3}]},
    {status: 'rejected', lines: [{sku: 'PR2', unit: 'PKT', qty: 1}]},
  ];
  assert.match(
    OP.check(order, req([{sku: 'FB1', unit: 'PCS', qty: 2, reason: 'damaged'}]), earlier).error,
    /at most 1/,
  );
  assert.equal(
    OP.check(order, req([{sku: 'PR2', unit: 'PCS', qty: 1, reason: 'missing'}]), earlier).error,
    undefined,
  );
  assert.match(
    OP.check(order, req([{sku: 'XX', unit: 'PCS', qty: 1, reason: 'missing'}])).error,
    /not on this order/,
  );
  assert.match(
    OP.check(order, req([{sku: 'PR2', unit: 'PCS', qty: 1, reason: 'smelly'}])).error,
    /what is wrong/,
  );
  assert.match(
    OP.check(order, req([{sku: 'PR2', unit: 'PCS', qty: 0.5, reason: 'missing'}])).error,
    /whole numbers/,
  );
  assert.match(OP.check(order, req([])).error, /at least one item/);
  assert.match(
    OP.check(order, req([{sku: 'PR2', qty: 1, reason: 'missing'}], {resolution: 'cash'})).error,
    /credit or replacements/,
  );
  assert.match(
    OP.check(order, req([{sku: 'PR2', qty: 1, reason: 'missing'}], {photos: ['a', 'b', 'c', 'd']}))
      .error,
    /at most 3 photos/,
  );
});

test('photos: only problems/<random>.<image>', () => {
  assert.ok(OP.photoPathOk('problems/abcdef0123456789abcdef01.jpg'));
  assert.ok(!OP.photoPathOk('receipts/abcdef0123456789abcdef01.jpg'));
  assert.ok(!OP.photoPathOk('problems/../x.jpg'));
  assert.ok(!OP.photoPathOk('problems/abcdef0123456789abcdef01.svg'));
});

test('the stored report, what the customer sees and the push on a decision', () => {
  const r = OP.check(order, req([{sku: 'PR2', unit: 'PCS', qty: 1, reason: 'missing'}]));
  const d = OP.problemDoc({
    order,
    orderId: 'o1',
    ...r,
    resolution: 'refund',
    note: ' gone ',
    photos: [],
  });
  assert.equal(d.status, 'new');
  assert.equal(d.erpOrderId, 'WEB-ABCDE12345');
  assert.equal(d.note, 'gone');
  const v = OP.customerView('p1', {
    ...d,
    status: 'done',
    creditNoteNo: 'CN-000007',
    creditAmount: 40,
  });
  assert.equal(v.statusLabel, 'Sorted');
  assert.equal(v.lines[0].reason, 'Missing');
  assert.equal(v.creditAmount, 40);
  assert.match(
    OP.decisionPush(
      'WEB-ABCDE12345',
      {status: 'accepted'},
      {...d, status: 'done', creditAmount: 40, creditNoteNo: 'CN-000007'},
    ).body,
    /credited 40\.00 .*CN-000007/,
  );
  assert.match(
    OP.decisionPush(
      'WEB-ABCDE12345',
      {status: 'received'},
      {...d, resolution: 'replace', status: 'done', replacementOrderNo: 'RPL-1'},
    ).body,
    /Replacements .* on the way \(RPL-1\)/,
  );
  assert.match(
    OP.decisionPush('X', {status: 'received'}, {...d, status: 'rejected', decisionNote: 'Not ours'})
      .body,
    /Not ours/,
  );
  assert.equal(OP.decisionPush('X', {status: 'new'}, {...d, status: 'new'}), null);
});

test('wiring: the callable, tracking page, form, admin tab and rules', () => {
  const idx = read('functions/index.js');
  assert.match(idx, /exports\.reportOrderProblem = onCall\(/);
  assert.match(idx, /exports\.orderProblemPush = onDocumentUpdated\(/);
  assert.match(idx, /canReport: !OP\.cannotReport\(o, Date\.now\(\)\)/);
  assert.match(idx, /photos\.push\(\{path, url: await getDownloadURL\(file\)\}\)/);
  const form = read('src/app/track/report-problem.tsx');
  // The form's reasons are the server's.
  for (const [k, v] of Object.entries(OP.REASONS)) assert.ok(form.includes(`${k}: '${v}'`), k);
  assert.match(form, /httpsCallable\(\s*fns,\s*'reportOrderProblem',?\s*\)/);
  assert.match(read('src/app/track/page.tsx'), /Report a problem with this order/);
  assert.match(read('src/app/admin/page.tsx'), /shown === 'Problems' && <ProblemsAdmin \/>/);
  assert.match(read('firestore.rules'), /match \/orderProblems\/\{id\}/);
  assert.match(read('storage.rules'), /match \/problems\/\{file\}/);
});
