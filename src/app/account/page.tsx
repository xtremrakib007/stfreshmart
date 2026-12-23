'use client';
import Link from 'next/link';
import {useStore, StoreCredit} from '@/lib/store';

// Account credit (credit notes and payments beyond the bills), spent at checkout.
function CreditCard({credit, currency}: {credit: StoreCredit | null; currency: string}) {
  if (!credit || (!(credit.usable > 0) && !credit.entries.length)) return null;
  return (
    <section className="panel space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="panel-title">💳 Account credit</h2>
        <span className="text-xl font-bold text-brine">{`${currency}${credit.usable.toFixed(2)}`}</span>
      </div>
      <p className="text-sm text-ink/70">
        {credit.usable > 0
          ? 'It comes off your next order at checkout.'
          : 'No credit to spend right now.'}
      </p>
      {credit.entries.length > 0 && (
        <ul className="divide-y divide-line text-sm">
          {credit.entries.map((e, i) => (
            <li key={i} className="flex justify-between gap-3 py-1.5">
              <span className="min-w-0">
                <span className="font-medium">{e.ref}</span>
                <span className="block truncate text-xs text-ink/60">
                  {[e.date, e.detail].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span
                className={
                  'whitespace-nowrap font-semibold ' + (e.amount >= 0 ? 'text-green-700' : '')
                }
              >
                {`${e.amount >= 0 ? '+' : '−'}${currency}${Math.abs(e.amount).toFixed(2)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DeleteLink() {
  return (
    <p className="pt-2 text-center text-xs text-ink/60">
      <Link href="/delete-account" className="underline">
        Delete my account
      </Link>
    </p>
  );
}

// A logged-in customer's own portal from the STSB system: orders, delivery
// progress, invoices, payments and balance. It is the same page as the
// link STSB sends them on WhatsApp, shown inside the shop.
export default function Account() {
  const {user, member, mustChangePassword, pendingApproval, portalUrl, credit, settings} =
    useStore();
  if (user && pendingApproval && !mustChangePassword)
    return (
      <div className="mx-auto max-w-sm space-y-3 py-10 text-center">
        <h1 className="text-2xl font-bold">My account</h1>
        <p className="text-sm text-ink/70">
          Thank you for signing up. We are checking your company details; once your account is
          approved you see customer prices here, with your orders, deliveries and balance. Until
          then you can order at visitor prices.
        </p>
        <Link href="/" className="btn">
          Browse products
        </Link>
        <DeleteLink />
      </div>
    );
  if (!user || !(member || pendingApproval))
    return (
      <div className="mx-auto max-w-sm space-y-3 py-10 text-center">
        <h1 className="text-2xl font-bold">My account</h1>
        <p className="text-sm text-ink/70">
          Log in with your shop&apos;s mobile number to see your orders, deliveries and balance.
        </p>
        <Link href="/login" className="btn">
          Log in
        </Link>
      </div>
    );
  if (mustChangePassword)
    return (
      <div className="mx-auto max-w-sm space-y-3 py-10 text-center">
        <h1 className="text-2xl font-bold">My account</h1>
        <p className="text-sm text-ink/70">Set your own password first.</p>
        <Link href="/login" className="btn">
          Set password
        </Link>
      </div>
    );
  if (!portalUrl)
    return (
      <div className="mx-auto max-w-sm space-y-3 py-10 text-center">
        <h1 className="text-2xl font-bold">My account</h1>
        <p className="text-sm text-ink/70">
          Your account page is being prepared. Please check again in about an hour, or contact the
          shop.
        </p>
        <CreditCard credit={credit} currency={settings.currency} />
        <DeleteLink />
      </div>
    );
  return (
    <div className="space-y-3 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">My account</h1>
        <a href={portalUrl} target="_blank" rel="noopener noreferrer" className="btn-alt">
          Open in a new tab
        </a>
      </div>
      <CreditCard credit={credit} currency={settings.currency} />
      <p className="text-sm text-ink/70">Your orders, deliveries, invoices and balance.</p>
      <iframe
        src={portalUrl}
        title="My orders, deliveries and balance"
        referrerPolicy="no-referrer"
        className="w-full rounded-lg border border-line bg-white"
        style={{height: 'calc(100vh - 220px)', minHeight: 520}}
      />
      <DeleteLink />
    </div>
  );
}
