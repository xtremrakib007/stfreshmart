'use client';
import {NotifyButton} from '../notify';
import {askAboutProduct} from '../chat';
import {productCard} from '@/lib/chat-attach';
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {useStore} from '@/lib/store';
import {ProductBadges} from '../product-card';
import {ProductReviews} from '../reviews-lib';
import {ProductOffers} from '../offer-hints';
import {CTN, PCS, cartonSize, sellsCartons, sellsPieces} from '@/lib/pricing';
export default function ProductPage() {
  const {products, price, ownPrice, breaks, stockState, qtyOf, setQty, settings, tier} = useStore();
  const [id, setId] = useState('');
  // Cartons and pieces typed in; null = the default (1 piece, or 1 carton when carton-only).
  const [entered, setEntered] = useState<{ctn: number | null; pcs: number | null}>({
    ctn: null,
    pcs: null,
  });
  const [zoom, setZoom] = useState(false);
  const [imgErr, setImgErr] = useState(false);
  const [fromCat, setFromCat] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    setId(params.get('id') || '');
    setFromCat(params.get('cat') || '');
  }, []);

  // Intercept back button when zoom lightbox is open so it only closes the photo
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      setZoom(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openZoom = () => {
    setZoom(true);
    if (typeof window !== 'undefined') {
      window.history.pushState({photoZoom: true}, '');
    }
  };

  const closeZoom = () => {
    setZoom(false);
    if (typeof window !== 'undefined' && window.history.state?.photoZoom) {
      window.history.back();
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeZoom();
    };
    if (zoom) window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [zoom]);

  const p = products.find((x) => x.id === id);
  const backHref = fromCat ? `/?cat=${encodeURIComponent(fromCat)}` : '/';
  if (!p)
    return (
      <p className="py-16 text-center">
        Product not found.{' '}
        <Link href={backHref} className="font-semibold underline">
          Back to catalog
        </Link>
      </p>
    );
  const s = stockState(p);
  const hasPromo =
    tier !== 'staff' && !!p.promoPrice && p.promoPrice > 0 && p.promoPrice < p.retailPrice;
  const cartons = sellsCartons(p);
  // Carton-only products: no single pieces on the website.
  const pieces = sellsPieces(p);
  const size = cartonSize(p);
  // Cartons and pieces of this product are bought together (e.g. 2 CTN + 5 BTL).
  const ctnQ = cartons ? (entered.ctn ?? (pieces ? 0 : 1)) : 0;
  const pcsQ = pieces ? (entered.pcs ?? 1) : 0;
  const pcsPrice = price(p, Math.max(pcsQ, 1), PCS);
  const ctnPrice = cartons ? price(p, Math.max(ctnQ, 1), CTN) : NaN;
  const subtotal = ctnQ * (ctnPrice || 0) + pcsQ * pcsPrice;
  const inCartCtn = qtyOf(p.id, CTN),
    inCartPcs = qtyOf(p.id);
  // Stock is in pieces, shared by cartons and pieces.
  const piecesLeft = p.stock - inCartPcs - inCartCtn * size;
  const wanted = ctnQ * size + pcsQ;
  const fits = wanted <= piecesLeft;
  // The business's own ERP price list sets this price.
  const own =
    ownPrice(p, Math.max(pcsQ, 1), PCS) || (cartons && ownPrice(p, Math.max(ctnQ, 1), CTN));
  const tierNote = own
    ? ' (your own prices)'
    : tier === 'wholesale'
      ? ' (your wholesale prices)'
      : tier === 'member'
        ? ' (your prices)'
        : '';

  return (
    <div className="space-y-4">
      <Link
        href={backHref}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-ink/70 hover:text-ink"
      >
        <span>←</span> {fromCat ? `Back to ${fromCat}` : 'Back to catalog'}
      </Link>
      <div className="grid gap-8 md:grid-cols-2">
        {p.imageUrl && !imgErr ? (
          <div className="relative group">
            <button
              type="button"
              onClick={openZoom}
              className="group relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl border border-line bg-white p-4 shadow-sm cursor-zoom-in"
              title="Click to view full photo"
            >
              {hasPromo && (
                <span className="absolute left-3 top-3 z-[1] rounded-md bg-label px-2 py-0.5 text-sm font-bold text-white shadow-sm">
                  SALE
                </span>
              )}
              <img
                src={p.imageUrl}
                alt={p.name}
                onError={() => setImgErr(true)}
                className="max-h-full max-w-full object-contain transition-transform duration-200 group-hover:scale-105"
              />
              <div className="absolute bottom-3 right-3 rounded-md bg-ink/70 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100 flex items-center gap-1 shadow">
                <span>🔍</span> Click to view full photo
              </div>
            </button>
          </div>
        ) : (
          <div className="flex aspect-square w-full flex-col items-center justify-center rounded-xl border border-dashed border-line bg-white text-ink/40">
            <span className="text-5xl mb-2">📦</span>
            <span className="text-sm font-medium">
              {imgErr ? 'Image could not load' : 'No image uploaded'}
            </span>
          </div>
        )}
        <div className="flex flex-col gap-3">
          <div>
            <span className="rounded bg-frost px-2 py-0.5 text-xs font-semibold uppercase text-ink/70">
              {p.category}
            </span>
            <h1 className="mt-2 text-2xl font-bold sm:text-3xl">{p.name}</h1>
            <p className="text-xs text-ink/50 mt-1">
              SKU: <span translate="no">{p.sku}</span>
            </p>
            <div className="mt-2">
              <ProductBadges p={p} pack={false} />
            </div>
            {(p.brand || p.origin || p.packSize) && (
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border border-line bg-white p-3 text-sm">
                {p.brand && (
                  <>
                    <dt className="text-ink/60">Brand</dt>
                    <dd className="font-semibold" translate="no">
                      {p.brand}
                    </dd>
                  </>
                )}
                {p.packSize && (
                  <>
                    <dt className="text-ink/60">Pack size</dt>
                    <dd className="font-semibold" translate="no">
                      {p.packSize}
                    </dd>
                  </>
                )}
                {p.origin && (
                  <>
                    <dt className="text-ink/60">Origin</dt>
                    <dd className="font-semibold" translate="no">
                      {p.origin}
                    </dd>
                  </>
                )}
              </dl>
            )}
          </div>
          {!pieces && <p className="text-sm font-semibold text-ink/70">Sold by the carton only</p>}
          <div className={'grid gap-3 ' + (cartons && pieces ? 'grid-cols-2' : 'grid-cols-1')}>
            {cartons && (
              <PriceBox
                label={`Carton (${size} ${p.unit})`}
                unitName="CTN"
                now={ctnPrice}
                list={p.ctnPrice ?? ctnPrice}
                note={`${settings.currency}${(ctnPrice / size).toFixed(2)} per ${p.unit}`}
                currency={settings.currency}
                showSaving={tier !== 'staff'}
              />
            )}
            {pieces && (
              <PriceBox
                label={`Single ${p.unit}`}
                unitName={p.unit}
                now={pcsPrice}
                list={p.retailPrice}
                red={hasPromo}
                currency={settings.currency}
                showSaving={tier !== 'staff'}
              />
            )}
          </div>

          {/* Quantity discounts for this customer type, cartons and pieces */}
          {cartons && (
            <Steps
              title={`Cartons: buy more, pay less${tierNote}`}
              steps={breaks(p, CTN)}
              unitName="CTN"
              qty={ctnQ}
              currency={settings.currency}
              onPick={(n) => setEntered({...entered, ctn: n})}
            />
          )}
          {pieces && (
            <Steps
              title={`${p.unit}: buy more, pay less${tierNote}`}
              steps={breaks(p, PCS)}
              unitName={p.unit}
              qty={pcsQ}
              currency={settings.currency}
              onPick={(n) => setEntered({...entered, pcs: n})}
            />
          )}

          <p
            className={
              'text-sm font-semibold ' +
              (s === 'In Stock'
                ? 'text-brine'
                : s === 'Low Stock'
                  ? 'text-amber-700'
                  : 'text-label')
            }
          >
            {s}
          </p>
          <ProductOffers p={p} />
          {p.description && (
            <p className="text-sm text-ink/80 whitespace-pre-line border-t border-line/60 pt-3">
              {p.description}
            </p>
          )}
          <div className="panel mt-1 space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              {cartons && (
                <label className="block w-24 shrink-0 text-sm">
                  <span className="block text-xs text-ink/60">Cartons</span>
                  <input
                    type="number"
                    min={0}
                    className="inp text-center font-medium"
                    value={ctnQ}
                    onChange={(e) =>
                      setEntered({...entered, ctn: Math.max(0, Math.floor(+e.target.value || 0))})
                    }
                    aria-label="Cartons"
                  />
                </label>
              )}
              {cartons && pieces && <span className="pb-2 text-ink/50">+</span>}
              {pieces && (
                <label className="block w-24 shrink-0 text-sm">
                  <span className="block text-xs text-ink/60">{p.unit}</span>
                  <input
                    type="number"
                    min={0}
                    className="inp text-center font-medium"
                    value={pcsQ}
                    onChange={(e) =>
                      setEntered({...entered, pcs: Math.max(0, Math.floor(+e.target.value || 0))})
                    }
                    aria-label={`Single ${p.unit}`}
                  />
                </label>
              )}
              <p className="ml-auto pb-2 text-right">
                <span className="block text-xs text-ink/55">Subtotal</span>
                <span className="text-lg font-extrabold">
                  {settings.currency}
                  {subtotal.toFixed(2)}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <button
                className="btn w-full px-6 py-3 text-base sm:w-auto"
                disabled={s === 'Out Of Stock' || !fits || wanted === 0}
                onClick={() => {
                  if (ctnQ) setQty(p.id, inCartCtn + ctnQ, CTN);
                  if (pcsQ) setQty(p.id, inCartPcs + pcsQ, PCS);
                }}
              >
                {inCartCtn + inCartPcs ? 'Add more to cart' : 'Add to cart'}
              </button>
              {s === 'Out Of Stock' && (
                <div className="w-full sm:w-auto">
                  <NotifyButton p={p} />
                </div>
              )}
              <button
                className="btn-alt px-4 py-2.5 text-sm"
                onClick={() => {
                  const c = productCard(p);
                  if (c) askAboutProduct(c);
                }}
              >
                Ask about this
              </button>
              {inCartCtn + inCartPcs > 0 && (
                <Link href="/cart" className="btn-alt px-4 py-2.5 text-sm">
                  {`In cart: ${[inCartCtn ? `${inCartCtn} CTN` : '', inCartPcs ? `${inCartPcs} ${p.unit}` : ''].filter(Boolean).join(' + ')} →`}
                </Link>
              )}
            </div>
            {!fits && s !== 'Out Of Stock' && (
              <p className="text-sm text-amber-700">
                {cartons
                  ? `Only ${Math.max(0, piecesLeft)} ${p.unit} left to add (${Math.floor(Math.max(0, piecesLeft) / size)} cartons).`
                  : `Only ${Math.max(0, piecesLeft)} ${p.unit} left to add.`}
              </p>
            )}
          </div>
          <ProductReviews productId={p.id} />
        </div>
      </div>

      {/* Lightbox / Full Photo Modal */}
      {zoom && p.imageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={closeZoom}
        >
          <div
            className="relative max-h-[90vh] max-w-[90vw] flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={closeZoom}
              className="absolute -top-11 right-0 rounded-full bg-white/20 px-3 py-1 text-white hover:bg-white/40 transition text-sm font-bold flex items-center gap-1.5"
              aria-label="Close"
            >
              ✕ Close
            </button>
            <img
              src={p.imageUrl}
              alt={p.name}
              className="max-h-[85vh] max-w-[90vw] rounded-lg object-contain bg-white shadow-2xl p-2"
            />
            <p className="mt-3 text-center text-sm font-semibold text-white">{p.name}</p>
          </div>
        </div>
      )}
    </div>
  );
}

/** The price of one carton or one piece, with the list price struck through when lower. */
function PriceBox(props: {
  label: string;
  unitName: string;
  now: number;
  list: number;
  note?: string;
  red?: boolean;
  currency: string;
  showSaving: boolean;
}) {
  const {label, unitName, now, list, note, red, currency, showSaving} = props;
  const lower = showSaving && now < list;
  return (
    <div className="rounded-xl border border-line bg-white p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink/55">{label}</p>
      {lower && (
        <p className="text-sm text-ink/50 line-through">
          {currency}
          {list.toFixed(2)}
        </p>
      )}
      <p className="flex flex-wrap items-baseline gap-x-1">
        <span className={'text-xl font-extrabold sm:text-2xl ' + (red ? 'text-label' : 'text-ink')}>
          {currency}
          {now.toFixed(2)}
        </span>
        <span className="whitespace-nowrap text-sm text-ink/60">/ {unitName}</span>
      </p>
      {note && <p className="text-xs text-ink/60">{note}</p>}
      {lower && (
        <span className="mt-1 inline-block rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-bold text-red-700">
          {`Save ${currency}${(list - now).toFixed(2)} (${Math.round(((list - now) / list) * 100)}% off)`}
        </span>
      )}
    </div>
  );
}

/** Where the price changes with quantity; tapping one picks that quantity. */
function Steps(props: {
  title: string;
  steps: {minQty: number; price: number}[];
  unitName: string;
  qty: number;
  currency: string;
  onPick: (n: number) => void;
}) {
  const {title, steps, unitName, qty, currency, onPick} = props;
  if (steps.length < 2) return null;
  return (
    <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-1.5">
      <p className="text-xs font-bold text-blue-900">📊 {title}</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-xs">
        {steps.map((st, i) => {
          const next = steps[i + 1];
          const isSelected = qty >= st.minQty && (!next || qty < next.minQty);
          return (
            <button
              type="button"
              key={st.minQty}
              onClick={() => onPick(st.minQty)}
              className={
                'rounded border p-1.5 text-left transition-colors ' +
                (isSelected
                  ? 'border-blue-500 bg-white font-semibold text-blue-900 ring-2 ring-blue-300 shadow-sm'
                  : 'border-blue-200 bg-white/70 text-ink/70')
              }
            >
              <span className="block text-[10px] text-ink/50 uppercase">
                {next
                  ? `${st.minQty} - ${next.minQty - 1} ${unitName}`
                  : `≥ ${st.minQty} ${unitName}`}
              </span>
              <span className="text-sm font-bold text-blue-800">
                {currency}
                {st.price.toFixed(2)}
              </span>
              /{unitName}
            </button>
          );
        })}
      </div>
    </div>
  );
}
