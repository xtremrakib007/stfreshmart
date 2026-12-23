'use client';
import Link from 'next/link';
import {useStore, type CartItem} from '@/lib/store';
import {CTN, PCS, cartonSize, sellsCartons, sellsPieces, type Unit} from '@/lib/pricing';
import {DeliveryNote} from '../delivery-note';
import {CartOfferHints} from '../offer-hints';

export default function CartPage() {
  const {items, settings, offerDiscount} = useStore();
  const goods = items.reduce((s, it) => s + it.total, 0);
  // Shop offers (mix and match, quantity steps) come off the goods.
  const total = Math.max(0, Math.round((goods - offerDiscount.amount) * 100) / 100);
  // Products below their minimum order (Admin → Products), counted in pieces.
  const short = items.filter(
    (it) => (it.product.minQty || 0) > 1 && it.pieces < (it.product.minQty || 0),
  );
  if (!items.length)
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-brine/10 text-brine">
          <svg
            viewBox="0 0 24 24"
            className="h-8 w-8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden
          >
            <path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2" />
            <circle cx="9.5" cy="20" r="1.2" />
            <circle cx="17.5" cy="20" r="1.2" />
          </svg>
        </div>
        <h1 className="text-xl font-bold">Your cart is empty</h1>
        <p className="mt-1 text-sm text-ink/60">Add products and they will appear here.</p>
        <Link href="/" className="btn mt-5">
          Browse products
        </Link>
      </div>
    );
  const count = items.length;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">
        Cart{' '}
        <span className="text-base font-medium text-ink/50">{`(${count} ${count === 1 ? 'product' : 'products'})`}</span>
      </h1>
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <div className="panel divide-y divide-line py-1 sm:py-1">
            {items.map((it) => (
              <CartRow key={it.product.id} it={it} />
            ))}
          </div>
          <CartOfferHints />
          {short.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
            >
              <p className="font-semibold">Below the minimum order:</p>
              <ul className="list-disc pl-5">
                {short.map((it) => (
                  <li key={it.product.id}>
                    <span translate="no">{it.product.name}</span>
                    {`: at least ${it.product.minQty} ${it.product.unit || 'PCS'} (you have ${it.pieces})`}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <aside className="panel space-y-3 lg:sticky lg:top-24">
          <h2 className="panel-title mb-1">Order summary</h2>
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-ink/65">Goods</dt>
              <dd>{`${settings.currency}${goods.toFixed(2)}`}</dd>
            </div>
            {offerDiscount.applied.map((o) => (
              <div key={o.id} className="flex justify-between gap-3 text-green-700">
                <dt>{`${o.name} (${o.label})`}</dt>
                <dd className="whitespace-nowrap">{`−${settings.currency}${o.amount.toFixed(2)}`}</dd>
              </div>
            ))}
            <div className="flex justify-between border-t border-line pt-2 text-base font-bold">
              <dt>Total</dt>
              <dd>{`${settings.currency}${total.toFixed(2)}`}</dd>
            </div>
          </dl>
          <p className="text-xs text-ink/55">
            Delivery fee and vouchers are worked out at checkout.
          </p>
          <DeliveryNote total={total} />
          {short.length ? (
            <span className="btn pointer-events-none w-full py-3 text-base opacity-40">
              Checkout
            </span>
          ) : (
            <Link href="/checkout" className="btn w-full py-3 text-base">
              Checkout
            </Link>
          )}
          <Link
            href="/quick-order"
            className="block text-center text-sm font-semibold text-brine hover:underline"
          >
            Save as a usual list
          </Link>
        </aside>
      </div>
    </div>
  );
}

/** One product: its cartons and pieces on one row. */
function CartRow({it}: {it: CartItem}) {
  const {price, setQty, settings, tier} = useStore();
  const p = it.product;
  const size = cartonSize(p);
  const showCtn = sellsCartons(p);
  const showPcs = sellsPieces(p);
  const short = it.pieces > p.stock;
  // Lower than the list price for that unit: a slab, promo or customer price.
  const discounted = (unit: Unit, unitPrice: number) =>
    tier !== 'staff' && unitPrice < (unit === CTN ? price(p, 1, CTN) : p.retailPrice);
  // Why the price is lower: the sale price, the wholesale list, or a bulk step.
  const onSale = !!p.promoPrice && p.promoPrice > 0 && p.promoPrice < p.retailPrice;
  const tag = (
    <span className="ml-1.5 whitespace-nowrap rounded bg-green-50 px-1.5 py-0.5 text-[10px] font-bold text-green-800">
      {tier === 'wholesale' ? 'Wholesale rate' : onSale ? 'Sale price' : 'Bulk price'}
    </span>
  );
  const qtyBox = (unit: Unit, qty: number, label: string) => (
    <label className="flex items-center gap-1.5 text-sm">
      <span className="block w-20 shrink-0">
        <input
          type="number"
          min={0}
          className="inp text-center font-medium"
          value={qty || ''}
          placeholder="0"
          onChange={(e) => setQty(p.id, Math.max(0, Math.floor(+e.target.value || 0)), unit)}
          aria-label={`${label} of ${p.name}`}
        />
      </span>
      <span className="whitespace-nowrap text-ink/70">{label}</span>
    </label>
  );
  return (
    <div className="py-3">
      <div className="flex items-start gap-3">
        <Link
          href={`/product?id=${p.id}`}
          className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-line bg-frost/50"
        >
          {p.imageUrl && (
            <img
              src={p.imageUrl}
              alt=""
              className="h-full w-full object-contain p-1"
              loading="lazy"
            />
          )}
        </Link>
        <div className="min-w-0 flex-1">
          <Link
            href={`/product?id=${p.id}`}
            className="font-semibold leading-tight hover:text-brine"
          >
            {p.name}
          </Link>
          <p className="text-xs text-ink/60">
            {it.ctnQty > 0 && (
              <>
                {`${settings.currency}${it.ctnPrice.toFixed(2)} / CTN of ${size}`}
                {discounted(CTN, it.ctnPrice) && tag}
              </>
            )}
            {it.ctnQty > 0 && it.pcsQty > 0 && ' · '}
            {it.pcsQty > 0 && (
              <>
                {settings.currency}
                {it.pcsPrice.toFixed(2)} / {p.unit}
                {discounted(PCS, it.pcsPrice) && tag}
              </>
            )}
          </p>
        </div>
        <p className="w-20 shrink-0 text-right font-bold">
          {settings.currency}
          {it.total.toFixed(2)}
        </p>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 pl-[4.25rem]">
        {showCtn && qtyBox(CTN, it.ctnQty, `CTN (${size} ${p.unit})`)}
        {showCtn && showPcs && <span className="text-ink/50">+</span>}
        {showPcs && qtyBox(PCS, it.pcsQty, p.unit)}
        <button
          onClick={() => {
            setQty(p.id, 0, CTN);
            setQty(p.id, 0, PCS);
          }}
          className="ml-auto text-sm font-medium text-label hover:underline"
        >
          Remove
        </button>
      </div>
      {short && (
        <p className="mt-1 text-xs text-amber-700">
          {`Only ${p.stock} ${p.unit} in stock (${it.pieces} ${p.unit} in your cart).`}
        </p>
      )}
    </div>
  );
}
