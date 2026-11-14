'use client';
import Link from 'next/link';
import {useStore} from '@/lib/store';
import {CTN, cartonSize} from '@/lib/pricing';
export default function CartPage() {
  const {lines, price, setQty, settings, tier} = useStore();
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
  // Stock is in pieces, shared by a product's piece and carton lines.
  const piecesBySku = new Map<string, number>();
  for (const l of lines)
    piecesBySku.set(l.product.id, (piecesBySku.get(l.product.id) || 0) + l.pieces);
  if (!lines.length)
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
      {lines.map((l) => {
        const p = l.product;
        const byCarton = l.unit === CTN;
        const unitName = byCarton ? 'CTN' : p.unit;
        // Lower than one unit at the list price: a slab, promo or customer price.
        const discounted =
          tier !== 'staff' && l.price < (byCarton ? price(p, 1, CTN) : p.retailPrice);
        const short = (piecesBySku.get(p.id) || 0) > p.stock;
        return (
          <div key={l.key} className="flex items-center gap-3 border-b border-line py-3">
            <div className="flex-1">
              <p className="font-medium">{p.name}</p>
              <p className="text-sm text-ink/60">
                {settings.currency}
                {l.price.toFixed(2)} / {unitName}
                {byCarton && ` (${cartonSize(p)} ${p.unit})`}
                {discounted && (
                  <span className="ml-2 rounded bg-blue-100 text-blue-800 px-1.5 py-0.5 text-[10px] font-bold">
                    {tier === 'wholesale' ? 'Wholesale rate' : 'Tier rate'}
                  </span>
                )}
              </p>
              {short && (
                <p className="text-xs text-amber-700">
                  Only {p.stock} {p.unit} in stock for this product.
                </p>
              )}
            </div>
            <div className="w-24 shrink-0">
              <input
                type="number"
                min={1}
                className="inp text-center font-medium"
                value={l.qty}
                onChange={(e) => setQty(p.id, +e.target.value, l.unit)}
                aria-label={`Quantity for ${p.name}, ${unitName}`}
              />
              <p className="mt-0.5 text-center text-[10px] text-ink/50">{unitName}</p>
            </div>
            <p className="w-24 text-right font-semibold">
              {settings.currency}
              {(l.price * l.qty).toFixed(2)}
            </p>
            <button onClick={() => setQty(p.id, 0, l.unit)} className="text-sm text-label">
              Remove
            </button>
          </div>
        );
      })}
      <p className="mt-4 text-right text-xl font-bold">
        Total {settings.currency}
        {total.toFixed(2)}
      </p>
      <div className="mt-4 text-right">
        <Link href="/checkout" className="btn">
          Checkout
        </Link>
      </div>
    </div>
  );
}
