'use client';
// Track an order without logging in: the order number (WEB-…) and the
// mobile number it was placed with (functions/index.js trackOrder).
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {httpsCallable} from 'firebase/functions';
import {fns} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import {QR_NAME} from '@/lib/local';
import {errorMessage, reportError} from '@/lib/errors';
import {PageHead} from '../info';
import {ProblemList, ReportProblem, type Problem} from './report-problem';

type Tracked = {
  ref: string;
  status: string;
  step: number;
  pickup: boolean;
  method: string;
  date: string;
  placedAt: string;
  total: number;
  currency: string;
  note: string;
  payment: {method: string; status: string} | null;
  /** Loyalty points used on it, and earned once delivered. */
  points?: {used: number; value: number};
  pointsEarned?: number;
  /** Paid from account credit, and what was left to pay. */
  creditApplied?: number;
  toPay?: number;
  /** Urgent delivery by rented transport: its quote (null for a normal order). */
  urgent?: {state: string; charge: number; owed: number} | null;
  items: {
    name: string;
    qty: number;
    unit: string;
    sku?: string;
    byCarton?: boolean;
    reviewed?: boolean;
  }[];
  /** Problems reported on it, and whether another can be reported now. */
  problems?: Problem[];
  canReport?: boolean;
};

const LAST = 'fh-track';

// What an urgent order's quote means for the customer, in one sentence.
function urgentText(u: {state: string; charge: number}, money: string) {
  switch (u.state) {
    case 'quoted':
      return `Urgent delivery charge: ${money}. Please answer on WhatsApp to agree or say no.`;
    case 'accepted':
      return `Urgent delivery agreed: ${money}. We are booking the transport.`;
    case 'sent':
      return `Sent by urgent transport (${money}).`;
    case 'declined':
      return 'You chose normal delivery. No urgent charge.';
    case 'withdrawn':
      return 'Urgent delivery is not possible this time. Your order comes on the normal delivery day, with no extra charge.';
    default:
      return 'Urgent delivery requested. We will send you the charge on WhatsApp.';
  }
}

// Rate a product once the order is delivered (functions reviewProduct).
function RateItem({
  item,
  orderRef,
  phone,
  defaultName,
  onDone,
}: {
  item: {name: string; sku?: string};
  orderRef: string;
  phone: string;
  defaultName: string;
  onDone: () => void;
}) {
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function send() {
    setErr('');
    setBusy(true);
    try {
      await httpsCallable(
        fns,
        'reviewProduct',
      )({ref: orderRef, phone, sku: item.sku, rating, text, name});
      onDone();
    } catch (e) {
      reportError('review', e);
      setErr(errorMessage(e, 'Could not send the review. Try again.'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-2 space-y-2 rounded-lg bg-frost p-3">
      <div className="flex gap-1" role="radiogroup" aria-label="Stars">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n} / 5`}
            className={'text-2xl leading-none ' + (n <= rating ? 'text-amber-500' : 'text-ink/20')}
            onClick={() => setRating(n)}
          >
            ★
          </button>
        ))}
      </div>
      <textarea
        className="inp min-h-[70px]"
        maxLength={600}
        placeholder="How was it? (optional)"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <input
        className="inp"
        maxLength={60}
        placeholder="Your name, as it should show"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {err && <p className="text-sm text-red-700">{err}</p>}
      <button
        className="btn"
        type="button"
        disabled={busy || !rating || !name.trim()}
        onClick={send}
      >
        {busy ? 'Sending…' : 'Send review'}
      </button>
    </div>
  );
}

export default function Track() {
  const {user, portalUrl} = useStore();
  const [ref, setRef] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [o, setO] = useState<Tracked | null>(null);
  const [rating, setRatingFor] = useState<string>('');
  const [thanks, setThanks] = useState<string[]>([]);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);

  async function look(r = ref, p = phone) {
    setErr('');
    setBusy(true);
    try {
      const res = await httpsCallable<unknown, Tracked>(fns, 'trackOrder')({ref: r, phone: p});
      setO(res.data);
      try {
        localStorage.setItem(LAST, JSON.stringify({ref: r, phone: p}));
      } catch {}
    } catch (e) {
      reportError('track', e);
      setO(null);
      setErr(errorMessage(e, 'Could not find the order. Check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  }

  // From a WhatsApp link (?ref=WEB-…), or the last order tracked on this device.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    let saved: {ref?: string; phone?: string} = {};
    try {
      saved = JSON.parse(localStorage.getItem(LAST) || '{}');
    } catch {}
    const r = q.get('ref') || saved.ref || '';
    const p = saved.ref === r || !q.get('ref') ? saved.phone || '' : '';
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the link once
    setRef(r);
    setPhone(p);
    if (r && p) look(r, p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const steps = o?.pickup
    ? ['Received', 'Confirmed', 'Preparing', 'Ready to collect', 'Collected']
    : ['Received', 'Confirmed', 'Preparing', 'On the way', 'Delivered'];
  // Shop statuses (Pending … Delivered) onto these five steps.
  const at = o ? ([0, 1, 2, 3, 3, 4][o.step] ?? 0) : 0;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHead title="Track your order" sub="Enter your order number and mobile number." />
      <form
        className="grid gap-3 rounded-2xl border border-line bg-white p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          look();
        }}
      >
        <label className="block text-sm">
          <span className="text-xs text-ink/60">Order number</span>
          <input
            className="inp font-mono uppercase"
            placeholder="WEB-…"
            value={ref}
            onChange={(e) => setRef(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          <span className="text-xs text-ink/60">Mobile number</span>
          <input
            className="inp"
            inputMode="tel"
            placeholder="e.g. 012-345 6789"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        <button className="btn" disabled={busy || !ref.trim() || !phone.trim()}>
          {busy ? 'Looking…' : 'Track'}
        </button>
      </form>
      {err && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {err}
        </p>
      )}

      {o && (
        <div className="space-y-4 rounded-2xl border border-line bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-mono text-lg font-bold">{o.ref}</p>
            <p className="text-sm text-ink/60">
              {o.method}
              {o.date ? ` · ${o.date}` : ''}
            </p>
          </div>

          {o.status === 'Cancelled' ? (
            <p className="rounded-lg bg-red-50 p-3 font-semibold text-red-800">
              This order was cancelled.{o.note ? ` ${o.note}` : ''}
            </p>
          ) : (
            <ol className="grid grid-cols-5 gap-1">
              {steps.map((s, i) => (
                <li key={s} className="text-center">
                  <div
                    className={
                      'mx-auto mb-1 flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ' +
                      (i <= at ? 'bg-brine text-white' : 'bg-frost text-ink/40')
                    }
                  >
                    {i < at || (i === at && at === 4) ? '✓' : i + 1}
                  </div>
                  <p
                    className={
                      'text-[11px] leading-tight ' + (i <= at ? 'font-semibold' : 'text-ink/50')
                    }
                  >
                    {s}
                  </p>
                </li>
              ))}
            </ol>
          )}
          {o.urgent && o.status !== 'Cancelled' && (
            <p
              className={
                'rounded-lg p-3 text-sm ' +
                (o.urgent.state === 'quoted'
                  ? 'bg-amber-50 font-semibold text-amber-900'
                  : 'bg-frost text-ink/80')
              }
            >
              {'⚡ ' + urgentText(o.urgent, `${o.currency}${o.urgent.charge.toFixed(2)}`)}
            </p>
          )}
          {o.note && o.status !== 'Cancelled' && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{o.note}</p>
          )}

          <ul className="divide-y divide-line text-sm">
            {o.items.map((i, k) => (
              <li key={k} className="py-2">
                <div className="flex justify-between gap-3">
                  <span translate="no">{i.name}</span>
                  <span className="shrink-0 text-ink/60">{`${i.qty} ${i.unit}`}</span>
                </div>
                {o.status === 'Delivered' &&
                  i.sku &&
                  (i.reviewed || thanks.includes(i.sku) ? (
                    <p className="mt-1 text-xs text-ink/60">
                      {thanks.includes(i.sku)
                        ? '★ Thank you! Your review shows once we have checked it.'
                        : '★ Reviewed'}
                    </p>
                  ) : rating === i.sku ? (
                    <RateItem
                      item={i}
                      orderRef={o.ref}
                      phone={phone}
                      defaultName={user?.displayName || ''}
                      onDone={() => {
                        setThanks((t) => [...t, i.sku || '']);
                        setRatingFor('');
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className="mt-1 text-xs font-semibold text-brine underline"
                      onClick={() => setRatingFor(i.sku || '')}
                    >
                      ★ Rate this product
                    </button>
                  ))}
              </li>
            ))}
          </ul>
          {o.urgent && o.urgent.owed > 0 && (
            <p className="flex justify-between border-t border-line pt-3 text-sm">
              <span>Urgent delivery charge</span>
              <span>
                {o.currency}
                {o.urgent.owed.toFixed(2)}
              </span>
            </p>
          )}
          <p className="flex justify-between border-t border-line pt-3 font-bold">
            <span>Total</span>
            <span>
              {o.currency}
              {o.total.toFixed(2)}
            </span>
          </p>
          {o.points && (
            <p className="flex justify-between text-sm text-green-700">
              <span>{`⭐ Paid with ${o.points.used} points`}</span>
              <span>{`−${o.currency}${o.points.value.toFixed(2)}`}</span>
            </p>
          )}
          {!!o.pointsEarned && (
            <p className="text-sm text-amber-800">{`⭐ You earned ${o.pointsEarned} points`}</p>
          )}
          {!!o.creditApplied && (
            <>
              <p className="flex justify-between text-sm text-green-700">
                <span>💳 Paid from your account credit</span>
                <span>{`−${o.currency}${o.creditApplied.toFixed(2)}`}</span>
              </p>
              <p className="flex justify-between text-sm font-bold">
                <span>Left to pay</span>
                <span>{`${o.currency}${(o.toPay || 0).toFixed(2)}`}</span>
              </p>
            </>
          )}
          <ProblemList problems={o.problems || []} currency={o.currency} />
          {reported && (
            <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">
              Thank you. We got your report and will check it. You can see its progress here.
            </p>
          )}
          {o.status === 'Delivered' &&
            o.canReport &&
            (reporting ? (
              <ReportProblem
                orderRef={o.ref}
                phone={phone}
                items={o.items}
                onCancel={() => setReporting(false)}
                onDone={() => {
                  setReporting(false);
                  setReported(true);
                  look(o.ref, phone);
                }}
              />
            ) : (
              <button
                type="button"
                className="btn-alt w-full sm:w-auto"
                onClick={() => {
                  setReported(false);
                  setReporting(true);
                }}
              >
                Report a problem with this order
              </button>
            ))}
          {o.payment && (
            <p className="text-sm text-ink/60">
              {o.payment.method === 'credit'
                ? 'Paid from your account credit'
                : o.payment.method === 'qr'
                  ? `Paid by ${QR_NAME}${o.payment.status === 'to check' ? ' (we are checking it)' : ''}`
                  : o.payment.method === 'online'
                    ? o.payment.status === 'paid'
                      ? 'Paid online'
                      : 'Waiting for online payment'
                    : 'Cash on delivery'}
            </p>
          )}
        </div>
      )}

      <p className="text-center text-sm text-ink/60">
        {user && portalUrl ? (
          <>
            All your orders, invoices and balance are in{' '}
            <Link href="/account" className="font-semibold text-brine underline">
              My account
            </Link>
            .
          </>
        ) : (
          <>
            Business customers:{' '}
            <Link href="/login" className="font-semibold text-brine underline">
              log in
            </Link>{' '}
            to see all your orders, invoices and balance.
          </>
        )}
      </p>
    </div>
  );
}
