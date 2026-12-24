'use client';
// One product in the catalogue: photo, name, this shopper's price, stock and
// add-to-cart (a − / + stepper once it is in the cart).
import {useState} from 'react';
import Link from 'next/link';
import {useStore} from '@/lib/store';
import {NotifyButton} from './notify';
import {FavouriteButton} from '@/lib/favourites';
import {CTN, cartonSize, sellsCartons, sellsPieces} from '@/lib/pricing';
import type {Product} from '@/lib/types';

/**
 * One unit (pieces or cartons): type a quantity and Add, then − / + or type
 * to change it. "max" is how many the stock allows (0 = none).
 */
function UnitQty({
  qty,
  max,
  label,
  addLabel,
  primary,
  start = 1,
  onChange,
}: {
  qty: number;
  max: number;
  label: string;
  addLabel: string;
  primary: boolean;
  /** What Add puts in when the box is empty (the product's minimum). */
  start?: number;
  onChange: (q: number) => void;
}) {
  const [draft, setDraft] = useState('');
  const [typing, setTyping] = useState(false);
  const clamp = (n: number) => Math.max(0, Math.min(max, Math.floor(n) || 0));
  const shown = typing ? draft : qty > 0 ? String(qty) : draft;
  const commit = () => {
    setTyping(false);
    if (qty > 0) {
      const n = clamp(+draft);
      if (draft !== '' && n !== qty) onChange(n);
      setDraft('');
    }
  };
  const box = 'h-8 sm:h-9';
  return (
    <div className="flex items-center gap-1.5">
      <div
        className={box + ' flex flex-1 items-center overflow-hidden rounded-lg border border-brine'}
      >
        {qty > 0 && (
          <button
            className="h-full w-7 shrink-0 text-lg font-bold text-brine hover:bg-brine/10"
            onClick={() => onChange(qty - 1)}
            aria-label={`Remove one ${label}`}
          >
            −
          </button>
        )}
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={max || undefined}
          placeholder={String(start)}
          disabled={max <= 0}
          aria-label={`Quantity (${label})`}
          className="h-full w-full min-w-0 flex-1 bg-transparent text-center text-sm font-semibold outline-none [appearance:textfield] disabled:opacity-40 [&::-webkit-inner-spin-button]:appearance-none"
          value={shown}
          onFocus={() => {
            setTyping(true);
            setDraft(qty > 0 ? String(qty) : draft);
          }}
          onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (qty > 0) (e.target as HTMLInputElement).blur();
              else {
                onChange(clamp(+draft || start));
                setDraft('');
                (e.target as HTMLInputElement).blur();
              }
            }
          }}
        />
        {qty > 0 && (
          <button
            className="h-full w-7 shrink-0 text-lg font-bold text-brine hover:bg-brine/10 disabled:opacity-30"
            onClick={() => onChange(qty + 1)}
            disabled={qty >= max}
            aria-label={`Add one ${label}`}
          >
            +
          </button>
        )}
      </div>
      {qty > 0 ? (
        <span className="w-12 shrink-0 truncate text-center text-[11px] font-semibold text-ink/60">
          {label}
        </span>
      ) : (
        <button
          className={
            (primary ? 'btn' : 'btn-alt') +
            ' ' +
            box +
            ' w-auto shrink-0 whitespace-nowrap rounded-lg px-2 text-xs sm:text-sm'
          }
          disabled={max <= 0}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onChange(clamp(+draft || start));
            setDraft('');
            setTyping(false);
          }}
        >
          {addLabel}
        </button>
      )}
    </div>
  );
}

/** Halal, storage and pack size: what business buyers check first. */
export function ProductBadges({
  p,
  small,
  pack = true,
}: {
  p: Product;
  small?: boolean;
  pack?: boolean;
}) {
  const storage =
    p.storage === 'frozen'
      ? '❄️ Frozen'
      : p.storage === 'chilled'
        ? '🧊 Chilled'
        : p.storage === 'ambient'
          ? '📦 Room temperature'
          : '';
  if (!p.halal && !storage && !(pack && p.packSize)) return null;
  const pill =
    'inline-flex items-center rounded-full border px-1.5 py-0.5 font-semibold ' +
    (small ? 'text-[10px]' : 'text-xs');
  return (
    <div className="flex flex-wrap items-center gap-1">
      {p.halal && <span className={pill + ' border-green-600 text-green-700'}>✓ Halal</span>}
      {storage && <span className={pill + ' border-sky-300 text-sky-800'}>{storage}</span>}
      {pack && p.packSize && (
        <span className={(small ? 'text-[11px]' : 'text-sm') + ' text-ink/60'} translate="no">
          {p.packSize}
        </span>
      )}
    </div>
  );
}

export function ProductCard({p, from = ''}: {p: Product; from?: string}) {
  const {price, ownPrice, breaks, stockState, setQty, qtyOf, settings, tier, offers} = useStore();
  // In a shop offer (ERP → Shop offers): quantity steps or mix and match.
  const offer = offers.find((o) => o.skus.includes(p.id));
  const s = stockState(p);
  // Carton-only products show and sell the carton; others the piece.
  const pieces = sellsPieces(p);
  const cartons = sellsCartons(p);
  const mainUnit = pieces ? undefined : CTN;
  const shown = price(p, 1, mainUnit);
  // The business's own ERP price list sets this price.
  const own = ownPrice(p, 1, mainUnit);
  const hasPromo =
    tier !== 'staff' && !!p.promoPrice && p.promoPrice > 0 && p.promoPrice < p.retailPrice;
  const listPrice = pieces ? p.retailPrice : (p.ctnPrice ?? shown);
  const lower = tier !== 'staff' && shown < listPrice;
  const offPct = lower && listPrice > 0 ? Math.round(((listPrice - shown) / listPrice) * 100) : 0;
  const pcsBreaks = breaks(p, mainUnit);
  const inCart = qtyOf(p.id),
    inCartCtn = qtyOf(p.id, CTN);
  const size = cartonSize(p);
  const out = s === 'Out Of Stock';
  const href = `/product?id=${p.id}${from ? `&cat=${encodeURIComponent(from)}` : ''}`;
  const money = (v: number) => `${settings.currency}${v.toFixed(2)}`;

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-xl border border-line bg-white transition hover:border-brine/30 hover:shadow-lg">
      <FavouriteButton sku={p.id} name={p.name} className="absolute right-2 top-2 z-10" />
      <Link href={href} className="relative block aspect-square overflow-hidden bg-frost/40">
        {p.imageUrl ? (
          <img
            src={p.imageUrl}
            alt={p.name}
            loading="lazy"
            className={
              'h-full w-full object-contain p-3 transition-transform duration-300 group-hover:scale-105 ' +
              (out ? 'opacity-50 grayscale' : '')
            }
            onError={(e) => {
              (e.target as HTMLElement).style.visibility = 'hidden';
            }}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-frost text-4xl text-ink/20">
            📦
          </div>
        )}
        {(offPct >= 1 || hasPromo) && (
          <span className="absolute left-2 top-2 rounded-md bg-label px-1.5 py-0.5 text-[11px] font-bold text-white shadow-sm">
            {offPct >= 1 ? `−${offPct}%` : 'SALE'}
          </span>
        )}
        {out && (
          <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold text-ink shadow">
            Out Of Stock
          </span>
        )}
      </Link>
      <div className="flex flex-1 flex-col gap-1.5 p-2.5 sm:p-3">
        <Link href={href} title={p.name} className="hover:text-brine">
          <h3 className="line-clamp-2 min-h-[2.4em] text-[13px] font-semibold leading-tight sm:text-sm">
            {p.name}
          </h3>
        </Link>
        <ProductBadges p={p} small />
        {offer && (
          <p className="text-[11px] font-semibold text-green-700">
            {offer.kind === 'mix' ? '🎁 Mix & match offer' : '🎁 Buy more, save more'}
          </p>
        )}
        {(p.minQty || 0) > 1 && (
          <p className="text-[11px] font-semibold text-amber-700">{`Min. ${p.minQty} ${p.unit || 'PCS'}`}</p>
        )}
        <div>
          <p className="flex flex-wrap items-baseline gap-x-1.5">
            <span
              className={
                'text-base font-extrabold sm:text-lg ' + (hasPromo ? 'text-label' : 'text-ink')
              }
            >
              {money(shown)}
            </span>
            <span className="text-[11px] text-ink/55">/{pieces ? p.unit : `CTN of ${size}`}</span>
          </p>
          {own && <p className="text-[11px] font-semibold text-brine">✓ Your price</p>}
          {lower && <p className="text-[11px] text-ink/45 line-through">{money(listPrice)}</p>}
          {pcsBreaks.length > 1 && (
            <p className="text-[11px] font-semibold text-brine">
              {`Bulk from ${money(pcsBreaks[pcsBreaks.length - 1].price)}`}
            </p>
          )}
          {cartons && pieces && (
            <p className="text-[11px] text-ink/60">
              {`Carton of ${size}: ${money(price(p, 1, CTN))}`}
            </p>
          )}
          {s === 'Low Stock' && (
            <p className="text-[11px] font-semibold text-amber-700">Low Stock</p>
          )}
        </div>
        <div className="mt-auto space-y-1.5 pt-1">
          {out && <NotifyButton p={p} small />}
          {!out && pieces && (
            <UnitQty
              qty={inCart}
              max={out ? 0 : Math.max(0, p.stock)}
              label={p.unit || 'PCS'}
              addLabel={cartons ? `Add ${p.unit || 'PCS'}` : 'Add'}
              primary
              start={(p.minQty || 0) > 1 && !inCartCtn ? p.minQty : 1}
              onChange={(q) => setQty(p.id, q)}
            />
          )}
          {!out && cartons && (
            <UnitQty
              qty={inCartCtn}
              max={size > 0 ? Math.floor(Math.max(0, p.stock) / size) : 0}
              label="CTN"
              addLabel={pieces ? 'Add CTN' : 'Add'}
              primary={!pieces}
              onChange={(q) => setQty(p.id, q, CTN)}
            />
          )}
        </div>
      </div>
    </article>
  );
}
