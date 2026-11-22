'use client';
import {useMemo, useState} from 'react';
import {useStore} from '@/lib/store';
import {ProductListPage, shown} from '../product-list';

/** Products added in the last this-many days count as new. */
const NEW_DAYS = 45;

export default function NewArrivals() {
  const {products} = useStore();
  // The time the page opened (read once).
  const [openedAt] = useState(() => Date.now());
  const items = useMemo(() => {
    const since = openedAt - NEW_DAYS * 864e5;
    const at = (p: (typeof products)[number]) => p.arrivedAt?.toDate?.().getTime() || 0;
    return shown(products)
      .filter((p) => p.newArrival || at(p) >= since)
      .sort((a, b) => at(b) - at(a) || a.name.localeCompare(b.name));
  }, [products, openedAt]);
  return (
    <ProductListPage
      title="New arrivals"
      sub="The latest products in our range."
      items={items}
      empty="No new products just now. Check back soon!"
    />
  );
}
