'use client';
// Approved customer reviews, shared by /reviews and the home page, and the
// product reviews shown on the product page.
import {useEffect, useState} from 'react';
import {collection, doc, limit, onSnapshot, query, where} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {reportError} from '@/lib/errors';
import type {TimestampLike} from '@/lib/types';

export type Review = {
  id: string;
  name: string;
  business?: string;
  rating: number;
  text: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: TimestampLike | null;
};

export function Stars({n, size = 'text-base'}: {n: number; size?: string}) {
  return (
    <span className={'tracking-tight text-amber-500 ' + size} aria-label={`${n} / 5`}>
      {'★★★★★'.slice(0, Math.round(n))}
      <span className="text-ink/20">{'★★★★★'.slice(Math.round(n))}</span>
    </span>
  );
}

/** Approved reviews, newest first. */
export function useReviews(max = 100) {
  const [list, setList] = useState<Review[]>([]);
  useEffect(
    () =>
      onSnapshot(
        // Approved only (no index needed); newest first here.
        query(collection(db, 'reviews'), where('status', '==', 'approved'), limit(max)),
        (s) =>
          setList(
            s.docs
              .map((d) => ({id: d.id, ...d.data()}) as Review)
              .sort(
                (a, b) =>
                  (b.createdAt?.toDate?.().getTime() || 0) -
                  (a.createdAt?.toDate?.().getTime() || 0),
              ),
          ),
        (e) => reportError('reviews', e),
      ),
    [max],
  );
  return list;
}

export function ReviewCard({r}: {r: Review}) {
  const when = r.createdAt?.toDate?.();
  return (
    <article className="rounded-xl border border-line bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <Stars n={r.rating} />
        {when && <span className="text-xs text-ink/50">{when.toLocaleDateString()}</span>}
      </div>
      <p className="mt-2 whitespace-pre-line text-sm text-ink/80" translate="no">
        “{r.text}”
      </p>
      <p className="mt-2 text-sm font-semibold" translate="no">
        {r.name}
        {r.business ? <span className="font-normal text-ink/60"> · {r.business}</span> : null}
      </p>
    </article>
  );
}

// ── Product reviews (functions/product-reviews.js) ──
export type ProductReview = {
  id: string;
  productId: string;
  name: string;
  rating: number;
  text: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: TimestampLike | null;
};

/** A product's approved reviews and its rating (productRatings/{id}). */
export function useProductReviews(productId: string) {
  const [list, setList] = useState<ProductReview[]>([]);
  const [rating, setRating] = useState<{count: number; avg: number} | null>(null);
  useEffect(() => {
    if (!productId) return;
    const off1 = onSnapshot(
      query(
        collection(db, 'productReviews'),
        where('productId', '==', productId),
        where('status', '==', 'approved'),
        limit(50),
      ),
      (s) =>
        setList(
          s.docs
            .map((d) => ({id: d.id, ...d.data()}) as ProductReview)
            .sort(
              (a, b) =>
                (b.createdAt?.toDate?.().getTime() || 0) - (a.createdAt?.toDate?.().getTime() || 0),
            ),
        ),
      (e) => reportError('product-reviews', e),
    );
    const off2 = onSnapshot(
      doc(db, 'productRatings', productId),
      (s) => setRating(s.exists() ? (s.data() as {count: number; avg: number}) : null),
      (e) => reportError('product-rating', e),
    );
    return () => {
      off1();
      off2();
    };
  }, [productId]);
  return {list, rating};
}

/** On the product page: the average and the reviews (nothing when there are none). */
export function ProductReviews({productId}: {productId: string}) {
  const {list, rating} = useProductReviews(productId);
  if (!list.length) return null;
  const avg =
    rating && rating.count ? rating.avg : list.reduce((t, r) => t + r.rating, 0) / list.length;
  const count = rating && rating.count ? rating.count : list.length;
  return (
    <section className="space-y-3 border-t border-line/60 pt-3" aria-label="Reviews">
      <p className="flex items-center gap-2 text-sm">
        <Stars n={avg} />
        <span className="font-semibold">{avg.toFixed(1)}</span>
        <span className="text-ink/60">{`(${count} reviews)`}</span>
      </p>
      {list.slice(0, 10).map((r) => {
        const when = r.createdAt?.toDate?.();
        return (
          <article key={r.id} className="rounded-lg border border-line bg-white p-3">
            <div className="flex items-center justify-between gap-2">
              <Stars n={r.rating} size="text-sm" />
              {when && <span className="text-xs text-ink/50">{when.toLocaleDateString()}</span>}
            </div>
            {r.text && (
              <p className="mt-1 whitespace-pre-line text-sm text-ink/80" translate="no">
                {r.text}
              </p>
            )}
            <p className="mt-1 text-xs font-semibold" translate="no">
              {r.name}
            </p>
          </article>
        );
      })}
    </section>
  );
}
