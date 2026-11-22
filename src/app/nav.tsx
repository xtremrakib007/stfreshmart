'use client';
import Link from 'next/link';
import {signOut} from 'firebase/auth';
import {auth} from '@/lib/firebase';
import {useEffect, useState} from 'react';
import {useStore} from '@/lib/store';
import {SiteMenu} from './site-links';
import {InstallApp} from './install-app';
import {loadLanguages, pickerLanguages, type Languages} from '@/lib/lang';
export function Nav() {
  const {
    settings,
    role,
    tier,
    count,
    user,
    member,
    mustChangePassword,
    pendingApproval,
    portalUrl,
    problems,
  } = useStore();
  // Languages load once the page is up (English needs nothing but the picker).
  const [i18n, setI18n] = useState<Languages | null>(null);
  useEffect(() => {
    loadLanguages()
      .then(setI18n)
      .catch(() => setI18n(null));
  }, []);
  // Hidden until the shop turns a language on (or someone is already reading one);
  // admins review the others from Admin → Settings.
  const turnedOn = settings.languages || [];
  const langs =
    i18n && (turnedOn.length > 0 || i18n.lang !== 'en')
      ? pickerLanguages(i18n, turnedOn, role === 'admin')
      : [];
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white/90 shadow-sm backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <SiteMenu signedIn={!!user} />
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2 text-base font-extrabold tracking-tight sm:text-xl"
          >
            <img
              src={settings.logoUrl || '/logo.png'}
              alt=""
              className="h-8 sm:h-9 object-contain"
            />
            <span className="hidden truncate sm:inline">{settings.companyName}</span>
          </Link>
        </div>
        <nav className="flex shrink-0 items-center gap-3 whitespace-nowrap text-sm">
          {role !== 'customer' && (
            <span className="rounded bg-brine px-2 py-0.5 text-xs font-semibold text-white">
              Staff prices
            </span>
          )}
          {(role === 'admin' || role === 'staff') && (
            <Link href="/admin" className="font-semibold text-ink/80 hover:text-ink">
              {role === 'admin' ? 'Admin' : 'Orders'}
            </Link>
          )}
          {member && (
            <span className="rounded bg-brine px-2 py-0.5 text-xs font-semibold text-white">
              {tier === 'wholesale' ? 'Wholesale prices' : 'Customer prices'}
            </span>
          )}
          {pendingApproval && (
            <span
              className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900"
              title="You see visitor prices until we have checked your company details"
            >
              Awaiting approval
            </span>
          )}
          {(member || pendingApproval) && mustChangePassword && (
            <Link href="/login" className="font-semibold text-label">
              Set password
            </Link>
          )}
          {member && portalUrl && (
            <Link href="/account" className="font-semibold text-ink/80 hover:text-ink">
              My account
            </Link>
          )}
          {pendingApproval && !mustChangePassword && (
            <Link href="/account" className="font-semibold text-ink/80 hover:text-ink">
              My account
            </Link>
          )}
          {user ? (
            <button onClick={() => signOut(auth)}>Log out</button>
          ) : (
            <>
              <Link href="/login" className="whitespace-nowrap">
                Log in
              </Link>
              <Link href="/signup" className="hidden font-semibold text-brine sm:inline">
                Sign up
              </Link>
            </>
          )}
          {i18n && langs.length > 1 && (
            <select
              aria-label="Language"
              translate="no"
              className="rounded border border-line bg-white px-1 py-1 text-xs"
              value={i18n.lang}
              onChange={(e) => i18n.set(e.target.value)}
            >
              {langs.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.checked ? l.native : `${l.native} (not checked yet)`}
                </option>
              ))}
            </select>
          )}
          <InstallApp compact />
          <Link href="/cart" className="btn">
            {`Cart (${count})`}
          </Link>
        </nav>
      </div>
      {problems.length > 0 && (
        <div role="alert" className="border-t border-amber-300 bg-amber-50 text-amber-900">
          <ul className="mx-auto max-w-7xl space-y-0.5 px-4 py-2 text-sm">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
    </header>
  );
}
