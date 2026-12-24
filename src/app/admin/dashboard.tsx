'use client';
// The admin home: a grid of the sections this person may open, with live
// counts, today's numbers and what needs attention. The open section is kept
// in the address (#orders), so the phone's back button returns to the grid.
import {useEffect, useState, useSyncExternalStore} from 'react';
import {collection, limit, onSnapshot, query, where} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {reportError} from '@/lib/errors';
import type {Order} from '@/lib/types';

type Group = 'Sell' | 'Catalogue' | 'Marketing' | 'Team and setup';
export interface Section {
  key: string;
  label: string;
  note: string;
  group: Group;
  icon: string;
}

/** Every admin section, in the order the grid shows them. */
export const SECTIONS: Section[] = [
  {
    key: 'Orders',
    label: 'Orders',
    note: 'Accept, prepare and deliver orders',
    group: 'Sell',
    icon: 'M9 8h6M9 12h6M9 16h4M6 3h12a1 1 0 0 1 1 1v17l-3-2-3 2-3-2-3 2V4a1 1 0 0 1 1-1z',
  },
  {
    key: 'Lists',
    label: 'Photo and voice lists',
    note: 'Turn customers’ lists into orders',
    group: 'Sell',
    icon: 'M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 16a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  },
  {
    key: 'Problems',
    label: 'Order problems',
    note: 'Missing, damaged or wrong items',
    group: 'Sell',
    icon: 'M12 9v4M12 17h.01M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  },
  {
    key: 'Chats',
    label: 'Chats',
    note: 'Answer customers’ messages',
    group: 'Sell',
    icon: 'M8 10h8M8 14h5M21 12a8 8 0 0 1-11.7 7.1L3 21l1.9-6.3A8 8 0 1 1 21 12z',
  },
  {
    key: 'Products',
    label: 'Products',
    note: 'Prices, photos, stock and offers',
    group: 'Catalogue',
    icon: 'M21 8 12 3 3 8l9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8',
  },
  {
    key: 'Inventory',
    label: 'Stock history',
    note: 'Every stock change, and why',
    group: 'Catalogue',
    icon: 'M4 20V11M10 20V4M16 20v-6M2 20h20',
  },
  {
    key: 'Suppliers',
    label: 'Suppliers',
    note: 'Who you buy from',
    group: 'Catalogue',
    icon: 'M2 6h12v10H2zM14 10h4l3 3v3h-7M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  },
  {
    key: 'Import',
    label: 'Import',
    note: 'Add products from a spreadsheet',
    group: 'Catalogue',
    icon: 'M12 15V3m0 0L8 7m4-4 4 4M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  },
  {
    key: 'Vouchers',
    label: 'Vouchers',
    note: 'Discount codes for customers',
    group: 'Marketing',
    icon: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4zM14 5v14',
  },
  {
    key: 'Notifications',
    label: 'Notifications',
    note: 'Send a message to customers’ phones',
    group: 'Marketing',
    icon: 'M15 17h5l-1.4-1.4a2 2 0 0 1-.6-1.4V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0',
  },
  {
    key: 'Reviews',
    label: 'Reviews',
    note: 'Check what customers wrote',
    group: 'Marketing',
    icon: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z',
  },
  {
    key: 'Staff',
    label: 'Staff',
    note: 'Logins and job roles',
    group: 'Team and setup',
    icon: 'M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 20v-2a4 4 0 0 0-3-3.9M15 2.1a4 4 0 0 1 0 7.8',
  },
  {
    key: 'Deletions',
    label: 'Account deletions',
    note: 'Customers who asked to be removed',
    group: 'Team and setup',
    icon: 'M4 7h16M10 11v6M14 11v6M5 7l1 13a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-13M9 7V4h6v3',
  },
  {
    key: 'Settings',
    label: 'Settings',
    note: 'Delivery, payment and shop details',
    group: 'Team and setup',
    icon: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  },
];

const TINT: Record<Group, string> = {
  Sell: 'bg-emerald-50 text-emerald-700',
  Catalogue: 'bg-sky-50 text-sky-700',
  Marketing: 'bg-amber-50 text-amber-700',
  'Team and setup': 'bg-violet-50 text-violet-700',
};

export function Icon({d, className = 'h-6 w-6'}: {d: string; className?: string}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={d} />
    </svg>
  );
}

/** The section named in the address (#orders), or '' for the grid. */
function readHash() {
  return decodeURIComponent(window.location.hash.slice(1));
}
function onHash(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}
export function useSection(allowed: string[]): [string, (key: string) => void] {
  const hash = useSyncExternalStore(onHash, readHash, () => '');
  const open = allowed.find((k) => k.toLowerCase() === hash.toLowerCase()) ?? '';
  const go = (key: string) => {
    window.location.hash = key ? key.toLowerCase() : '';
    if (!key) history.replaceState(null, '', window.location.pathname + window.location.search);
    window.scrollTo({top: 0});
  };
  return [open, go];
}

/** How many waiting items a collection holds (new lists, new problems). */
export function useWaiting(name: 'listOrders' | 'orderProblems', on: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    return onSnapshot(
      query(collection(db, name), where('status', '==', 'new'), limit(99)),
      (s) => setN(s.size),
      (e) => reportError(`admin:${name}`, e),
    );
  }, [name, on]);
  return on ? n : 0;
}

export interface HomeProps {
  sections: Section[];
  badges: Record<string, number>;
  orders: Order[];
  showStats: boolean;
  showSales: boolean;
  currency: string;
  lowStock: number;
  outOfStock: number;
  open: (key: string) => void;
}

const dayOf = (o: Order) => o.createdAt?.toDate?.().toDateString();

export function AdminHome(p: HomeProps) {
  const today = new Date().toDateString();
  const todays = p.orders.filter((o) => dayOf(o) === today && o.status !== 'Cancelled');
  const sales = todays.reduce((s, o) => s + (Number(o.total) || 0), 0);
  const has = (k: string) => p.sections.some((s) => s.key === k);
  const stats: {label: string; value: string | number; go?: string; warn?: boolean}[] = [
    {label: 'New orders', value: p.badges.Orders ?? 0, go: 'Orders', warn: !!p.badges.Orders},
    {label: 'Orders today', value: todays.length, go: 'Orders'},
  ];
  if (p.showSales) stats.push({label: 'Sales today', value: `${p.currency}${sales.toFixed(2)}`});
  stats.push(
    {label: 'Low stock', value: p.lowStock, go: 'Products', warn: p.lowStock > 0},
    {label: 'Out of stock', value: p.outOfStock, go: 'Products', warn: p.outOfStock > 0},
  );

  const todo = [
    {key: 'Orders', n: p.badges.Orders, text: 'new orders to accept'},
    {key: 'Chats', n: p.badges.Chats, text: 'unread chats'},
    {key: 'Lists', n: p.badges.Lists, text: 'photo or voice lists to prepare'},
    {key: 'Problems', n: p.badges.Problems, text: 'order problems to decide'},
    {key: 'Products', n: p.showStats ? p.outOfStock : 0, text: 'products out of stock'},
  ].filter((t) => t.n && has(t.key));

  const recent = p.orders.slice(0, 5);
  const groups = [...new Set(p.sections.map((s) => s.group))];

  return (
    <div className="space-y-6">
      {p.showStats && (
        <section aria-label="Today">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {stats.map((s) => {
              const body = (
                <>
                  <p className={`text-2xl font-bold sm:text-3xl ${s.warn ? 'text-label' : ''}`}>
                    {s.value}
                  </p>
                  <p className="mt-1 text-sm text-ink/60">{s.label}</p>
                </>
              );
              return s.go && has(s.go) ? (
                <button
                  key={s.label}
                  onClick={() => p.open(s.go!)}
                  className="rounded-2xl border border-line bg-white p-4 text-left shadow-sm transition hover:border-brine/50 hover:shadow"
                >
                  {body}
                </button>
              ) : (
                <div
                  key={s.label}
                  className="rounded-2xl border border-line bg-white p-4 shadow-sm"
                >
                  {body}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="panel" aria-labelledby="todo-h">
          <h2 id="todo-h" className="mb-3 font-semibold">
            Needs attention
          </h2>
          {todo.length ? (
            <ul className="divide-y divide-line">
              {todo.map((t) => (
                <li key={t.key}>
                  <button
                    onClick={() => p.open(t.key)}
                    className="flex w-full items-center gap-3 py-2.5 text-left text-sm hover:text-brine"
                  >
                    <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-label px-2 text-xs font-bold text-white">
                      {t.n}
                    </span>
                    <span className="flex-1">{t.text}</span>
                    <span aria-hidden="true" className="text-ink/40">
                      →
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 text-sm text-emerald-700">
              <span aria-hidden="true">✓</span> All caught up. Nothing is waiting.
            </p>
          )}
        </section>

        {has('Orders') && (
          <section className="panel" aria-labelledby="recent-h">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="recent-h" className="font-semibold">
                Latest orders
              </h2>
              <button onClick={() => p.open('Orders')} className="text-sm text-brine underline">
                All orders
              </button>
            </div>
            {recent.length ? (
              <ul className="divide-y divide-line text-sm">
                {recent.map((o) => (
                  <li key={o.id} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1 truncate">
                      {o.customer?.company || o.customer?.name || 'Customer'}
                    </span>
                    <span className="tabular-nums">
                      {p.currency}
                      {(Number(o.total) || 0).toFixed(2)}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        o.status === 'Pending'
                          ? 'bg-label/10 font-semibold text-label'
                          : o.status === 'Cancelled'
                            ? 'bg-ink/5 text-ink/50'
                            : 'bg-brine/10 text-brine'
                      }`}
                    >
                      {o.status}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink/60">No orders yet.</p>
            )}
          </section>
        )}
      </div>

      {groups.map((g) => (
        <section key={g} aria-labelledby={`g-${g}`}>
          <h2
            id={`g-${g}`}
            className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink/50"
          >
            {g}
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {p.sections
              .filter((s) => s.group === g)
              .map((s) => {
                const n = p.badges[s.key] ?? 0;
                return (
                  <button
                    key={s.key}
                    onClick={() => p.open(s.key)}
                    className="group relative flex flex-col items-start gap-3 rounded-2xl border border-line bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-brine/50 hover:shadow-md"
                  >
                    <span className={`rounded-xl p-2.5 ${TINT[s.group]}`}>
                      <Icon d={s.icon} />
                    </span>
                    <span>
                      <span className="block font-semibold group-hover:text-brine">{s.label}</span>
                      <span className="mt-0.5 block text-xs text-ink/60">{s.note}</span>
                    </span>
                    {n > 0 && (
                      <span
                        aria-label={`${n} waiting`}
                        className="absolute right-3 top-3 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-label px-1.5 text-xs font-bold text-white"
                      >
                        {n > 98 ? '99+' : n}
                      </span>
                    )}
                  </button>
                );
              })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** The bar above an open section: back to the grid, its name, and a jump list. */
export function SectionBar(p: {
  section: Section;
  sections: Section[];
  badges: Record<string, number>;
  open: (key: string) => void;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 border-b border-line pb-3">
      <button onClick={() => p.open('')} className="btn-alt gap-1.5 px-3" aria-label="Dashboard">
        <Icon d="M15 18l-6-6 6-6" className="h-4 w-4" />
        <span className="hidden sm:inline">Dashboard</span>
      </button>
      <span className={`rounded-lg p-1.5 ${TINT[p.section.group]}`}>
        <Icon d={p.section.icon} className="h-5 w-5" />
      </span>
      <h1 className="text-lg font-bold">{p.section.label}</h1>
      <label className="ml-auto">
        <span className="sr-only">Go to</span>
        <select
          className="rounded-lg border border-line bg-white px-2 py-1.5 text-sm"
          value={p.section.key}
          onChange={(e) => p.open(e.target.value)}
        >
          {p.sections.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
              {p.badges[s.key] ? ` (${p.badges[s.key]})` : ''}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
