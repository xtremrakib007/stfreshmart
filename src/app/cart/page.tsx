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
      <p className="py-16 text-center">
        Your cart is empty.{' '}
        <Link href="/" className="font-semibold underline">
          Browse products
        </Link>
      </p>
    );
  return (
    <div className="max-w-2xl">
      <h1 className="mb-4 text-2xl font-bold">Cart</h1>
      {items.map((it) => (
        <CartRow key={it.product.id} it={it} />
      ))}
      {offerDiscount.applied.length > 0 && (
        <div className="mt-4 space-y-1 text-right text-sm">
          <p className="text-ink/70">
            Goods {settings.currency}
            {goods.toFixed(2)}
          </p>
          {offerDiscount.applied.map((o) => (
            <p key={o.id} className="text-green-700">
              {`🎁 ${o.name} (${o.label}): −${settings.currency}${o.amount.toFixed(2)}`}
            </p>
          ))}
        </div>
      )}
      <p className="mt-2 text-right text-xl font-bold">
        Total {settings.currency}
        {total.toFixed(2)}
      </p>
      <CartOfferHints />
      <div className="mt-4">
        <DeliveryNote total={total} />
      </div>
      {short.length > 0 && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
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
      <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
        <Link href="/quick-order" className="text-sm font-semibold text-brine underline">
          ⚡ Save as a usual list
        </Link>
        {short.length ? (
          <span className="btn pointer-events-none opacity-40">Checkout</span>
        ) : (
          <Link href="/checkout" className="btn">
            Checkout
          </Link>
        )}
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
  const tag = (
    <span className="ml-1.5 whitespace-nowrap rounded bg-blue-100 text-blue-800 px-1.5 py-0.5 text-[10px] font-bold">
      {tier === 'wholesale' ? 'Wholesale rate' : 'Tier rate'}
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
    <div className="border-b border-line py-3">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <p className="font-medium">{p.name}</p>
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
        <p className="w-24 text-right font-semibold">
          {settings.currency}
          {it.total.toFixed(2)}
        </p>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {showCtn && qtyBox(CTN, it.ctnQty, `CTN (${size} ${p.unit})`)}
        {showCtn && showPcs && <span className="text-ink/50">+</span>}
        {showPcs && qtyBox(PCS, it.pcsQty, p.unit)}
        <button
          onClick={() => {
            setQty(p.id, 0, CTN);
            setQty(p.id, 0, PCS);
          }}
          className="ml-auto text-sm text-label"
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
