'use client';
import {useMemo} from 'react';
import {useStore} from '@/lib/store';
import {BannerCarousel} from '../banners';
import {ProductListPage, shown} from '../product-list';
import {PushPrompt} from '../push-prompt';

export default function Promotions() {
  const {products} = useStore();
  // On sale now: a promotion price below the normal price, in stock first, biggest saving first.
  const items = useMemo(
    () =>
      shown(products)
        .filter((p) => p.promoPrice && p.promoPrice > 0 && p.promoPrice < p.retailPrice)
        .sort(
          (a, b) =>
            Number(b.stock > 0) - Number(a.stock > 0) ||
            (b.retailPrice - (b.promoPrice || 0)) / b.retailPrice -
              (a.retailPrice - (a.promoPrice || 0)) / a.retailPrice,
        ),
    [products],
  );
  return (
    <ProductListPage
      title="Promotions"
      sub="Our current deals, while stocks last."
      items={items}
      empty="No promotions right now. Check back soon!"
    >
      <BannerCarousel />
      <PushPrompt promos label="🔔 Tell me about new deals" className="my-3" />
    </ProductListPage>
  );
}
