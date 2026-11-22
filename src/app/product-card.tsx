'use client';
// One product in the catalogue: photo, name, this shopper's price, stock and
// add-to-cart (a − / + stepper once it is in the cart).
import Link from 'next/link';
import {useStore} from '@/lib/store';
import {CTN, cartonSize, sellsCartons, sellsPieces} from '@/lib/pricing';
import type {Product} from '@/lib/types';

function Stepper({
  qty,
  onChange,
  canAdd,
  label,
}: {
  qty: number;
  onChange: (q: number) => void;
  canAdd: boolean;
  label: string;
}) {
  return (
    <div className="flex h-8 items-center overflow-hidden rounded-lg border border-brine sm:h-9">
      <button
        className="h-full w-8 shrink-0 text-lg font-bold text-brine hover:bg-brine/10"
        onClick={() => onChange(qty - 1)}
        aria-label="Remove one"
      >
        −
      </button>
      <span className="flex-1 truncate text-center text-xs font-semibold sm:text-sm">
        {qty} <span className="font-normal text-ink/60">{label}</span>
      </span>
      <button
        className="h-full w-8 shrink-0 text-lg font-bold text-brine hover:bg-brine/10 disabled:opacity-30"
        onClick={() => onChange(qty + 1)}
        disabled={!canAdd}
        aria-label="Add one"
      >
        +
      </button>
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
  const {price, breaks, stockState, setQty, qtyOf, settings, tier} = useStore();
  const s = stockState(p);
  // Carton-only products show and sell the carton; others the piece.
  const pieces = sellsPieces(p);
  const cartons = sellsCartons(p);
  const mainUnit = pieces ? undefined : CTN;
  const shown = price(p, 1, mainUnit);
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
    <article className="group flex h-full flex-col overflow-hidden rounded-xl border border-line bg-white transition-shadow hover:shadow-lg">
      <Link href={href} className="relative block aspect-square overflow-hidden bg-white">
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
        <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
          {hasPromo && (
            <span className="rounded-full bg-label px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
              SALE
            </span>
          )}
          {offPct >= 1 && (
            <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
              −{offPct}%
            </span>
          )}
        </div>
        {out && (
          <span className="absolute inset-x-0 bottom-0 bg-ink/75 py-1 text-center text-[11px] font-semibold text-white">
            Out Of Stock
          </span>
        )}
      </Link>
      <div className="flex flex-1 flex-col gap-1.5 border-t border-line p-2.5 sm:p-3">
        <Link href={href} title={p.name} className="hover:text-brine">
          <h3 className="line-clamp-2 min-h-[2.4em] text-[13px] font-semibold leading-tight sm:text-sm">
            {p.name}
          </h3>
        </Link>
        <ProductBadges p={p} small />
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
          {pieces &&
            (inCart > 0 ? (
              <Stepper
                qty={inCart}
                label={p.unit}
                canAdd={!out}
                onChange={(q) => setQty(p.id, q)}
              />
            ) : (
              <button
                className="btn h-8 w-full rounded-lg text-xs sm:h-9 sm:text-sm"
                disabled={out}
                onClick={() => setQty(p.id, 1)}
              >
                Add to cart
              </button>
            ))}
          {cartons &&
            (inCartCtn > 0 ? (
              <Stepper
                qty={inCartCtn}
                label="CTN"
                canAdd={p.stock >= (inCartCtn + 1) * size}
                onChange={(q) => setQty(p.id, q, CTN)}
              />
            ) : (
              <button
                className={
                  (pieces ? 'btn-alt' : 'btn') + ' h-8 w-full rounded-lg text-xs sm:h-9 sm:text-sm'
                }
                disabled={p.stock < size}
                onClick={() => setQty(p.id, 1, CTN)}
              >
                {pieces ? '+ Carton' : 'Add carton to cart'}
              </button>
            ))}
        </div>
      </div>
    </article>
  );
}
