'use client';
// Home page and Promotions: the banners an admin added (Admin → Settings).
import {useEffect, useState} from 'react';
import {collection, query, orderBy, onSnapshot} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import type {Banner} from '@/lib/types';
import {reportError} from '@/lib/errors';

export function BannerCarousel() {
  const [banners, setBanners] = useState<Banner[]>([]);
  const [rawIdx, setIdx] = useState(0);
  // Each photo's width ÷ height, once it has loaded.
  const [ratios, setRatios] = useState<Record<string, number>>({});
  useEffect(() => {
    // All banners in order, the active ones kept here: "active == true" plus an
    // order needs a composite index the project does not have, so that query
    // failed on every device except the admin's (whose browser still had the
    // banners in memory from the admin page).
    return onSnapshot(
      query(collection(db, 'banners'), orderBy('order', 'asc')),
      (s) =>
        setBanners(
          s.docs
            .map((d) => ({id: d.id, ...d.data()}) as Banner)
            .filter((b) => b.active === true && !!b.imageUrl),
        ),
      // Banners are optional; the catalogue still works without them.
      (e) => reportError('home:banners', e),
    );
  }, []);
  useEffect(() => {
    if (banners.length <= 1) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % banners.length), 5000);
    return () => clearInterval(t);
  }, [banners.length]);
  if (banners.length === 0) return null;
  const known = banners.map((b) => ratios[b.id]).filter((r): r is number => !!r);
  const frame = known.length ? Math.min(...known) : 0;
  // A banner removed while it was showing: start again from the first.
  const idx = rawIdx < banners.length ? rawIdx : 0;
  return (
    <div className="relative mb-4 overflow-hidden rounded-xl border border-line bg-white shadow-sm">
      {/* The whole photo always shows: the frame takes the banners' own shape
          (the tallest one's, so none is cut), and a photo of another shape is
          shrunk to fit, over a blurred copy of itself. */}
      <div
        className="relative max-h-[75vh] w-full"
        style={{aspectRatio: frame ? String(frame) : '3 / 1'}}
      >
        {banners.map((b, i) => (
          <div
            key={b.id}
            className={
              'absolute inset-0 transition-opacity duration-700 ' +
              (i === idx ? 'opacity-100' : 'pointer-events-none opacity-0')
            }
          >
            <img
              src={b.imageUrl}
              alt=""
              aria-hidden
              className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-xl"
            />
            <img
              src={b.imageUrl}
              alt={b.title || 'Promotion'}
              className="relative h-full w-full object-contain"
              onLoad={(e) => {
                const im = e.currentTarget;
                if (im.naturalWidth && im.naturalHeight)
                  setRatios((r) => ({...r, [b.id]: im.naturalWidth / im.naturalHeight}));
              }}
            />
          </div>
        ))}
      </div>
      {banners.length > 1 && (
        <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1.5">
          {banners.map((_, i) => (
            <button
              key={i}
              onClick={() => setIdx(i)}
              className={
                'h-2 rounded-full transition-all ' +
                (i === idx ? 'w-6 bg-white shadow' : 'w-2 bg-white/60')
              }
            />
          ))}
        </div>
      )}
      {banners.length > 1 && (
        <>
          <button
            onClick={() => setIdx((i) => (i - 1 + banners.length) % banners.length)}
            className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/30 px-2 py-1 text-white hover:bg-black/50 text-lg"
          >
            ‹
          </button>
          <button
            onClick={() => setIdx((i) => (i + 1) % banners.length)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/30 px-2 py-1 text-white hover:bg-black/50 text-lg"
          >
            ›
          </button>
        </>
      )}
    </div>
  );
}
