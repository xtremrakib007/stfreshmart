'use client';
// The search box in the header, on every page. On the home page it searches
// as you type (the catalogue reads ?q= from the address); elsewhere Enter
// opens the catalogue with the search.
import {useEffect, useState} from 'react';
import {useRouter} from 'next/navigation';
import {ScanButton} from './scan';

/** Fired when the catalogue changes the address (category, search, page). */
export const URL_EVENT = 'fh-url';

const onHome = () => typeof window !== 'undefined' && window.location.pathname === '/';
const urlQ = () =>
  typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('q') || '';

export function HeaderSearch({className = ''}: {className?: string}) {
  const router = useRouter();
  const [v, setV] = useState('');
  useEffect(() => {
    const read = () => setV(onHome() ? urlQ() : '');
    read();
    window.addEventListener('popstate', read);
    window.addEventListener(URL_EVENT, read);
    return () => {
      window.removeEventListener('popstate', read);
      window.removeEventListener(URL_EVENT, read);
    };
  }, []);
  const live = (text: string) => {
    setV(text);
    if (!onHome()) return;
    const q = new URLSearchParams(window.location.search);
    if (text) q.set('q', text);
    else q.delete('q');
    q.delete('page');
    window.history.replaceState(null, '', '/' + (q.toString() ? `?${q}` : ''));
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  const go = (text: string) => {
    if (onHome()) live(text);
    else router.push(text ? `/?q=${encodeURIComponent(text)}` : '/');
  };
  return (
    <form
      role="search"
      className={'relative w-full ' + className}
      onSubmit={(e) => {
        e.preventDefault();
        go(v.trim());
        (document.activeElement as HTMLElement | null)?.blur();
      }}
    >
      <svg
        viewBox="0 0 24 24"
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        aria-hidden
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        type="search"
        enterKeyHint="search"
        aria-label="Search products"
        placeholder="Search products, codes or barcodes"
        className="h-10 w-full rounded-full border border-line bg-frost/60 pl-9 pr-16 text-sm outline-none transition focus:border-brine focus:bg-white focus:ring-2 focus:ring-brine/15"
        value={v}
        onChange={(e) => (onHome() ? live(e.target.value) : setV(e.target.value))}
      />
      <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center">
        {v && (
          <button
            type="button"
            className="px-1.5 text-ink/40 hover:text-ink"
            onClick={() => go('')}
            aria-label="Clear search"
          >
            ✕
          </button>
        )}
        <ScanButton onCode={go} />
      </div>
    </form>
  );
}
