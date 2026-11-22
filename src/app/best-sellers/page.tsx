'use client';
import {useEffect, useMemo, useState} from 'react';
import {collection, limit, onSnapshot, orderBy, query} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import {reportError} from '@/lib/errors';
import {ProductListPage, shown} from '../product-list';

export default function BestSellers() {
  const {products} = useStore();
  // Pieces sold per product, counted at checkout (productStats).
  const [ranks, setRanks] = useState<string[]>([]);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'productStats'), orderBy('sold', 'desc'), limit(60)),
        (s) => setRanks(s.docs.map((d) => d.id)),
        (e) => reportError('best-sellers', e),
      ),
    [],
  );
  const items = useMemo(() => {
    const byId = new Map(shown(products).map((p) => [p.id, p]));
    return ranks
      .map((id) => byId.get(id))
      .filter((p): p is NonNullable<typeof p> => !!p)
      .slice(0, 40);
  }, [ranks, products]);
  return (
    <ProductListPage
      title="Best sellers"
      sub="What our customers order most."
      items={items}
      empty="Our best sellers will appear here as orders come in."
    />
  );
}
