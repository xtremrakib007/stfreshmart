'use client';
// "Turn on notifications": one tap asks the browser, then this device gets
// chat replies, order updates and (if the shopper wants) deals.
// src/lib/push.ts does the work.
import {useEffect, useState} from 'react';
import {
  disablePush,
  enablePush,
  linkPush,
  pushState,
  wantsPromos,
  type PushLink,
  type PushState,
} from '@/lib/push';

const IOS_HELP =
  'On iPhone or iPad, add the shop to your Home Screen first (Share → Add to Home Screen), then open it from there to turn on notifications.';

export function PushPrompt({
  link = {},
  label = '🔔 Turn on notifications',
  promos = false,
  className = '',
}: {
  link?: PushLink;
  label?: string;
  /** The deals version: turns promotions on and off. */
  promos?: boolean;
  className?: string;
}) {
  const [state, setState] = useState<PushState | ''>('');
  const [deals, setDeals] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let live = true;
    pushState().then((s) => {
      if (!live) return;
      setState(s);
      setDeals(wantsPromos());
    });
    return () => {
      live = false;
    };
  }, []);

  async function run(f: () => Promise<void>) {
    setBusy(true);
    setErr('');
    try {
      await f();
    } catch {
      setErr('Could not turn on notifications. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!state || state === 'unsupported') return null;
  const box = 'rounded-lg border border-line bg-frost/60 p-3 text-sm ' + className;
  if (state === 'needs-install')
    return promos || link.orderId ? <p className={box + ' text-ink/70'}>{IOS_HELP}</p> : null;
  if (state === 'blocked')
    return (
      <p className={box + ' text-ink/70'}>
        Notifications are blocked for this site. Allow them in your browser&apos;s site settings to
        get updates.
      </p>
    );

  if (state === 'ask')
    return (
      <div className={box}>
        <button
          className="btn w-full"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const s = await enablePush({...link, ...(promos ? {promos: true} : {})});
              setState(s);
              setDeals(wantsPromos());
            })
          }
        >
          {busy ? 'Turning on…' : label}
        </button>
        {err && <p className="mt-2 text-red-700">{err}</p>}
      </div>
    );

  // On.
  // In the chat, nothing once it is on; after an order, a confirmation.
  if (!promos)
    return link.orderId ? (
      <p className={box + ' text-ink/70'}>🔔 We will notify you as your order moves on.</p>
    ) : null;
  return (
    <div className={box + ' flex flex-wrap items-center justify-between gap-2'}>
      <span>{deals ? '🔔 You get notifications about deals.' : '🔔 Notifications are on.'}</span>
      <span className="flex gap-2">
        <button
          className="btn-alt px-3 py-1 text-xs"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await linkPush({promos: !deals});
              setDeals(wantsPromos());
            })
          }
        >
          {deals ? 'Stop deals' : 'Send me deals'}
        </button>
        <button
          className="btn-alt px-3 py-1 text-xs"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await disablePush();
              setState('ask');
              setDeals(false);
            })
          }
        >
          Turn off all
        </button>
      </span>
      {err && <p className="w-full text-red-700">{err}</p>}
    </div>
  );
}
