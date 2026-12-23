'use client';
import Link from 'next/link';
import {signOut} from 'firebase/auth';
import {auth} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import {SiteMenu} from './site-links';
import {InstallApp} from './install-app';
import {HeaderSearch} from './header-search';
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
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white/90 shadow-sm backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:py-3">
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
            <span className="hidden truncate lg:inline">{settings.companyName}</span>
          </Link>
        </div>
        <HeaderSearch className="hidden max-w-xl flex-1 md:block" />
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
          <InstallApp compact />
          <Link
            href="/cart"
            className="btn relative inline-flex items-center gap-1.5"
            aria-label={`Cart, ${count} items`}
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              aria-hidden
            >
              <path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2" />
              <circle cx="9.5" cy="20" r="1.2" />
              <circle cx="17.5" cy="20" r="1.2" />
            </svg>
            <span>Cart</span>
            {count > 0 && (
              <span className="ml-0.5 min-w-[1.25rem] rounded-full bg-white px-1 text-center text-xs font-bold text-brine">
                {count}
              </span>
            )}
          </Link>
        </nav>
      </div>
      <div className="px-4 pb-2.5 md:hidden">
        <HeaderSearch />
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
