'use client';
// Shop offers on the website (functions/offers.js): the offers on a product,
// "add N more to save" in the cart, with the mix-and-match products to add,
// and the list of offers on the Promotions page.
import Link from 'next/link';
import {useStore, type Offer, type OfferHint} from '@/lib/store';
import {CTN, PCS, sellsCartons, sellsPieces, type Unit} from '@/lib/pricing';
import {reward} from '@/lib/offers';
import type {Product} from '@/lib/types';

/** "5 CTN: RM5.00 off · 10 CTN: 2% off". */
function stepsText(o: Offer, currency: string) {
  return [...o.steps]
    .sort((a, b) => a.minQty - b.minQty)
    .map((s) => `${s.minQty} ${o.unit}: ${reward(s, currency)}`)
    .join(' · ');
}

/** Can the product be added in the offer's unit? */
const addable = (p: Product, unit: string) =>
  p.stock > 0 && p.status !== 'hidden' && (unit === CTN ? sellsCartons(p) : sellsPieces(p));

/** One "add more" card: what it takes, and buttons to add it. */
function HintCard({h, here}: {h: OfferHint; here?: string}) {
  const {products, qtyOf, setQty} = useStore();
  const unit = (h.unit === CTN ? CTN : PCS) as Unit;
  const byId = new Map(products.map((p) => [p.id, p]));
  const mix = h.skus
    .map((id) => byId.get(id))
    .filter((p): p is Product => !!p && addable(p, h.unit));
  const add = (id: string, n: number) => setQty(id, qtyOf(id, unit) + n, unit);
  const single = h.kind !== 'mix' ? mix[0] : null;
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-semibold">
        {h.kind === 'mix'
          ? `🎁 Add ${h.need} more ${h.unit} from “${h.name}” to get ${h.label}`
          : `🎁 Add ${h.need} more ${h.unit} to get ${h.label}`}
      </p>
      {h.reached && <p className="text-xs text-amber-900/80">{`You get ${h.reached} now.`}</p>}
      {single && (
        <button
          type="button"
          className="btn mt-2 px-3 py-1 text-xs"
          onClick={() => add(single.id, h.need)}
        >
          {`+ ${h.need} ${h.unit}`}
        </button>
      )}
      {h.kind === 'mix' && mix.length > 0 && (
        <>
          <p className="mt-2 text-xs text-amber-900/80">Mix and match any of these:</p>
          <ul className="mt-1 flex flex-wrap gap-2">
            {mix
              .filter((p) => p.id !== here)
              .slice(0, 12)
              .map((p) => (
                <li
                  key={p.id}
                  className="flex items-center gap-1.5 rounded-full border border-amber-300 bg-white py-0.5 pl-2.5 pr-1 text-xs"
                >
                  <Link
                    href={`/product?id=${encodeURIComponent(p.id)}`}
                    className="hover:underline"
                    translate="no"
                  >
                    {p.name}
                  </Link>
                  {qtyOf(p.id, unit) > 0 && (
                    <span className="text-amber-800">{`(${qtyOf(p.id, unit)} ${h.unit})`}</span>
                  )}
                  <button
                    type="button"
                    className="rounded-full bg-brine px-2 py-0.5 font-bold text-white"
                    aria-label={`Add 1 ${h.unit} of ${p.name}`}
                    onClick={() => add(p.id, 1)}
                  >
                    +1
                  </button>
                </li>
              ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** The cart's "add more to save" hints. */
export function CartOfferHints() {
  const {hintsFor} = useStore();
  const hints = hintsFor();
  if (!hints.length) return null;
  return (
    <div className="mt-4 space-y-2">
      {hints.slice(0, 4).map((h) => (
        <HintCard key={h.id} h={h} />
      ))}
    </div>
  );
}

/** On the product page: its offers, the steps, and how far the cart is. */
export function ProductOffers({p}: {p: Product}) {
  const {offers, hintsFor, settings, products} = useStore();
  const mine = offers.filter((o) => o.skus.includes(p.id));
  if (!mine.length) return null;
  const hints = hintsFor(p.id);
  const byId = new Map(products.map((x) => [x.id, x]));
  return (
    <section
      className="space-y-2 rounded-lg border border-green-200 bg-green-50/60 p-3"
      aria-label="Offers"
    >
      {mine.map((o) => {
        const h = hints.find((x) => x.id === o.id);
        const others = o.skus.filter((id) => id !== p.id && byId.get(id));
        return (
          <div key={o.id} className="space-y-1.5">
            <p className="text-sm font-bold text-green-900">
              {o.kind === 'mix' ? `🎁 Mix & match: ${o.name}` : `🎁 ${o.name}`}
            </p>
            <p className="text-xs text-green-900">{stepsText(o, settings.currency)}</p>
            {o.kind === 'mix' && others.length > 0 && (
              <p className="text-xs text-green-900/80">
                {`Counts together with ${others.length} other products.`}
              </p>
            )}
            {h && <HintCard h={h} here={p.id} />}
          </div>
        );
      })}
    </section>
  );
}

/** Every live offer, for the Promotions page. */
export function OffersList() {
  const {offers, settings, products} = useStore();
  if (!offers.length) return null;
  const byId = new Map(products.map((x) => [x.id, x]));
  return (
    <section className="space-y-3" aria-label="Offers">
      <h2 className="text-lg font-bold">Buy more, save more</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {offers.map((o) => {
          const items = o.skus
            .map((id) => byId.get(id))
            .filter((x): x is Product => !!x && x.status !== 'hidden');
          if (!items.length) return null;
          return (
            <div key={o.id} className="rounded-xl border border-green-200 bg-white p-3">
              <p className="font-bold">
                {o.kind === 'mix' ? `🎁 Mix & match: ${o.name}` : `🎁 ${o.name}`}
              </p>
              <p className="text-sm text-green-800">{stepsText(o, settings.currency)}</p>
              {o.endDate && <p className="text-xs text-ink/60">{`Until ${o.endDate}`}</p>}
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {items.slice(0, 20).map((x) => (
                  <li key={x.id}>
                    <Link
                      href={`/product?id=${encodeURIComponent(x.id)}`}
                      className="inline-block rounded-full border border-line px-2.5 py-0.5 text-xs hover:bg-frost"
                      translate="no"
                    >
                      {x.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
