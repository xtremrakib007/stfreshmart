'use client';
import Link from 'next/link';
import {useStore} from '@/lib/store';
import {dayNames} from '@/lib/delivery';
import {QR_NAME} from '@/lib/local';
import {Card, PageHead, useContact} from '../info';
import {useDelivery} from '../delivery-note';

export default function DeliveryFaq() {
  const {settings} = useStore();
  const c = useContact();
  const {cfg} = useDelivery();
  const money = (v: number) => `${settings.currency}${v.toFixed(2)}`;
  const cutoff = `${String(cfg.cutoffHour).padStart(2, '0')}:00`;
  const faqs: [string, React.ReactNode][] = [
    [
      'How do I order?',
      <>
        Add products to your cart, open the cart and press Checkout. Choose delivery or pickup and
        how you pay, then place the order. You get an order number at once.
      </>,
    ],
    [
      'Do I need an account?',
      <>
        No, you can order as a guest. Businesses that{' '}
        <Link href="/signup" className="font-semibold text-brine underline">
          sign up
        </Link>{' '}
        get customer prices once we have checked their details, and can see their orders and balance
        under My account.
      </>,
    ],
    [
      'Is there a minimum order?',
      cfg.minOrder > 0 ? (
        <>{`For delivery, the minimum order is ${money(cfg.minOrder)}. Pickup has no minimum.`}</>
      ) : (
        <>There is no minimum order.</>
      ),
    ],
    [
      'When do you deliver?',
      cfg.days.length ? (
        <>{`We deliver on ${dayNames(cfg)}. Order by ${cutoff} for the next delivery day; checkout shows the earliest date you can choose.`}</>
      ) : (
        <>
          Choose your delivery date at checkout. For something you need the same day, choose Urgent.
        </>
      ),
    ],
    [
      'Can you deliver urgently?',
      <>
        Yes. Choose Urgent at checkout. Normal orders come on our delivery days; an urgent order
        goes by rented transport, so there is a charge, quoted each time on WhatsApp. Nothing is
        sent until you agree.
      </>,
    ],
    [
      'Can I collect my order?',
      <>
        Yes. Choose Pickup at checkout, with the date, time and who will collect it. Our address is
        on the Contact page.
      </>,
    ],
    [
      'How can I pay?',
      <>{`Cash on delivery (or when you collect), or by ${QR_NAME} when you place the order.`}</>,
    ],
    [
      'Something is wrong with my order?',
      <>
        Message us on WhatsApp as soon as you can, with your order number and a photo, and we will
        sort it out.
      </>,
    ],
  ];
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHead title="Delivery & FAQ" sub="How ordering, delivery and payment work." />
      <div className="grid gap-4 sm:grid-cols-3">
        <Card title="🚚 Delivery">
          <p>
            {cfg.days.length
              ? `${dayNames(cfg)}, order by ${cutoff}`
              : 'Choose your date at checkout'}
          </p>
          {cfg.minOrder > 0 && <p>{`Minimum order ${money(cfg.minOrder)}`}</p>}
        </Card>
        <Card title="📦 Pickup">
          <p>Collect from our warehouse, no minimum.</p>
        </Card>
        <Card title="💵 Payment">
          <p>{`Cash on delivery or ${QR_NAME}.`}</p>
        </Card>
      </div>
      <Card title="Questions">
        <div className="divide-y divide-line">
          {faqs.map(([q, a]) => (
            <details key={q} className="group py-3">
              <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-ink">
                {q}
                <span className="text-ink/40 transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2 text-ink/75">{a}</p>
            </details>
          ))}
        </div>
      </Card>
      {c.wa && (
        <p className="text-center text-sm text-ink/70">
          Another question?{' '}
          <a
            href={`https://wa.me/${c.wa}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-brine underline"
          >
            Ask us on WhatsApp
          </a>
        </p>
      )}
    </div>
  );
}
