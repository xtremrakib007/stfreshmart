'use client';
// Reviews customers wrote on /reviews, and product reviews from the order
// tracking page after delivery: approve to show them, or turn them down.
import {useEffect, useState} from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {reportError} from '@/lib/errors';
import {Stars, type Review, type ProductReview} from '../reviews-lib';

export function ReviewsAdmin() {
  const [list, setList] = useState<(Review & {phone?: string})[]>([]);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'reviews'), orderBy('createdAt', 'desc'), limit(200)),
        (s) => setList(s.docs.map((d) => ({id: d.id, ...d.data()}) as Review)),
        (e) => reportError('admin:reviews', e),
      ),
    [],
  );
  const set = (id: string, status: 'approved' | 'rejected') =>
    updateDoc(doc(db, 'reviews', id), {status}).catch((e) => reportError('admin:review', e));
  const pending = list.filter((r) => r.status === 'pending');
  return (
    <div className="space-y-3">
      <ProductReviewsAdmin />
      <h3 className="pt-2 font-bold">Shop reviews</h3>
      <p className="text-sm text-ink/60">
        {`${pending.length} waiting.`} Approved reviews show on the Reviews page; turned-down ones
        stay hidden.
      </p>
      {list.length === 0 && <p className="text-sm text-ink/60">No reviews yet.</p>}
      {list.map((r) => (
        <div
          key={r.id}
          className={
            'rounded-lg border bg-white p-3 ' +
            (r.status === 'pending' ? 'border-amber-400' : 'border-line')
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Stars n={r.rating} />
              <span className="font-semibold" translate="no">
                {r.name}
              </span>
              {r.business && <span className="text-sm text-ink/60">{r.business}</span>}
              {r.phone && <span className="text-xs text-ink/50">{r.phone}</span>}
            </div>
            <span className="text-xs font-semibold uppercase text-ink/50">{r.status}</span>
          </div>
          <p className="mt-1 whitespace-pre-line text-sm" translate="no">
            {r.text}
          </p>
          <div className="mt-2 flex gap-2">
            {r.status !== 'approved' && (
              <button className="btn px-3 py-1 text-xs" onClick={() => set(r.id, 'approved')}>
                Approve
              </button>
            )}
            {r.status !== 'rejected' && (
              <button className="btn-alt px-3 py-1 text-xs" onClick={() => set(r.id, 'rejected')}>
                Hide
              </button>
            )}
            <button
              className="px-2 text-xs text-label hover:underline"
              onClick={() =>
                confirm('Delete this review?') &&
                deleteDoc(doc(db, 'reviews', r.id)).catch((e) => reportError('admin:review:del', e))
              }
            >
              Delete
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

// Product reviews (functions/product-reviews.js): shown on the product page once approved.
type PR = ProductReview & {productName?: string; orderRef?: string};
function ProductReviewsAdmin() {
  const [list, setList] = useState<PR[]>([]);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'productReviews'), orderBy('createdAt', 'desc'), limit(200)),
        (s) => setList(s.docs.map((d) => ({id: d.id, ...d.data()}) as PR)),
        (e) => reportError('admin:product-reviews', e),
      ),
    [],
  );
  const set = (id: string, status: 'approved' | 'rejected') =>
    updateDoc(doc(db, 'productReviews', id), {status}).catch((e) =>
      reportError('admin:product-review', e),
    );
  const pending = list.filter((r) => r.status === 'pending');
  return (
    <div className="space-y-3">
      <h3 className="font-bold">Product reviews</h3>
      <p className="text-sm text-ink/60">
        {`${pending.length} waiting.`} Customers rate products from the order tracking page once the
        order is delivered. Approved reviews show on the product page with the average.
      </p>
      {list.length === 0 && <p className="text-sm text-ink/60">No product reviews yet.</p>}
      {list.map((r) => (
        <div
          key={r.id}
          className={
            'rounded-lg border bg-white p-3 ' +
            (r.status === 'pending' ? 'border-amber-400' : 'border-line')
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Stars n={r.rating} />
              <span className="font-semibold" translate="no">
                {r.productName}
              </span>
              <span className="text-sm text-ink/60" translate="no">
                {r.name}
              </span>
              {r.orderRef && <span className="font-mono text-xs text-ink/50">{r.orderRef}</span>}
            </div>
            <span className="text-xs font-semibold uppercase text-ink/50">{r.status}</span>
          </div>
          {r.text && (
            <p className="mt-1 whitespace-pre-line text-sm" translate="no">
              {r.text}
            </p>
          )}
          <div className="mt-2 flex gap-2">
            {r.status !== 'approved' && (
              <button className="btn px-3 py-1 text-xs" onClick={() => set(r.id, 'approved')}>
                Approve
              </button>
            )}
            {r.status !== 'rejected' && (
              <button className="btn-alt px-3 py-1 text-xs" onClick={() => set(r.id, 'rejected')}>
                Hide
              </button>
            )}
            <button
              className="px-2 text-xs text-label hover:underline"
              onClick={() =>
                confirm('Delete this review?') &&
                deleteDoc(doc(db, 'productReviews', r.id)).catch((e) =>
                  reportError('admin:product-review:del', e),
                )
              }
            >
              Delete
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
