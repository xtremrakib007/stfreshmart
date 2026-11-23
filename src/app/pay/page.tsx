'use client';
// Where Billplz sends the customer back after paying. Shows the outcome
// Billplz reports; the order itself is marked paid only by the signed
// server-to-server callback (functions/index.js billplzCallback).
import {useEffect, useState} from 'react';
import Link from 'next/link';

export default function Pay() {
  const [state, setState] = useState<{ref: string; paid: boolean | null}>({ref: '', paid: null});
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const paid = q.get('billplz[paid]');
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the link once
    setState({ref: q.get('order') || '', paid: paid === null ? null : paid === 'true'});
  }, []);
  const track = state.ref ? `/track?ref=${encodeURIComponent(state.ref)}` : '/track';
  return (
    <div className="mx-auto max-w-md space-y-4 py-8 text-center">
      <div
        className={
          'mx-auto flex h-16 w-16 items-center justify-center rounded-full text-3xl text-white ' +
          (state.paid ? 'bg-brine' : 'bg-amber-500')
        }
      >
        {state.paid ? '✓' : '!'}
      </div>
      <h1 className="text-2xl font-bold">
        {state.paid ? 'Payment received' : 'Payment not completed'}
      </h1>
      {state.ref && <p className="font-mono text-lg font-bold">{state.ref}</p>}
      <p className="text-ink/70">
        {state.paid
          ? 'Thank you! Your order is paid and we will prepare it.'
          : 'Your order is saved, but the payment did not go through. Call or WhatsApp us to pay another way, or pay on delivery.'}
      </p>
      <div className="flex flex-col gap-2">
        <Link href={track} className="btn">
          Track your order
        </Link>
        <Link href="/" className="btn-alt">
          Continue shopping
        </Link>
      </div>
    </div>
  );
}
