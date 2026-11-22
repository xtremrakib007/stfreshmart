'use client';
// A page of products (Promotions, New arrivals, Best sellers).
import Link from 'next/link';
import type {Product} from '@/lib/types';
import {ProductCard} from './product-card';
import {PageHead} from './info';

export function ProductListPage({
  title,
  sub,
  items,
  empty,
  children,
}: {
  title: string;
  sub: string;
  items: Product[];
  empty: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="space-y-5">
      <PageHead title={title} sub={sub} />
      {children}
      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-white py-14 text-center">
          <p className="text-ink/60">{empty}</p>
          <Link href="/" className="btn-alt mt-4 inline-flex">
            Browse all products
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {items.map((p) => (
            <ProductCard key={p.id} p={p} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Products shoppers may see. */
export const shown = (list: Product[]) => list.filter((p) => p.status !== 'hidden');
