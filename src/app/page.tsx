'use client';
import {matcher, related} from '@/lib/search';
import {ScanButton} from './scan';
import {useState, useMemo, useEffect} from 'react';
import {doc, onSnapshot} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import type {Product} from '@/lib/types';
import {ProductCard} from './product-card';
import {BannerCarousel} from './banners';
import {ReviewCard, useReviews} from './reviews-lib';
import Link from 'next/link';
import {CTN, PCS, type Unit} from '@/lib/pricing';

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

/** Categories match whatever their case or surrounding spaces ("Beef", "BEEF "). */
const catKey = (c: string | undefined) => (c || '').trim().toLowerCase();
const emojiFor = (c: string) => CAT_EMOJIS[c.trim().toUpperCase()] || '📦';
/** Each category tile has its own colour, the same every time (from its name). */
const TILE_COLORS = [
  'bg-gradient-to-br from-teal-600 to-teal-800',
  'bg-gradient-to-br from-rose-500 to-rose-700',
  'bg-gradient-to-br from-sky-500 to-sky-700',
  'bg-gradient-to-br from-amber-500 to-amber-700',
  'bg-gradient-to-br from-emerald-500 to-emerald-700',
  'bg-gradient-to-br from-indigo-500 to-indigo-700',
  'bg-gradient-to-br from-orange-500 to-orange-700',
  'bg-gradient-to-br from-fuchsia-500 to-fuchsia-700',
  'bg-gradient-to-br from-cyan-600 to-cyan-800',
  'bg-gradient-to-br from-lime-600 to-lime-800',
];
const tileColor = (c: string) =>
  TILE_COLORS[
    [...c.trim().toUpperCase()].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) %
      TILE_COLORS.length
  ];

/** Products on one page of a category or search. */
const PAGE_SIZE = 24;
/** Products in each category row on the home page. */
const ROW_SIZE = 12;

type Sort = 'recommended' | 'name' | 'priceAsc' | 'priceDesc';

function setUrl(params: Record<string, string>, push: boolean) {
  const q = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(params))
    if (v) q.set(k, v);
    else q.delete(k);
  const url = window.location.pathname + (q.toString() ? `?${q.toString()}` : '');
  if (push) window.history.pushState(null, '', url);
  else window.history.replaceState(null, '', url);
}

function SearchBox({
  value,
  onChange,
  big,
}: {
  value: string;
  onChange: (v: string) => void;
  big?: boolean;
}) {
  return (
    <div className="relative w-full">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40">
        🔍
      </span>
      <input
        className={
          'w-full rounded-xl border border-line bg-white pl-10 pr-16 shadow-sm outline-none focus:border-brine ' +
          (big ? 'py-3.5 text-base' : 'py-2.5 text-sm')
        }
        placeholder="Search by name, code or barcode"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Search products"
        type="search"
      />
      <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
        {value && (
          <button
            className="px-1 text-ink/40 hover:text-ink"
            onClick={() => onChange('')}
            aria-label="Clear search"
          >
            ✕
          </button>
        )}
        <ScanButton onCode={onChange} />
      </div>
    </div>
  );
}

function SectionHead({title, action}: {title: string; action?: React.ReactNode}) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <h2 className="text-lg font-extrabold tracking-tight sm:text-xl">{title}</h2>
      {action}
    </div>
  );
}

/** A row of product cards that scrolls sideways (home page). */
function Row({items, from}: {items: Product[]; from: string}) {
  return (
    <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
      {items.map((p) => (
        <div key={p.id} className="w-[44%] shrink-0 snap-start sm:w-48 lg:w-52">
          <ProductCard p={p} from={from} />
        </div>
      ))}
    </div>
  );
}

type Bought = {sku: string; unit: Unit; qty: number; n?: number};
/**
 * What this shopper bought before: their account's history (createOrder keeps
 * it in buyAgain/{uid}), or for a guest the last order placed in this browser.
 */
function useBuyAgain(uid: string) {
  const [data, setData] = useState<{items: Bought[]; last: Bought[]}>({items: [], last: []});
  useEffect(() => {
    const local = (): Bought[] => {
      try {
        const v = JSON.parse(localStorage.getItem('fh-last-order') || '[]');
        return Array.isArray(v) ? v : [];
      } catch {
        return [];
      }
    };
    if (!uid) {
      const last = local();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage
      setData({items: last, last});
      return;
    }
    return onSnapshot(
      doc(db, 'buyAgain', uid),
      (s) => {
        const d = s.data() || {};
        const items = Object.values((d.items || {}) as Record<string, Bought>).sort(
          (a, b) => (b.n || 0) - (a.n || 0),
        );
        const last = Array.isArray(d.last) && d.last.length ? (d.last as Bought[]) : local();
        setData({items: items.length ? items : last, last});
      },
      () => setData({items: local(), last: local()}),
    );
  }, [uid]);
  return data;
}

export default function Home() {
  const {products, price, settings, user, setQty, qtyOf} = useStore();
  const bought = useBuyAgain(user?.uid || '');
  const reviews = useReviews(3);
  const [addedMsg, setAddedMsg] = useState('');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [sort, setSort] = useState<Sort>('recommended');
  const [inStockOnly, setInStockOnly] = useState(false);
  // Brand and price range (per piece), next to sort
  const [brand, setBrand] = useState('');
  const [minP, setMinP] = useState('');
  const [maxP, setMaxP] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const read = () => {
      const p = new URLSearchParams(window.location.search);
      setCat(p.get('cat') || '');
      setQ(p.get('q') || '');
      setPage(Math.max(1, Number(p.get('page')) || 1));
    };
    // Read after the first render so the static HTML and the first client render match.
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);

  const goCategory = (c: string) => {
    setCat(c);
    setQ('');
    setPage(1);
    setUrl({cat: c, q: '', page: ''}, true);
    window.scrollTo({top: 0, behavior: 'smooth'});
  };
  const search = (v: string) => {
    setQ(v);
    setPage(1);
    setUrl({q: v, page: ''}, false);
  };
  const goPage = (n: number) => {
    setPage(n);
    setUrl({page: n > 1 ? String(n) : ''}, true);
    window.scrollTo({top: 0, behavior: 'smooth'});
  };

  // One pass over the catalogue: what is shown, the categories and their first photo.
  const {visible, categories} = useMemo(() => {
    const visible = products.filter((p) => p.status !== 'hidden');
    const byKey = new Map<string, {name: string; count: number; image: string; items: Product[]}>();
    for (const p of visible) {
      const key = catKey(p.category);
      if (!key) continue;
      const c = byKey.get(key) || {name: p.category.trim(), count: 0, image: '', items: []};
      c.count++;
      if (!c.image && p.imageUrl && p.stock > 0) c.image = p.imageUrl;
      c.items.push(p);
      byKey.set(key, c);
    }
    const categories = Array.from(byKey.values()).sort((a, b) => a.name.localeCompare(b.name));
    return {visible, categories};
  }, [products]);

  // In stock first, then those with a photo: the shop's best face on every list.
  const rank = (p: Product) => (p.stock > 0 ? 0 : 2) + (p.imageUrl ? 0 : 1);
  const listing = !!(cat || q.trim());
  const list = useMemo(() => {
    if (!listing) return [];
    const term = q.trim().toLowerCase();
    const find = matcher(term);
    const wanted = catKey(cat);
    const lo = parseFloat(minP),
      hi = parseFloat(maxP);
    const byPrice = (p: Product) => price(p, 1);
    const out = visible.filter(
      (p) =>
        (!wanted || catKey(p.category) === wanted) &&
        (!term || find(p)) &&
        (!inStockOnly || p.stock > 0) &&
        (!brand || (p.brand || '').trim().toLowerCase() === brand) &&
        (!(lo >= 0) || byPrice(p) >= lo) &&
        (!(hi > 0) || byPrice(p) <= hi),
    );
    out.sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name)
        : sort === 'priceAsc'
          ? byPrice(a) - byPrice(b)
          : sort === 'priceDesc'
            ? byPrice(b) - byPrice(a)
            : rank(a) - rank(b) || a.name.localeCompare(b.name),
    );
    return out;
  }, [listing, visible, cat, q, inStockOnly, sort, price, brand, minP, maxP]);
  // A search that finds nothing: products that come close (spelling, part
  // of the words), else in-stock products with photos.
  const suggestions = useMemo(() => {
    if (list.length || !q.trim()) return {close: false, items: [] as Product[]};
    const pool = visible.filter((p) => !inStockOnly || p.stock > 0);
    const close = related(q, pool, 8);
    if (close.length) return {close: true, items: close};
    return {close: false, items: [...pool].sort((a, b) => rank(a) - rank(b)).slice(0, 8)};
  }, [list, q, visible, inStockOnly]);
  // Brands among the products in this category / search
  const brands = useMemo(() => {
    const wanted = catKey(cat);
    const m = new Map<string, string>();
    visible.forEach((p) => {
      const b = (p.brand || '').trim();
      if (b && (!wanted || catKey(p.category) === wanted)) m.set(b.toLowerCase(), b);
    });
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [visible, cat]);

  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const pageItems = list.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const onSale = useMemo(
    () =>
      visible
        .filter(
          (p) => p.promoPrice && p.promoPrice > 0 && p.promoPrice < p.retailPrice && p.stock > 0,
        )
        .slice(0, ROW_SIZE),
    [visible],
  );
  const catName = categories.find((c) => catKey(c.name) === catKey(cat))?.name || cat;

  // ── Category or search results ──
  if (listing)
    return (
      <div className="space-y-4">
        <nav className="flex flex-wrap items-center gap-1 text-sm text-ink/60">
          <button className="hover:text-brine hover:underline" onClick={() => goCategory('')}>
            Home
          </button>
          <span>›</span>
          <span className="font-semibold text-ink">{cat ? catName : 'Search'}</span>
        </nav>
        <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
          <aside className="hidden lg:block">
            <div className="sticky top-24 rounded-xl border border-line bg-white p-2">
              <p className="px-2 py-1.5 text-xs font-bold uppercase tracking-wide text-ink/50">
                Categories
              </p>
              <button
                onClick={() => goCategory('')}
                className="block w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-frost"
              >
                🏠 Home
              </button>
              {categories.map((c) => (
                <button
                  key={c.name}
                  onClick={() => goCategory(c.name)}
                  className={
                    'flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm ' +
                    (catKey(c.name) === catKey(cat)
                      ? 'bg-brine font-semibold text-white'
                      : 'hover:bg-frost')
                  }
                >
                  <span className="truncate">
                    {emojiFor(c.name)} {c.name}
                  </span>
                  <span className="ml-2 text-xs opacity-60">{c.count}</span>
                </button>
              ))}
            </div>
          </aside>
          <section className="min-w-0 space-y-4">
            <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-3 sm:p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">
                  {cat
                    ? `${emojiFor(catName)} ${catName}`
                    : q.trim()
                      ? `Results for “${q.trim()}”`
                      : 'All products'}
                </h1>
                <p className="text-sm text-ink/60">{`${list.length} products`}</p>
              </div>
              <SearchBox value={q} onChange={search} />
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <label className="flex items-center gap-2">
                  <span className="text-ink/60">Sort by</span>
                  <select
                    className="rounded-lg border border-line bg-white px-2 py-1.5"
                    value={sort}
                    onChange={(e) => {
                      setSort(e.target.value as Sort);
                      goPage(1);
                    }}
                  >
                    <option value="recommended">Recommended</option>
                    <option value="name">Name A–Z</option>
                    <option value="priceAsc">Price: low to high</option>
                    <option value="priceDesc">Price: high to low</option>
                  </select>
                </label>
                {brands.length > 1 && (
                  <label className="flex items-center gap-2">
                    <span className="text-ink/60">Brand</span>
                    <select
                      className="rounded-lg border border-line bg-white px-2 py-1.5"
                      value={brand}
                      onChange={(e) => {
                        setBrand(e.target.value);
                        goPage(1);
                      }}
                    >
                      <option value="">All</option>
                      {brands.map(([k, b]) => (
                        <option key={k} value={k}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="flex items-center gap-1">
                  <span className="text-ink/60">Price</span>
                  <input
                    className="w-16 rounded-lg border border-line bg-white px-2 py-1.5"
                    inputMode="decimal"
                    placeholder="min"
                    aria-label="Lowest price"
                    value={minP}
                    onChange={(e) => {
                      setMinP(e.target.value.replace(/[^0-9.]/g, ''));
                      goPage(1);
                    }}
                  />
                  <span className="text-ink/40">–</span>
                  <input
                    className="w-16 rounded-lg border border-line bg-white px-2 py-1.5"
                    inputMode="decimal"
                    placeholder="max"
                    aria-label="Highest price"
                    value={maxP}
                    onChange={(e) => {
                      setMaxP(e.target.value.replace(/[^0-9.]/g, ''));
                      goPage(1);
                    }}
                  />
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={inStockOnly}
                    onChange={(e) => {
                      setInStockOnly(e.target.checked);
                      goPage(1);
                    }}
                  />
                  In stock only
                </label>
                {/* Phones: the categories as a menu */}
                <select
                  className="rounded-lg border border-line bg-white px-2 py-1.5 lg:hidden"
                  value={categories.find((c) => catKey(c.name) === catKey(cat))?.name || ''}
                  onChange={(e) => goCategory(e.target.value)}
                  aria-label="Filter by category"
                >
                  <option value="">{`All Categories (${visible.length})`}</option>
                  {categories.map((c) => (
                    <option key={c.name} value={c.name}>
                      {`${emojiFor(c.name)} ${c.name} (${c.count})`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {list.length === 0 ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-dashed border-line bg-white py-10 text-center">
                  <p className="text-ink/60">No products match. Try another search or category.</p>
                  <button className="btn-alt mt-4" onClick={() => goCategory('')}>
                    Browse all products
                  </button>
                </div>
                {suggestions.items.length > 0 && (
                  <section className="space-y-2" aria-label="Suggestions">
                    <h2 className="font-bold">
                      {suggestions.close ? 'Did you mean one of these?' : 'Popular products'}
                    </h2>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                      {suggestions.items.map((p) => (
                        <ProductCard key={p.id} p={p} />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {pageItems.map((p) => (
                  <ProductCard key={p.id} p={p} from={cat} />
                ))}
              </div>
            )}
            {pages > 1 && (
              <nav
                className="flex flex-wrap items-center justify-center gap-1.5 pt-2"
                aria-label="Pages"
              >
                <button
                  className="btn-alt px-3"
                  disabled={current <= 1}
                  onClick={() => goPage(current - 1)}
                >
                  ‹ Previous
                </button>
                {Array.from({length: pages}, (_, i) => i + 1)
                  .filter((n) => n === 1 || n === pages || Math.abs(n - current) <= 1)
                  .map((n, i, arr) => (
                    <span key={n} className="flex items-center gap-1.5">
                      {i > 0 && n - arr[i - 1] > 1 && <span className="px-1 text-ink/40">…</span>}
                      <button
                        className={n === current ? 'btn min-w-9 px-3' : 'btn-alt min-w-9 px-3'}
                        onClick={() => goPage(n)}
                        aria-current={n === current ? 'page' : undefined}
                      >
                        {n}
                      </button>
                    </span>
                  ))}
                <button
                  className="btn-alt px-3"
                  disabled={current >= pages}
                  onClick={() => goPage(current + 1)}
                >
                  Next ›
                </button>
              </nav>
            )}
          </section>
        </div>
      </div>
    );

  // ── Home: a storefront, not every product at once ──
  const wa = String(settings.whatsappNumber || '').replace(/\D/g, '');
  const perks: [string, string][] = [
    ['🚚', 'Delivery to your shop'],
    ['🏷️', 'Wholesale prices'],
    ['💵', 'Pay on delivery'],
    ['💬', 'Help on WhatsApp'],
  ];
  const rows = [...categories].sort((a, b) => b.count - a.count).slice(0, 8);
  // Buy again: products still sold, most bought first; the last order in one tap.
  const byId = new Map(visible.map((p) => [p.id, p]));
  const buyAgain = [...new Set(bought.items.map((b) => b.sku))]
    .map((sku) => byId.get(sku))
    .filter((p): p is Product => !!p)
    .slice(0, ROW_SIZE);
  const lastOrder = bought.last.filter((b) => {
    const p = byId.get(b.sku);
    return p && p.stock > 0;
  });
  const reorder = () => {
    for (const b of lastOrder) {
      const unit = b.unit === CTN ? CTN : PCS;
      setQty(b.sku, Math.max(qtyOf(b.sku, unit), Math.max(1, Math.floor(b.qty))), unit);
    }
    setAddedMsg(`${lastOrder.length} products from your last order are in your cart.`);
  };
  return (
    <div className="space-y-10">
      <section className="space-y-4">
        <BannerCarousel />
        <div className="flex flex-col gap-3 rounded-2xl bg-gradient-to-br from-brine to-ink px-4 py-4 text-white sm:flex-row sm:items-center sm:gap-6 sm:px-6">
          <div className="sm:w-1/2">
            <h1 className="text-lg font-extrabold leading-tight tracking-tight sm:text-2xl">
              Wholesale ordering, made easy
            </h1>
            <p className="text-xs text-white/80 sm:text-sm">
              Order online at wholesale prices and we deliver to your shop.
            </p>
          </div>
          <div className="text-ink sm:w-1/2">
            <SearchBox value={q} onChange={search} />
          </div>
        </div>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {perks.map(([icon, text]) => (
            <li
              key={text}
              className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2.5 text-sm font-semibold"
            >
              <span className="text-xl">{icon}</span>
              {text === 'Help on WhatsApp' && wa ? (
                <a
                  href={`https://wa.me/${wa}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-brine"
                >
                  {text}
                </a>
              ) : (
                <span>{text}</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      {buyAgain.length > 0 && (
        <section>
          <SectionHead
            title="🔁 Buy again"
            action={
              lastOrder.length > 0 ? (
                <button className="btn shrink-0 px-3 py-1.5 text-xs sm:text-sm" onClick={reorder}>
                  Add my last order to cart
                </button>
              ) : undefined
            }
          />
          {addedMsg && (
            <p
              role="status"
              className="mb-2 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800"
            >
              {addedMsg}
            </p>
          )}
          <Row items={buyAgain} from="" />
        </section>
      )}

      {categories.length > 0 && (
        <section>
          <SectionHead title="Shop by category" />
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-6">
            {categories.map((c) => (
              <button
                key={c.name}
                onClick={() => goCategory(c.name)}
                className={
                  'group relative flex min-h-[104px] flex-col justify-between gap-2 overflow-hidden rounded-xl p-3 text-left sm:aspect-[4/3] sm:min-h-0 text-white shadow-sm transition-transform hover:-translate-y-0.5 hover:shadow-lg sm:p-4 ' +
                  tileColor(c.name)
                }
              >
                <span className="text-xl opacity-90 sm:text-3xl">{emojiFor(c.name)}</span>
                <span>
                  <span className="block break-words text-[13px] font-extrabold uppercase leading-tight tracking-tight sm:text-lg">
                    {c.name}
                  </span>
                  <span className="text-[11px] text-white/75 sm:text-xs">{`${c.count} products`}</span>
                </span>
                <span className="absolute -right-6 -top-6 h-20 w-20 rounded-full bg-white/10" />
              </button>
            ))}
          </div>
        </section>
      )}

      {onSale.length > 0 && (
        <section>
          <SectionHead title="🔥 On sale" />
          <Row items={onSale} from="" />
        </section>
      )}

      {reviews.length > 0 && (
        <section>
          <SectionHead
            title="⭐ What customers say"
            action={
              <Link
                href="/reviews"
                className="shrink-0 text-sm font-semibold text-brine hover:underline"
              >
                All reviews →
              </Link>
            }
          />
          <div className="grid gap-3 sm:grid-cols-3">
            {reviews.map((r) => (
              <ReviewCard key={r.id} r={r} />
            ))}
          </div>
        </section>
      )}

      {rows.map((c) => (
        <section key={c.name}>
          <SectionHead
            title={`${emojiFor(c.name)} ${c.name}`}
            action={
              <button
                className="shrink-0 text-sm font-semibold text-brine hover:underline"
                onClick={() => goCategory(c.name)}
              >
                {`See all (${c.count}) →`}
              </button>
            }
          />
          <Row
            items={[...c.items].sort((a, b) => rank(a) - rank(b)).slice(0, ROW_SIZE)}
            from={c.name}
          />
        </section>
      ))}

      {visible.length === 0 && (
        <p className="py-16 text-center text-ink/60">
          No products match. Try another search or category.
        </p>
      )}
    </div>
  );
}
