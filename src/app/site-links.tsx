'use client';
// The shop's pages, as a row under the header (it scrolls sideways on phones).
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {CAREERS_URL} from '@/lib/company';

export const PAGES: [string, string][] = [
  ['/', 'Shop'],
  ['/promotions', 'Promotions'],
  ['/new', 'New arrivals'],
  ['/best-sellers', 'Best sellers'],
  ['/reviews', 'Reviews'],
  ['/delivery', 'Delivery & FAQ'],
  ['/about', 'About us'],
  ['/contact', 'Contact'],
];

export function SiteLinks() {
  const path = (usePathname() || '/').replace(/\/$/, '') || '/';
  if (path.startsWith('/admin')) return null;
  const cls = (on: boolean) =>
    'shrink-0 rounded-full px-3 py-1 text-sm font-semibold transition-colors ' +
    (on ? 'bg-brine text-white' : 'text-ink/70 hover:bg-frost hover:text-ink');
  return (
    <div className="border-t border-line/70">
      <nav
        aria-label="Shop pages"
        className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 py-1.5 [scrollbar-width:none]"
      >
        {PAGES.map(([href, label]) => (
          <Link key={href} href={href} className={cls(path === href)}>
            {label}
          </Link>
        ))}
        {CAREERS_URL && (
          <a href={CAREERS_URL} target="_blank" rel="noopener noreferrer" className={cls(false)}>
            Careers ↗
          </a>
        )}
      </nav>
    </div>
  );
}
