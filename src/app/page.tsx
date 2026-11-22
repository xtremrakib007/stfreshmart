'use client';
import {useState, useMemo, useEffect, useRef} from 'react';
import Link from 'next/link';
import {collection, query, orderBy, onSnapshot} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import type {Banner} from '@/lib/types';
import {CTN, cartonSize, sellsCartons, sellsPieces} from '@/lib/pricing';
import {reportError} from '@/lib/errors';

const CAT_EMOJIS: Record<string, string> = {
  FROZEN: '❄️',
  'SOFT DRINKS': '🥤',
  DRINKS: '🥤',
  BEVERAGE: '🧃',
  DRY: '🌾',
  RUNCHIT: '🛒',
  SPICES: '🌶️',
  FRESH: '🥦',
  FRUITS: '🍎',
  COSMETICS: '✨',
  TOBACCO: '🍂',
  MINYAK: '🛢️',
  BEEF: '🥩',
  MUTTON: '🐑',
  FISH: '🐟',
  POULTRY: '🐔',
  GENERAL: '📦',
};

function BannerCarousel() {
  const [banners, setBanners] = useState<Banner[]>([]);
  const [rawIdx, setIdx] = useState(0);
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
  // A banner removed while it was showing: start again from the first.
  const idx = rawIdx < banners.length ? rawIdx : 0;
  return (
    <div className="relative mb-4 overflow-hidden rounded-xl border border-line bg-white shadow-sm">
      <div className="relative aspect-[3/1] sm:aspect-[4/1] w-full">
        {banners.map((b, i) => (
          <img
            key={b.id}
            src={b.imageUrl}
            alt={b.title || 'Promotion'}
            className={
              'absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ' +
              (i === idx ? 'opacity-100' : 'opacity-0')
            }
          />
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

/** Categories match whatever their case or surrounding spaces ("Beef", "BEEF "). */
const catKey = (c: string | undefined) => (c || '').trim().toLowerCase();

/** Product cards drawn at first, and added each time the shopper nears the end of the list. */
const PAGE_SIZE = 48;

export default function Home() {
  const {products, price, breaks, stockState, setQty, qtyOf, settings, tier} = useStore();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const initialCat = params.get('cat') || '';
    const initialQ = params.get('q') || '';
    // Read after the first render so the static HTML and the first client render match.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    if (initialCat) setCat(initialCat);
    if (initialQ) setQ(initialQ);

    const onPopState = () => {
      const p = new URLSearchParams(window.location.search);
      setCat(p.get('cat') || '');
      setQ(p.get('q') || '');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function selectCategory(newCat: string) {
    setCat(newCat);
    const params = new URLSearchParams(window.location.search);
    if (newCat) params.set('cat', newCat);
    else params.delete('cat');
    const newUrl = window.location.pathname + (params.toString() ? `?${params.toString()}` : '');
    window.history.pushState(null, '', newUrl);
  }

  // One pass over the catalogue for the category list and its counts.
  const {visible, categories, countByCategory} = useMemo(() => {
    const visible = products.filter((p) => p.status !== 'hidden');
    const names = new Map<string, string>();
    const counts = new Map<string, number>();
    for (const p of visible) {
      const key = catKey(p.category);
      counts.set(key, (counts.get(key) || 0) + 1);
      if (key && !names.has(key)) names.set(key, p.category.trim());
    }
    return {
      visible,
      categories: Array.from(names.values()).sort((a, b) => a.localeCompare(b)),
      countByCategory: counts,
    };
  }, [products]);

  const list = useMemo(() => {
    const term = q.toLowerCase();
    const wanted = catKey(cat);
    return visible.filter(
      (p) =>
        (!wanted || catKey(p.category) === wanted) && (p.name + p.sku).toLowerCase().includes(term),
    );
  }, [visible, cat, q]);

  // Draw the matching cards in pages; a new search or category starts again at one page.
  const filterKey = `${cat}\u0000${q}`;
  const [shown, setShown] = useState({key: filterKey, count: PAGE_SIZE});
  const shownCount = shown.key === filterKey ? shown.count : PAGE_SIZE;
  const hasMore = list.length > shownCount;
  const showMore = () => setShown({key: filterKey, count: shownCount + PAGE_SIZE});
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting))
          setShown({key: filterKey, count: shownCount + PAGE_SIZE});
      },
      {rootMargin: '600px'},
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, filterKey, shownCount]);
  return (
    <>
      <BannerCarousel />
      <div className="mb-3 flex flex-col sm:flex-row gap-2">
        <input
          className="inp flex-1"
          placeholder="Search by name or SKU"
          value={q}
          onChange={(e) => {
            const val = e.target.value;
            setQ(val);
            const params = new URLSearchParams(window.location.search);
            if (val) params.set('q', val);
            else params.delete('q');
            const newUrl =
              window.location.pathname + (params.toString() ? `?${params.toString()}` : '');
            window.history.replaceState(null, '', newUrl);
          }}
          aria-label="Search products"
        />

        <div className="sm:w-64 shrink-0">
          <select
            className="inp cursor-pointer font-medium bg-white"
            value={cat}
            onChange={(e) => selectCategory(e.target.value)}
            aria-label="Filter by category"
          >
            <option value="">{`📂 All Categories (${visible.length})`}</option>
            {categories.map((c) => {
              const emoji = CAT_EMOJIS[c.toUpperCase()] || '📦';
              const count = countByCategory.get(catKey(c)) || 0;
              return (
                <option key={c} value={c}>
                  {emoji} {c} ({count})
                </option>
              );
            })}
          </select>
        </div>
      </div>

      <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
        <button
          onClick={() => selectCategory('')}
          className={
            'whitespace-nowrap rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ' +
            (cat === ''
              ? 'border-ink bg-ink text-white'
              : 'border-line bg-white text-ink/80 hover:border-ink/50')
          }
        >
          {`All (${visible.length})`}
        </button>
        {categories.map((c) => {
          const emoji = CAT_EMOJIS[c.toUpperCase()] || '📦';
          const count = countByCategory.get(catKey(c)) || 0;
          return (
            <button
              key={c}
              onClick={() => selectCategory(c)}
              className={
                'whitespace-nowrap rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ' +
                (catKey(cat) === catKey(c)
                  ? 'border-ink bg-ink text-white'
                  : 'border-line bg-white text-ink/80 hover:border-ink/50')
              }
            >
              {emoji} {c} ({count})
            </button>
          );
        })}
      </div>
      {list.length === 0 && (
        <p className="py-16 text-center text-ink/60">
          No products match. Try another search or category.
        </p>
      )}
      <div className="grid grid-cols-3 gap-2 sm:gap-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {list.slice(0, shownCount).map((p) => {
          const s = stockState(p);
          // Carton-only products show and sell the carton; others the piece.
          const pieces = sellsPieces(p);
          const mainUnit = pieces ? undefined : CTN;
          // This visitor's own price for one unit; struck-through list price when lower.
          const shown = price(p, 1, mainUnit);
          const hasPromo =
            tier !== 'staff' && !!p.promoPrice && p.promoPrice > 0 && p.promoPrice < p.retailPrice;
          const listPrice = pieces ? p.retailPrice : (p.ctnPrice ?? shown);
          const lower = tier !== 'staff' && shown < listPrice;
          const pcsBreaks = breaks(p, mainUnit);
          const cartons = sellsCartons(p);
          const inCart = qtyOf(p.id),
            inCartCtn = qtyOf(p.id, CTN);
          return (
            <article
              key={p.id}
              className={
                'flex flex-col overflow-hidden rounded-lg border bg-white shadow-sm hover:border-ink/30 transition-colors ' +
                (hasPromo ? 'border-red-300 ring-1 ring-red-200' : 'border-line')
              }
            >
              <Link
                href={`/product?id=${p.id}${cat ? `&cat=${encodeURIComponent(cat)}` : ''}`}
                className="group relative flex aspect-square w-full items-center justify-center overflow-hidden bg-white p-2 sm:p-3 border-b border-line"
              >
                {hasPromo && (
                  <span className="absolute top-1 left-1 z-[1] rounded bg-red-500 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-bold text-white shadow">
                    SALE
                  </span>
                )}
                {p.imageUrl ? (
                  <img
                    src={p.imageUrl}
                    alt={p.name}
                    loading="lazy"
                    className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-105"
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = 'none';
                    }}
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center rounded bg-frost text-2xl sm:text-3xl text-ink/30">
                    📦
                  </div>
                )}
              </Link>
              <div className="flex flex-1 flex-col justify-between gap-1 p-2 sm:p-2.5">
                <div>
                  <h2
                    className="text-[11px] sm:text-sm font-semibold leading-tight line-clamp-2 min-h-[1.75rem] sm:min-h-[2.25rem]"
                    title={p.name}
                  >
                    {p.name}
                  </h2>
                  <div className="mt-0.5">
                    {lower && (
                      <p className="text-[9px] sm:text-xs text-ink/50 line-through leading-none">
                        {settings.currency}
                        {listPrice.toFixed(2)}
                      </p>
                    )}
                    <p
                      className={
                        'text-xs sm:text-base font-extrabold leading-none ' +
                        (hasPromo ? 'text-red-600' : 'text-ink')
                      }
                    >
                      {settings.currency}
                      {shown.toFixed(2)}
                      <span className="text-[9px] sm:text-xs font-normal text-ink/60">
                        /{pieces ? p.unit : `CTN of ${cartonSize(p)}`}
                      </span>
                    </p>
                    {pcsBreaks.length > 1 && (
                      <p className="text-[9px] sm:text-[10px] text-blue-700 font-semibold leading-tight mt-0.5">
                        {`Bulk from ${settings.currency}${pcsBreaks[pcsBreaks.length - 1].price.toFixed(2)}`}
                      </p>
                    )}
                    {cartons && pieces && (
                      <p className="text-[9px] sm:text-[10px] text-ink/70 leading-tight mt-0.5">
                        {`Carton of ${cartonSize(p)}: ${settings.currency}${price(p, 1, CTN).toFixed(2)}`}
                      </p>
                    )}
                  </div>
                  <p
                    className={
                      'mt-0.5 text-[9px] sm:text-xs font-medium ' +
                      (s === 'In Stock'
                        ? 'text-brine'
                        : s === 'Low Stock'
                          ? 'text-amber-700'
                          : 'text-label')
                    }
                  >
                    {s}
                  </p>
                </div>
                {pieces && (
                  <button
                    className="btn mt-1.5 w-full text-[10px] sm:text-xs py-1 px-1 sm:py-2 sm:px-3 font-semibold rounded truncate"
                    disabled={s === 'Out Of Stock'}
                    onClick={() => setQty(p.id, inCart + 1)}
                    title={inCart ? `In cart: ${inCart}` : 'Add to cart'}
                  >
                    {inCart ? `In cart (${inCart})` : 'Add to cart'}
                  </button>
                )}
                {cartons && (
                  <button
                    className={
                      (pieces ? 'btn-alt mt-1' : 'btn mt-1.5') +
                      ' w-full text-[10px] sm:text-xs py-1 px-1 sm:py-1.5 sm:px-3 font-semibold rounded truncate'
                    }
                    disabled={p.stock < (inCartCtn + 1) * cartonSize(p)}
                    onClick={() => setQty(p.id, inCartCtn + 1, CTN)}
                    title={inCartCtn ? `Cartons in cart: ${inCartCtn}` : 'Add a carton'}
                  >
                    {inCartCtn
                      ? `Cartons (${inCartCtn})`
                      : pieces
                        ? '+ Carton'
                        : 'Add carton to cart'}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {hasMore && (
        <div ref={sentinel} className="mt-4 text-center">
          <button className="btn-alt" onClick={showMore}>
            {`Show more (${list.length - shownCount} left)`}
          </button>
        </div>
      )}
    </>
  );
}
