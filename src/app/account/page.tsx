'use client';
import Link from 'next/link';
import {useStore} from '@/lib/store';

// A logged-in customer's own portal from the STSB system: orders, delivery
// progress, invoices, payments and balance. It is the same page as the
// link STSB sends them on WhatsApp, shown inside the shop.
export default function Account() {
  const {user, member, mustChangePassword, pendingApproval, portalUrl} = useStore();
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
      <p className="text-sm text-ink/70">Your orders, deliveries, invoices and balance.</p>
      <iframe
        src={portalUrl}
        title="My orders, deliveries and balance"
        referrerPolicy="no-referrer"
        className="w-full rounded-lg border border-line bg-white"
        style={{height: 'calc(100vh - 220px)', minHeight: 520}}
      />
    </div>
  );
}
