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
  // The banner opened large (tap a banner), or -1.
  const [viewing, setViewing] = useState(-1);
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
    if (viewing < 0) return;
    const keys = (e: KeyboardEvent) => {
      const n = banners.length;
      if (e.key === 'Escape') setViewing(-1);
      else if (e.key === 'ArrowRight') setViewing((v) => (v + 1) % n);
      else if (e.key === 'ArrowLeft') setViewing((v) => (v - 1 + n) % n);
    };
    document.addEventListener('keydown', keys);
    const scroll = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', keys);
      document.body.style.overflow = scroll;
    };
  }, [viewing, banners.length]);
  useEffect(() => {
    // No sliding while a banner is open large.
    if (banners.length <= 1 || viewing >= 0) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % banners.length), 5000);
    return () => clearInterval(t);
  }, [banners.length, viewing]);
  if (banners.length === 0) return null;
  const known = banners.map((b) => ratios[b.id]).filter((r): r is number => !!r);
  const frame = known.length ? Math.min(...known) : 0;
  // A banner removed while it was showing: start again from the first.
  const idx = rawIdx < banners.length ? rawIdx : 0;
  return (
    <div className="relative mb-4 overflow-hidden rounded-xl border border-line bg-white shadow-sm">
      {/* The whole photo always shows: the frame takes the banners' own shape
          (the tallest one's, so none is cut) up to a modest height, and a photo
          is shrunk to fit, over a blurred copy of itself. Tap to see it large. */}
      <div
        className="relative max-h-[200px] w-full sm:max-h-[260px] lg:max-h-[320px]"
        style={{aspectRatio: frame ? String(frame) : '3 / 1'}}
      >
        {banners.map((b, i) => (
          <button
            key={b.id}
            type="button"
            aria-label={`View ${b.title || 'promotion'} full size`}
            onClick={() => setViewing(i)}
            className={
              'absolute inset-0 block cursor-zoom-in overflow-hidden transition-opacity duration-700 ' +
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
          </button>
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
      {viewing >= 0 && banners[viewing] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Promotion photo"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3"
          onClick={() => setViewing(-1)}
        >
          <img
            src={banners[viewing].imageUrl}
            alt={banners[viewing].title || 'Promotion'}
            className="max-h-[90vh] max-w-[95vw] rounded-lg object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
          <button
            aria-label="Close"
            className="absolute right-3 top-3 rounded-full bg-white/15 px-3 py-1.5 text-xl text-white hover:bg-white/30"
            onClick={() => setViewing(-1)}
          >
            ✕
          </button>
          {banners.length > 1 && (
            <>
              <button
                aria-label="Previous"
                className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 px-3 py-2 text-2xl text-white hover:bg-white/30"
                onClick={(e) => {
                  e.stopPropagation();
                  setViewing((v) => (v - 1 + banners.length) % banners.length);
                }}
              >
                ‹
              </button>
              <button
                aria-label="Next"
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 px-3 py-2 text-2xl text-white hover:bg-white/30"
                onClick={(e) => {
                  e.stopPropagation();
                  setViewing((v) => (v + 1) % banners.length);
                }}
              >
                ›
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
