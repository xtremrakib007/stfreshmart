'use client';
// Building blocks of the shop's information pages (About, Contact, Delivery & FAQ).
import Link from 'next/link';
import {useStore} from '@/lib/store';
import {ADDRESS, MAP_URL} from '@/lib/company';

export function PageHead({title, sub}: {title: string; sub?: string}) {
  return (
    <div className="mb-6 rounded-2xl bg-gradient-to-br from-brine to-ink px-5 py-8 text-white sm:px-10">
      <h1 className="text-2xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
      {sub && <p className="mt-2 max-w-2xl text-sm text-white/80 sm:text-base">{sub}</p>}
    </div>
  );
}

export function Card({title, children}: {title?: string; children: React.ReactNode}) {
  return (
    <section className="rounded-xl border border-line bg-white p-5">
      {title && <h2 className="mb-2 text-lg font-extrabold tracking-tight">{title}</h2>}
      <div className="space-y-2 text-sm leading-relaxed text-ink/80">{children}</div>
    </section>
  );
}

/** The company's contact details (Settings first, then the built-in address). */
export function useContact() {
  const {settings} = useStore();
  return {
    name: settings.companyName,
    wa: String(settings.whatsappNumber || '').replace(/\D/g, ''),
    phone: settings.supportPhone || '',
    email: settings.supportEmail || '',
    address: settings.address || ADDRESS,
    mapUrl: settings.mapUrl || MAP_URL,
    hours: settings.hours || '',
  };
}

export function SignUpCta() {
  const {user} = useStore();
  if (user) return null;
  return (
    <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-brine/30 bg-brine/5 p-5 sm:flex-row sm:items-center">
      <div>
        <p className="font-extrabold">Buying for your business?</p>
        <p className="text-sm text-ink/70">
          Sign up with your company details to get customer prices and track your orders.
        </p>
      </div>
      <Link href="/signup" className="btn shrink-0">
        Sign up your business
      </Link>
    </div>
  );
}
