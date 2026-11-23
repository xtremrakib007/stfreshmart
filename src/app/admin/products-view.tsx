'use client';
// Products for staff who may look but not change them (admins edit in
// Products). Search, stock and prices at a glance.
import {useMemo, useState} from 'react';
import {useStore} from '@/lib/store';

export function ProductsView() {
  const {products, settings, price} = useStore();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return products
      .filter((p) => !s || p.name.toLowerCase().includes(s) || p.id.toLowerCase().includes(s))
      .slice(0, 300);
  }, [products, q]);
  const money = (v: number) => `${settings.currency}${v.toFixed(2)}`;
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink/60">
        View only. Only an admin can add or change products and stock.
      </p>
      <input
        className="inp"
        placeholder="🔍 Search by name or SKU"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="overflow-x-auto rounded-lg border border-line bg-white">
        <table className="w-full text-sm">
          <thead className="bg-frost text-left text-xs text-ink/60">
            <tr>
              <th className="p-2">Product</th>
              <th className="p-2">SKU</th>
              <th className="p-2 text-right">Stock</th>
              <th className="p-2 text-right">Price</th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id} className="border-t border-line/60">
                <td className="p-2" translate="no">
                  {p.name}
                  {p.status !== 'active' && (
                    <span className="ml-1 text-xs text-ink/50">(hidden)</span>
                  )}
                </td>
                <td className="p-2 text-ink/60" translate="no">
                  {p.id}
                </td>
                <td
                  className={
                    'p-2 text-right font-semibold ' +
                    (p.stock <= 0
                      ? 'text-label'
                      : p.stock <= settings.lowStockThreshold
                        ? 'text-amber-700'
                        : '')
                  }
                >
                  {p.stock} {p.unit}
                </td>
                <td className="p-2 text-right">{money(price(p, 1))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
