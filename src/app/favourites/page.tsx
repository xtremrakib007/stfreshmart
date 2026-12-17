'use client';
// My favourites: the products this shopper hearted (src/lib/favourites.tsx),
// newest first, ready to add to the cart.
import {useMemo} from 'react';
import {useStore} from '@/lib/store';
import {useFavourites} from '@/lib/favourites';
import {ProductListPage, shown} from '../product-list';

export default function Favourites() {
  const {products, user} = useStore();
  const {favourites} = useFavourites();
  const items = useMemo(() => {
    const byId = new Map(shown(products).map((p) => [p.id, p]));
    return favourites.map((id) => byId.get(id)).filter((p): p is NonNullable<typeof p> => !!p);
  }, [favourites, products]);
  return (
    <ProductListPage
      title="My favourites"
      sub={
        user
          ? 'Tap ♡ on any product to add it here. Kept on your account.'
          : 'Tap ♡ on any product to add it here. Saved on this device; log in to keep them everywhere.'
      }
      items={items}
      empty="No favourites yet. Tap ♡ on a product to keep it here for quick ordering."
    />
  );
}
