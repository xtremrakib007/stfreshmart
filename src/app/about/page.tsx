'use client';
import {useMemo} from 'react';
import Link from 'next/link';
import {useStore} from '@/lib/store';
import {QR_NAME} from '@/lib/local';
import {Card, PageHead, SignUpCta, useContact} from '../info';

export default function About() {
  const {settings, products} = useStore();
  const c = useContact();
  // What we sell: the shop's own categories.
  const cats = useMemo(
    () =>
      [...new Set(products.filter((p) => p.status !== 'hidden').map((p) => p.category.trim()))]
        .filter(Boolean)
        .sort(),
    [products],
  );
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHead
        title="About us"
        sub="Your wholesale supplier for food and drinks, delivered to your shop."
      />
      <Card title={c.name}>
        {settings.aboutText ? (
          <p className="whitespace-pre-line" translate="no">
            {settings.aboutText}
          </p>
        ) : (
          <p>
            We supply restaurants, cafés, hotels, caterers, shops and other businesses with food and
            drinks at wholesale prices. Order online at any time, and we deliver to your door or you
            can collect from our warehouse.
          </p>
        )}
      </Card>
      {cats.length > 0 && (
        <Card title="What we sell">
          <div className="flex flex-wrap gap-2">
            {cats.map((cat) => (
              <Link
                key={cat}
                href={`/?cat=${encodeURIComponent(cat)}`}
                className="rounded-full border border-line px-3 py-1 font-semibold hover:border-brine hover:text-brine"
              >
                {cat}
              </Link>
            ))}
          </div>
        </Card>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card title="Why order with us">
          <ul className="list-disc space-y-1 pl-5">
            <li>Wholesale prices, and customer prices for registered businesses</li>
            <li>Delivery to your shop, or pickup from our warehouse</li>
            <li>{`Pay cash on delivery or by ${QR_NAME}`}</li>
            <li>Order online at any time, in your own language</li>
            <li>Help on WhatsApp</li>
          </ul>
        </Card>
        <Card title="Visit us">
          <p className="whitespace-pre-line" translate="no">
            📍 {c.address}
          </p>
          {/^https:\/\//.test(c.mapUrl) && (
            <a
              href={c.mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-alt inline-flex"
            >
              🗺️ Get directions
            </a>
          )}
          <p>
            <Link href="/contact" className="font-semibold text-brine hover:underline">
              Contact us →
            </Link>
          </p>
        </Card>
      </div>
      <SignUpCta />
    </div>
  );
}
