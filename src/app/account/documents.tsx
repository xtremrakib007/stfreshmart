'use client';
// My account: statements and invoices (the ERP customer portal's printable
// documents, opened straight away) and the business's own prices.
import {useMemo, useState} from 'react';
import Link from 'next/link';
import {useStore} from '@/lib/store';

/** YYYY-MM of this month and the month before, as the portal's ?stmt= takes them. */
export function statementMonths(now: Date): {thisMonth: string; lastMonth: string} {
  const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return {
    thisMonth: ym(now),
    lastMonth: ym(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
  };
}

/** The portal link opening a statement (stmt '' = the last 3 months). */
export function statementLink(portalUrl: string, stmt: string): string {
  return `${portalUrl}&stmt=${encodeURIComponent(stmt)}`;
}

export function DocumentsCard({portalUrl}: {portalUrl: string}) {
  const {thisMonth, lastMonth} = statementMonths(new Date());
  const go = (stmt: string) => statementLink(portalUrl, stmt);
  return (
    <section className="panel space-y-3">
      <div>
        <h2 className="panel-title">🧾 Statements and invoices</h2>
        <p className="text-sm text-ink/65">
          Print them or choose “Save as PDF”. Each invoice is under your orders below.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {(
          [
            [thisMonth, 'This month'],
            [lastMonth, 'Last month'],
            ['', 'Last 3 months'],
          ] as const
        ).map(([stmt, label]) => (
          <a
            key={label}
            href={go(stmt)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-alt px-3 py-1.5 text-sm"
          >
            {`Statement: ${label}`}
          </a>
        ))}
        <a href="#my-orders" className="btn-alt px-3 py-1.5 text-sm">
          Invoices and payments ↓
        </a>
      </div>
    </section>
  );
}

export function MyPricesCard() {
  const {ownPrices, products, settings} = useStore();
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => {
    const byId = new Map(products.map((p) => [p.id, p]));
    return Object.entries(ownPrices)
      .map(([sku, x]) => ({sku, ...x, p: byId.get(sku)}))
      .filter((r) => r.p)
      .sort((a, b) => String(a.p?.name).localeCompare(String(b.p?.name)));
  }, [ownPrices, products]);
  if (!rows.length) return null;
  const lists = [...new Set(rows.map((r) => r.listName).filter(Boolean))];
  const money = (v: number) => `${settings.currency}${v.toFixed(2)}`;
  const shown = open ? rows : rows.slice(0, 5);
  return (
    <section className="panel space-y-3">
      <div>
        <h2 className="panel-title">✓ My prices</h2>
        <p className="text-sm text-ink/65">
          {`${rows.length} products at your own prices`}
          {lists.length > 0 && (
            <>
              {' · '}
              <span translate="no">{lists.join(', ')}</span>
            </>
          )}
          . The shop and checkout always charge them.
        </p>
      </div>
      <ul className="divide-y divide-line text-sm">
        {shown.map((r) => (
          <li key={r.sku} className="flex items-center justify-between gap-3 py-1.5">
            <Link href={`/product?id=${encodeURIComponent(r.sku)}`} className="min-w-0 truncate">
              <span translate="no">{r.p?.name}</span>
            </Link>
            <span className="shrink-0 text-right">
              <span className="font-semibold">{money(r.price)}</span>
              {r.p && r.p.retailPrice > r.price && (
                <span className="ml-1.5 text-xs text-ink/45 line-through">
                  {money(r.p.retailPrice)}
                </span>
              )}
              {r.ctnPrice ? (
                <span className="block text-xs text-ink/60">{`Carton ${money(r.ctnPrice)}`}</span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      {rows.length > 5 && (
        <button
          type="button"
          className="text-sm font-semibold text-brine underline"
          onClick={() => setOpen(!open)}
        >
          {open ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  );
}
