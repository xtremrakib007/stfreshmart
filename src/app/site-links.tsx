'use client';
// The shop's pages in one menu: a "☰ Menu" button next to the logo opens a
// panel with every page (closes on a choice, outside click or Escape).
import {useEffect, useRef, useState} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {CAREERS_URL} from '@/lib/company';

export const PAGES: [string, string, string][] = [
  ['/', '🛒', 'Shop'],
  ['/quick-order', '⚡', 'Quick order'],
  ['/favourites', '♥', 'My favourites'],
  ['/promotions', '🏷️', 'Promotions'],
  ['/new', '✨', 'New arrivals'],
  ['/best-sellers', '🔥', 'Best sellers'],
  ['/track', '📦', 'Track your order'],
  ['/reviews', '⭐', 'Reviews'],
  ['/delivery', '🚚', 'Delivery & FAQ'],
  ['/about', '🏢', 'About us'],
  ['/contact', '📞', 'Contact'],
  ['/terms', '📄', 'Terms & Privacy'],
];

export function SiteMenu({signedIn}: {signedIn: boolean}) {
  const path = (usePathname() || '/').replace(/\/$/, '') || '/';
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  if (path.startsWith('/admin')) return null;
  const item =
    'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors ';
  const cls = (on: boolean) =>
    item + (on ? 'bg-brine text-white' : 'text-ink/80 hover:bg-frost hover:text-ink');

  return (
    <div ref={box} className="relative shrink-0">
      <button
        className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 py-1.5 text-sm font-semibold hover:bg-frost"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden className="text-base leading-none">
          {open ? '✕' : '☰'}
        </span>
        <span className="hidden sm:inline">Menu</span>
      </button>
      {open && (
        <nav
          aria-label="Shop pages"
          className="absolute left-0 top-full z-30 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-white p-2 shadow-xl"
        >
          {PAGES.map(([href, icon, label]) => (
            <Link
              key={href}
              href={href}
              className={cls(path === href)}
              onClick={() => setOpen(false)}
            >
              <span aria-hidden className="w-5 text-center">
                {icon}
              </span>
              <span>{label}</span>
            </Link>
          ))}
          {CAREERS_URL && (
            <a
              href={CAREERS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={cls(false)}
              onClick={() => setOpen(false)}
            >
              <span aria-hidden className="w-5 text-center">
                💼
              </span>
              <span>Careers ↗</span>
            </a>
          )}
          {!signedIn && (
            <Link
              href="/signup"
              className={item + 'mt-1 border-t border-line text-brine hover:bg-frost'}
              onClick={() => setOpen(false)}
            >
              <span aria-hidden className="w-5 text-center">
                📝
              </span>
              <span>Sign up your business</span>
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
