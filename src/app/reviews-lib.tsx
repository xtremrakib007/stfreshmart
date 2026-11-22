'use client';
// Approved customer reviews, shared by /reviews and the home page.
import {useEffect, useState} from 'react';
import {collection, limit, onSnapshot, query, where} from 'firebase/firestore';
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
