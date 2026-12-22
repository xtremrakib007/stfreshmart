// Product reviews after delivery (functions/product-reviews.js) and their wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const PR = require('../functions/product-reviews.js');
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

const order = {
  ref: 'WEB-ABCDE12345',
  status: 'Delivered',
  items: [
    {sku: 'p1', name: 'Fish ball 1kg', qty: 2},
    {sku: 'p2', name: 'Prawn', qty: 1},
  ],
};

test('what a review needs', () => {
  assert.equal(PR.problem({rating: 5, text: '', name: 'Ali'}), '');
  assert.match(PR.problem({rating: 0, name: 'Ali'}), /1 to 5 stars/);
  assert.match(PR.problem({rating: 4.5, name: 'Ali'}), /1 to 5 stars/);
  assert.match(PR.problem({rating: 6, name: 'Ali'}), /1 to 5 stars/);
  assert.match(PR.problem({rating: 3, name: ''}), /your name/);
  assert.match(PR.problem({rating: 3, name: 'x'.repeat(61)}), /your name/);
  assert.match(PR.problem({rating: 3, name: 'Ali', text: 'x'.repeat(601)}), /under 600/);
});

test('only delivered orders, only what was in them', () => {
  assert.equal(PR.canReview(order, 'p1'), true);
  assert.equal(PR.canReview(order, 'p9'), false);
  assert.equal(PR.canReview({...order, status: 'Out For Delivery'}, 'p1'), false);
  assert.equal(PR.canReview(order, ''), false);
  assert.equal(PR.canReview(null, 'p1'), false);
  assert.equal(PR.reviewId('o1', 'p1'), 'o1_p1');
  assert.equal(PR.reviewId('o/1', 'p 1'), 'o-1_p-1');
});

test('the stored review', () => {
  assert.deepEqual(
    PR.reviewDoc({
      order,
      orderId: 'o1',
      productId: 'p1',
      rating: 4,
      text: '  Fresh  ',
      name: ' Ali ',
    }),
    {
      productId: 'p1',
      productName: 'Fish ball 1kg',
      orderId: 'o1',
      orderRef: 'WEB-ABCDE12345',
      name: 'Ali',
      rating: 4,
      text: 'Fresh',
      status: 'pending',
    },
  );
});

test('the rating counts approved reviews only', () => {
  const s = PR.summary([
    {status: 'approved', rating: 5},
    {status: 'approved', rating: 4},
    {status: 'approved', rating: 4},
    {status: 'pending', rating: 1},
    {status: 'rejected', rating: 1},
  ]);
  assert.deepEqual(s, {count: 3, avg: 4.3, stars: {1: 0, 2: 0, 3: 0, 4: 2, 5: 1}});
  assert.deepEqual(PR.summary([]), {count: 0, avg: 0, stars: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}});
});

test('wiring: server, rules, pages', () => {
  const idx = read('functions/index.js');
  assert.match(idx, /exports\.reviewProduct = onCall\(/);
  assert.match(idx, /exports\.productReviewWritten = onDocumentWritten\(/);
  assert.match(idx, /if \(!PR\.canReview\(o, d\.sku\)\)/);
  assert.match(idx, /reviewed: reviewed\.has\(String\(i\.sku \|\| ''\)\)/);
  const r = read('firestore.rules');
  assert.match(
    r,
    /match \/productReviews\/\{id\} \{\s*allow read: if resource\.data\.status == 'approved' \|\| isAdmin\(\);\s*allow create: if false;/,
  );
  assert.match(
    r,
    /match \/productRatings\/\{productId\} \{\s*allow read: if true;\s*allow write: if false;/,
  );
  assert.match(read('src/app/track/page.tsx'), /httpsCallable\(\s*fns,\s*'reviewProduct',?\s*\)/);
  assert.match(read('src/app/product/page.tsx'), /<ProductReviews productId=\{p\.id\} \/>/);
  assert.match(read('src/app/admin/reviews.tsx'), /<ProductReviewsAdmin \/>/);
});
