'use client';
// The footer on every page: who we are and where, the shop's pages, and how
// to reach us. Dark brand colour; on phones the link lists sit side by side.
import Link from 'next/link';
import {useStore} from '@/lib/store';
import {ADDRESS, CAREERS_URL, MAP_URL} from '@/lib/company';
import {LanguagePicker} from './language-picker';

// Where the company is (the SaaS copy swaps this text for each company).
const PLACE = 'Perak, Malaysia';

const Icon = {
  pin: (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  ),
  phone: (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />
    </svg>
  ),
  mail: (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  ),
  clock: (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  ),
  wa: (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="currentColor" aria-hidden>
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.6a2.8 2.8 0 0 0 1.8-1.3 2.3 2.3 0 0 0 .2-1.3c-.1-.1-.2-.2-.4-.3Z" />
    </svg>
  ),
};

function Links({title, items}: {title: string; items: [string, string, boolean?][]}) {
  return (
    <div>
      <p className="mb-3 text-xs font-bold uppercase tracking-wider text-white/50">{title}</p>
      <ul className="space-y-2.5">
        {items.map(([href, label, external]) => (
          <li key={href}>
            {external ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="transition-colors hover:text-white"
              >
                {label}
              </a>
            ) : (
              <Link href={href} className="transition-colors hover:text-white">
                {label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Footer() {
  const {settings, user} = useStore();
  const wa = String(settings.whatsappNumber || '').replace(/\D/g, '');
  // Settings first; the built-in address when Settings has none.
  const address = settings.address || ADDRESS;
  const mapUrl = settings.mapUrl || MAP_URL;
  const shop: [string, string][] = [
    ['/', 'Browse products'],
    ['/quick-order', 'Quick order'],
    ['/favourites', 'My favourites'],
    ['/promotions', 'Promotions'],
    ['/cart', 'Cart'],
    ['/track', 'Track your order'],
    ...(user ? [] : ([['/signup', 'Sign up your business']] as [string, string][])),
    [user ? '/account' : '/login', user ? 'My account' : 'Log in'],
  ];
  const company: [string, string, boolean?][] = [
    ['/about', 'About us'],
    ['/delivery', 'Delivery & FAQ'],
    ['/reviews', 'Reviews'],
    ['/contact', 'Contact'],
    ...(CAREERS_URL ? ([[CAREERS_URL, 'Careers ↗', true]] as [string, string, boolean][]) : []),
  ];
  const btn = 'flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 font-semibold transition-colors';

  return (
    <footer className="mt-12 bg-ink text-sm text-white/75 print:hidden">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 pb-10 pt-12 lg:grid-cols-12 lg:gap-8">
        {/* Who and where */}
        <div className="space-y-4 lg:col-span-4">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-white p-2 shadow-sm">
              <img
                src={settings.logoUrl || '/logo.png'}
                alt=""
                className="h-9 w-auto object-contain"
              />
            </span>
            <div>
              <p className="text-base font-extrabold leading-tight text-white" translate="no">
                {settings.companyName}
              </p>
              <p className="text-xs text-white/60">Wholesale ordering, made easy</p>
            </div>
          </div>
          {address && (
            <p className="flex gap-2 leading-relaxed">
              <span className="mt-0.5 text-white/50">{Icon.pin}</span>
              <span className="whitespace-pre-line" translate="no">
                {address}
              </span>
            </p>
          )}
          {/^https:\/\//.test(mapUrl) && (
            <a
              href={mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-full border border-white/20 px-4 py-2 font-semibold text-white transition-colors hover:bg-white/10"
            >
              {Icon.pin}
              Get directions
            </a>
          )}
        </div>

        {/* Pages: side by side, also on phones */}
        <div className="grid grid-cols-2 gap-6 lg:col-span-4">
          <Links title="Shop" items={shop} />
          <Links title="Company" items={company} />
        </div>

        {/* Reach us */}
        <div className="space-y-2.5 lg:col-span-4">
          <p className="mb-3 text-xs font-bold uppercase tracking-wider text-white/50">Contact</p>
          {wa && (
            <a
              href={`https://wa.me/${wa}`}
              target="_blank"
              rel="noopener noreferrer"
              className={btn + ' bg-[#25D366] text-white hover:bg-[#1ebe5a]'}
            >
              {Icon.wa}
              <span>WhatsApp</span>
              <span className="ml-auto font-normal opacity-90" translate="no">
                +{wa}
              </span>
            </a>
          )}
          {settings.supportPhone && (
            <a
              href={`tel:${settings.supportPhone}`}
              className={btn + ' bg-white/10 text-white hover:bg-white/15'}
            >
              {Icon.phone}
              <span>Call us</span>
              <span className="ml-auto font-normal text-white/80" translate="no">
                {settings.supportPhone}
              </span>
            </a>
          )}
          {settings.supportEmail && (
            <a
              href={`mailto:${settings.supportEmail}`}
              className={btn + ' bg-white/10 text-white hover:bg-white/15'}
            >
              {Icon.mail}
              <span className="min-w-0 truncate font-normal" translate="no">
                {settings.supportEmail}
              </span>
            </a>
          )}
          {settings.hours && (
            <p className="flex items-center gap-2 px-1 pt-1 text-white/60">
              {Icon.clock}
              <span>{settings.hours}</span>
            </p>
          )}
        </div>
      </div>

      {/* Bottom bar; extra room on phones for the chat button */}
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 pb-24 pt-5 text-xs text-white/50 sm:flex-row sm:items-center sm:justify-between sm:pb-5 sm:pr-48">
          <p>
            © {new Date().getFullYear()} <span translate="no">{settings.companyName}</span>
            {' · '}
            <span>{PLACE}</span>
          </p>
          <LanguagePicker />
          <p className="flex flex-wrap gap-4">
            <Link href="/terms" className="hover:text-white">
              Terms & Privacy
            </Link>
            <Link href="/delivery" className="hover:text-white">
              Delivery & FAQ
            </Link>
            <Link href="/delete-account" className="hover:text-white">
              Delete account
            </Link>
          </p>
        </div>
      </div>
    </footer>
  );
}
