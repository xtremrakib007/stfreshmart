'use client';
// A file or a product card inside a chat bubble ("Chat with us" and
// Admin → Chats). A product card shows the product as this shop has it now
// (the shopper's own price, a promotion, stock), not as it was when sent.
import Link from 'next/link';
import {useStore} from '@/lib/store';
import {CTN, sellsPieces} from '@/lib/pricing';
import {cardOf, fileOf, iconFor, sizeText} from '@/lib/chat-attach';

export function ChatAttachment({
  file,
  card,
  mine,
}: {
  file?: unknown;
  card?: unknown;
  mine?: boolean;
}) {
  const {products, price, settings, tier} = useStore();
  const f = fileOf(file);
  const c = cardOf(card);
  const box =
    'mb-1 flex max-w-[16rem] items-center gap-2 rounded-lg p-2 ' +
    (mine ? 'bg-white/15' : 'bg-frost');
  const money = (v: number) => `${settings.currency}${v.toFixed(2)}`;
  return (
    <>
      {f && f.kind === 'image' && (
        <a href={f.url} target="_blank" rel="noopener noreferrer" className="mb-1 block">
          <img
            src={f.url}
            alt={f.name}
            loading="lazy"
            className="max-h-64 max-w-[16rem] rounded-lg"
          />
        </a>
      )}
      {f && f.kind === 'video' && (
        <video
          src={f.url}
          controls
          preload="metadata"
          className="mb-1 max-h-64 max-w-[16rem] rounded-lg bg-black"
        />
      )}
      {f && f.kind === 'audio' && (
        <audio src={f.url} controls preload="none" className="mb-1 w-60 max-w-full" />
      )}
      {f && f.kind === 'doc' && (
        <a href={f.url} target="_blank" rel="noopener noreferrer" download={f.name} className={box}>
          <span className="text-2xl">{iconFor(f.type)}</span>
          <span className="min-w-0">
            <b className="block truncate text-xs" translate="no">
              {f.name}
            </b>
            <span className="text-[11px] opacity-70">{sizeText(f.size)}</span>
          </span>
        </a>
      )}
      {c && c.type === 'promotions' && (
        <Link href="/promotions" className={box}>
          <span className="text-2xl">🏷️</span>
          <span>
            <b className="block text-xs">Promotions</b>
            <span className="text-[11px] opacity-70">Our current deals</span>
          </span>
        </Link>
      )}
      {c &&
        c.type === 'product' &&
        (() => {
          const p = products.find((x) => x.id === c.id);
          const img = (p && p.imageUrl) || c.imageUrl;
          const shown = p ? price(p, 1, sellsPieces(p) ? undefined : CTN) : 0;
          const sale =
            !!p &&
            tier !== 'staff' &&
            !!p.promoPrice &&
            p.promoPrice > 0 &&
            p.promoPrice < p.retailPrice;
          return (
            <Link href={`/product?id=${encodeURIComponent(c.id)}`} className={box}>
              {img ? (
                <img
                  src={img}
                  alt=""
                  loading="lazy"
                  className="h-12 w-12 flex-none rounded-md bg-white object-contain"
                />
              ) : (
                <span className="text-2xl">🛒</span>
              )}
              <span className="min-w-0">
                <b className="line-clamp-2 text-xs" translate="no">
                  {(p && p.name) || c.name}
                </b>
                {p ? (
                  <span className="text-[11px]">
                    {sale && (
                      <span className="mr-1 rounded bg-label px-1 font-bold text-white">SALE</span>
                    )}
                    <b>{money(shown)}</b>
                    {p.stock <= 0 && <span className="ml-1 opacity-70">· out of stock</span>}
                  </span>
                ) : (
                  <span className="text-[11px] opacity-70">No longer available</span>
                )}
              </span>
            </Link>
          );
        })()}
    </>
  );
}
