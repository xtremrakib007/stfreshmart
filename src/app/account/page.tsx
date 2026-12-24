'use client';
import {DocumentsCard, MyPricesCard} from './documents';
import {BuyerCard, BuyersCard} from './buyers';
import Link from 'next/link';
import {useStore, StoreCredit, Points} from '@/lib/store';
import {config as loyaltyConfig, valueOf} from '@/lib/loyalty';
import {shareText} from '@/lib/referrals';
import type {Settings} from '@/lib/types';
import {useEffect, useState} from 'react';
import {collection, doc, onSnapshot, query, where} from 'firebase/firestore';
import {httpsCallable} from 'firebase/functions';
import {db, fns} from '@/lib/firebase';
import {errorMessage, reportError} from '@/lib/errors';

// Reorder reminders (functions/reorder.js): one reminder when the business is
// late for its usual order; the customer can turn them off.
function ReorderCard({uid, settings}: {uid: string; settings: Settings}) {
  const [on, setOn] = useState(true);
  const [gap, setGap] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(
    () =>
      onSnapshot(
        doc(db, 'reorderWatch', uid),
        (s) => {
          setOn(!(s.exists() && s.data().off === true));
          setGap(s.exists() && Number(s.data().gap) > 0 ? Math.round(Number(s.data().gap)) : null);
        },
        () => {},
      ),
    [uid],
  );
  if (settings.reorder?.enabled === false) return null;
  async function toggle(v: boolean) {
    setBusy(true);
    try {
      await httpsCallable(fns, 'setReorderReminders')({on: v});
    } catch (e) {
      reportError('account:reorder', e);
    }
    setBusy(false);
  }
  return (
    <section className="panel space-y-2 text-left">
      <h2 className="panel-title">🔔 Reorder reminders</h2>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={on}
          disabled={busy}
          onChange={(e) => toggle(e.target.checked)}
        />
        <span>Remind me when I am late for my usual order</span>
      </label>
      <p className="text-xs text-ink/60">
        {gap
          ? `You usually order every ${gap} days.`
          : 'We learn how often you order after your third order.'}
      </p>
    </section>
  );
}

// Refer a business (functions/referrals.js): the customer's link, a WhatsApp
// share, and the businesses that signed up with it.
function ReferCard({uid, settings}: {uid: string; settings: Settings}) {
  const cfg = loyaltyConfig(settings);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState<{id: string; company: string; status: string}[]>([]);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'referrals'), where('referrer', '==', uid)),
        (s) =>
          setList(
            s.docs.map((d) => ({
              id: d.id,
              company: String(d.data().company || ''),
              status: String(d.data().status || ''),
            })),
          ),
        () => setList([]),
      ),
    [uid],
  );
  const link = code ? `${window.location.origin}/signup?ref=${code}` : '';
  async function getLink() {
    setBusy(true);
    setMsg('');
    try {
      const r = await httpsCallable<unknown, {code: string}>(fns, 'myReferral')({});
      setCode(r.data.code);
    } catch (e) {
      setMsg(errorMessage(e, 'Could not make your link. Try again.'));
    }
    setBusy(false);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setMsg('Link copied.');
    } catch {
      setMsg(link);
    }
  }
  const status: Record<string, string> = {
    signed_up: 'Signed up',
    rewarded: 'Points given',
    cancelled: 'Cancelled',
  };
  return (
    <section className="panel space-y-2 text-left">
      <h2 className="panel-title">🤝 Refer a business</h2>
      <p className="text-sm text-ink/70">
        {cfg.enabled && cfg.referralPoints > 0
          ? `Share your link. When a business signs up with it and its first order is delivered, you both get ${cfg.referralPoints} points.`
          : 'Share your link with businesses that could order from us.'}
      </p>
      {!code ? (
        <button type="button" className="btn-alt" disabled={busy} onClick={getLink}>
          {busy ? 'Please wait…' : 'Get my link'}
        </button>
      ) : (
        <div className="space-y-2">
          <p className="break-all rounded border border-line bg-white p-2 font-mono text-sm">
            {link}
          </p>
          <p className="text-sm">{`Your code: ${code}`}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-alt" onClick={copy}>
              Copy link
            </button>
            <a
              className="btn"
              target="_blank"
              rel="noopener noreferrer"
              href={`https://wa.me/?text=${encodeURIComponent(shareText(settings.companyName, link))}`}
            >
              Share on WhatsApp
            </a>
          </div>
        </div>
      )}
      {msg && <p className="text-sm">{msg}</p>}
      {list.length > 0 && (
        <ul className="divide-y divide-line text-sm">
          {list.map((r) => (
            <li key={r.id} className="flex justify-between gap-3 py-1.5">
              <span className="min-w-0 truncate" translate="no">
                {r.company}
              </span>
              <span className="whitespace-nowrap text-ink/70">{status[r.status] || r.status}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Loyalty points: the balance, what it is worth and the latest changes.
function PointsCard({points, settings}: {points: Points | null; settings: Settings}) {
  const cfg = loyaltyConfig(settings);
  if (!points || (!cfg.enabled && !points.balance)) return null;
  const label = {
    earn: 'Earned',
    spend: 'Used',
    adjust: 'Changed by the shop',
    referral: 'Referral reward',
  };
  return (
    <section className="panel space-y-2 text-left">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="panel-title">⭐ My points</h2>
        <span className="text-xl font-bold text-amber-700">{`${points.balance} points`}</span>
      </div>
      <p className="text-sm text-ink/70">{`Worth ${settings.currency}${valueOf(cfg, points.usable).toFixed(2)}`}</p>
      <p className="text-sm text-ink/70">
        {points.usable >= Math.max(1, cfg.minRedeem)
          ? 'Use them at checkout.'
          : `You can use them from ${cfg.minRedeem} points.`}
      </p>
      {cfg.enabled && cfg.earnRate > 0 && (
        <p className="text-xs text-ink/60">
          {`You earn ${cfg.earnRate} point${cfg.earnRate === 1 ? '' : 's'} for every ${settings.currency}1 when an order is delivered.`}
        </p>
      )}
      {points.history.length > 0 && (
        <ul className="divide-y divide-line text-sm">
          {points.history.map((h, i) => (
            <li key={i} className="flex justify-between gap-3 py-1.5">
              <span className="min-w-0">
                <span className="font-medium">{label[h.type] || h.type}</span>
                <span className="block truncate text-xs text-ink/60">
                  {[h.at, h.ref, h.note].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span
                className={
                  'whitespace-nowrap font-semibold ' + (h.points >= 0 ? 'text-green-700' : '')
                }
              >
                {`${h.points >= 0 ? '+' : '−'}${Math.abs(h.points)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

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
  const {
    user,
    member,
    mustChangePassword,
    pendingApproval,
    portalUrl,
    credit,
    settings,
    points,
    buyer,
  } = useStore();
  if (user && pendingApproval && !mustChangePassword)
    return (
      <div className="mx-auto max-w-sm space-y-3 py-10 text-center">
        <h1 className="text-2xl font-bold">My account</h1>
        <p className="text-sm text-ink/70">
          Thank you for signing up. We are checking your company details; once your account is
          approved you see customer prices here, with your orders, deliveries and balance. Until
          then you can order at visitor prices.
        </p>
        <PointsCard points={points} settings={settings} />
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
  // A buyer of a business account (functions/buyers.js): no balance or portal.
  if (user && buyer)
    return (
      <div className="mx-auto max-w-2xl space-y-3 py-4">
        <h1 className="text-2xl font-bold">My account</h1>
        <BuyerCard
          uid={user.uid}
          businessName={buyer.businessName}
          limit={buyer.limit}
          currency={settings.currency}
        />
        <MyPricesCard />
        <PointsCard points={points} settings={settings} />
        {user && <ReorderCard uid={user.uid} settings={settings} />}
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
        <MyPricesCard />
        <PointsCard points={points} settings={settings} />
        {user && <ReferCard uid={user.uid} settings={settings} />}
        {user && <ReorderCard uid={user.uid} settings={settings} />}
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
      <DocumentsCard portalUrl={portalUrl} />
      <CreditCard credit={credit} currency={settings.currency} />
      <MyPricesCard />
      <PointsCard points={points} settings={settings} />
      {user && <BuyersCard uid={user.uid} currency={settings.currency} />}
      {user && <ReferCard uid={user.uid} settings={settings} />}
      {user && <ReorderCard uid={user.uid} settings={settings} />}
      <p id="my-orders" className="scroll-mt-24 text-sm text-ink/70">
        Your orders, deliveries, invoices and balance.
      </p>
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
