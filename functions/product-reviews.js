// Product reviews: a customer rates what they bought once the order is
// delivered, from the order tracking page (the order number and the mobile
// number it was placed with, so guests can review too). One review per
// product per order, waiting for an admin to approve it (Admin → Reviews);
// approved ones show on the product page with the average.
//
// productReviews/{orderId}_{productId}: { productId, productName, orderRef,
//   name, rating 1–5, text, status pending | approved | rejected, createdAt }
// productRatings/{productId}: { count, avg, stars: {1..5}, updatedAt } —
// from the approved reviews (written by the server only).
// Used by functions/index.js (reviewProduct, trackOrder,
// productReviewWritten); tested in tests/product-reviews.test.mjs.
'use strict';

const MAX_TEXT = 600;
const str = (v) => (v == null ? '' : String(v)).trim();

/** What is wrong with a review ('' when fine). */
function problem(r) {
  r = r || {};
  if (!Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5) return 'Choose 1 to 5 stars.';
  if (str(r.text).length > MAX_TEXT) return `Keep the review under ${MAX_TEXT} characters.`;
  if (!str(r.name) || str(r.name).length > 60) return 'Enter your name (as it should show).';
  return '';
}

/** The order may be reviewed for this product: delivered and the product is in it. */
function canReview(order, productId) {
  if (!order || order.status !== 'Delivered' || !str(productId)) return false;
  return (Array.isArray(order.items) ? order.items : []).some((i) => str(i.sku) === str(productId));
}

const reviewId = (orderId, productId) =>
  `${str(orderId)}_${str(productId)}`.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 300);

/** The stored review. */
function reviewDoc({order, orderId, productId, rating, text, name}) {
  const item = (order.items || []).find((i) => str(i.sku) === str(productId)) || {};
  return {
    productId: str(productId),
    productName: str(item.name).slice(0, 200),
    orderId: str(orderId),
    orderRef: str(order.ref).slice(0, 20),
    name: str(name).slice(0, 60),
    rating,
    text: str(text).slice(0, MAX_TEXT),
    status: 'pending',
  };
}

/** The product's rating from its approved reviews. */
function summary(reviews) {
  const ok = (reviews || []).filter(
    (r) => r && r.status === 'approved' && r.rating >= 1 && r.rating <= 5,
  );
  const stars = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0};
  ok.forEach((r) => {
    stars[Math.round(r.rating)]++;
  });
  const avg = ok.length
    ? Math.round((ok.reduce((t, r) => t + r.rating, 0) / ok.length) * 10) / 10
    : 0;
  return {count: ok.length, avg, stars};
}

module.exports = {MAX_TEXT, problem, canReview, reviewId, reviewDoc, summary};
