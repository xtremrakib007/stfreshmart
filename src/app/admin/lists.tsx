'use client';
// Admin → Lists: customers' photos of a list and voice notes
// (functions/list-orders.js). Staff pick the products and quantities and
// send them back; the customer gets a Quick order link to check and order.
import {useEffect, useState} from 'react';
import {collection, limit, onSnapshot, query, where} from 'firebase/firestore';
import {httpsCallable} from 'firebase/functions';
import {db, fns} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import {errorMessage} from '@/lib/errors';
import {findProducts} from '@/lib/quick-order';
import {sellsCartons, sellsPieces} from '@/lib/pricing';
import type {Product} from '@/lib/types';

type ListFile = {kind: 'photo' | 'voice'; url: string};
type ListOrder = {
  id: string;
  ref: string;
  name: string;
  phone: string;
  note: string;
  files: ListFile[];
};
type Line = {sku: string; name: string; qty: number; unit: 'CTN' | 'PCS'};

function Prepare({list, products}: {list: ListOrder; products: Product[]}) {
  const [lines, setLines] = useState<Line[]>([]);
  const [find, setFind] = useState('');
  const [reply, setReply] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const found = find.trim().length >= 2 ? findProducts(find, products).slice(0, 8) : [];
  const add = (p: Product) => {
    setLines((l) =>
      l.some((x) => x.sku === p.id)
        ? l
        : [...l, {sku: p.id, name: p.name, qty: 1, unit: sellsPieces(p) ? 'PCS' : 'CTN'}],
    );
    setFind('');
  };
  async function answer(action: 'ready' | 'close') {
    setBusy(true);
    setMsg('');
    try {
      await httpsCallable(
        fns,
        'prepareOrderList',
      )({
        id: list.id,
        action,
        reply: reply.trim(),
        lines: lines.map(({sku, qty, unit}) => ({sku, qty, unit})),
      });
    } catch (e) {
      setMsg(errorMessage(e, 'Could not send it. Try again.'));
    }
    setBusy(false);
  }
  return (
    <li className="space-y-3 rounded-lg border border-line bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">
          <span translate="no">{list.ref}</span> ·{' '}
          <span translate="no">{list.name || 'Customer'}</span>
        </p>
        <span className="text-sm text-ink/60" translate="no">
          {list.phone ? `+${list.phone}` : ''}
        </span>
      </div>
      {list.note && <p className="text-sm" translate="no">{`“${list.note}”`}</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {list.files.map((f, i) =>
          f.kind === 'photo' ? (
            <a key={i} href={f.url} target="_blank" rel="noopener noreferrer">
              <img src={f.url} alt="" className="h-40 w-full rounded object-cover" />
            </a>
          ) : (
            <audio key={i} src={f.url} controls className="w-full" />
          ),
        )}
      </div>
      <div className="space-y-2">
        <input
          className="inp"
          placeholder="Find a product by name or code"
          value={find}
          onChange={(e) => setFind(e.target.value)}
        />
        {found.length > 0 && (
          <ul className="divide-y divide-line rounded border border-line text-sm">
            {found.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="w-full px-2 py-1.5 text-left hover:bg-brine/5"
                  onClick={() => add(p)}
                >
                  <span translate="no">{p.name}</span>
                  <span className="text-xs text-ink/50" translate="no">{` · ${p.id}`}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {lines.map((l, i) => {
          const p = products.find((x) => x.id === l.sku);
          return (
            <div key={l.sku} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate" translate="no">
                {l.name}
              </span>
              <input
                type="number"
                min={1}
                className="inp w-20"
                value={l.qty}
                onChange={(e) =>
                  setLines((x) =>
                    x.map((y, j) =>
                      j === i
                        ? {...y, qty: Math.max(1, Math.floor(Number(e.target.value)) || 1)}
                        : y,
                    ),
                  )
                }
              />
              {p && sellsCartons(p) && sellsPieces(p) ? (
                <select
                  className="inp w-24"
                  value={l.unit}
                  onChange={(e) =>
                    setLines((x) =>
                      x.map((y, j) =>
                        j === i ? {...y, unit: e.target.value as 'CTN' | 'PCS'} : y,
                      ),
                    )
                  }
                >
                  <option value="PCS">pcs</option>
                  <option value="CTN">ctn</option>
                </select>
              ) : (
                <span className="w-24 text-ink/60">{l.unit === 'CTN' ? 'ctn' : 'pcs'}</span>
              )}
              <button
                type="button"
                className="text-xs text-red-700 underline"
                onClick={() => setLines((x) => x.filter((_, j) => j !== i))}
              >
                Remove
              </button>
            </div>
          );
        })}
      </div>
      <input
        className="inp"
        maxLength={300}
        placeholder="Note to the customer (optional; needed to turn it down)"
        value={reply}
        onChange={(e) => setReply(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn"
          disabled={busy || !lines.length}
          onClick={() => answer('ready')}
        >
          {`Send ${lines.length} products to the customer`}
        </button>
        <button
          type="button"
          className="btn-alt"
          disabled={busy || reply.trim().length < 3}
          onClick={() => answer('close')}
        >
          Cannot do it
        </button>
      </div>
      {msg && <p className="text-sm text-red-700">{msg}</p>}
    </li>
  );
}

export function ListsAdmin() {
  const {products} = useStore();
  const [lists, setLists] = useState<ListOrder[]>([]);
  const [err, setErr] = useState('');
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'listOrders'), where('status', '==', 'new'), limit(50)),
        (s) => {
          setErr('');
          // Oldest first (sorted here: no composite index needed).
          const at = (x: {createdAt?: {toMillis?: () => number}}) => x.createdAt?.toMillis?.() ?? 0;
          setLists(
            [...s.docs]
              .sort((a, b) => at(a.data()) - at(b.data()))
              .map((d) => {
                const x = d.data();
                return {
                  id: d.id,
                  ref: String(x.ref || ''),
                  name: String(x.name || ''),
                  phone: String(x.phone || ''),
                  note: String(x.note || ''),
                  files: Array.isArray(x.files) ? (x.files as ListFile[]) : [],
                };
              }),
          );
        },
        (e) => setErr(errorMessage(e, 'Could not load the lists.')),
      ),
    [],
  );
  return (
    <div className="space-y-3">
      <h2 className="font-bold text-lg">📸 Lists to turn into orders</h2>
      <p className="text-sm text-ink/60">
        Customers send a photo of their list or a voice note. Pick the products and quantities and
        send them back: the customer checks them in Quick order and checks out.
      </p>
      {err && <p className="text-sm text-red-700">{err}</p>}
      {!lists.length && !err && <p className="text-sm text-ink/60">No lists waiting.</p>}
      <ul className="space-y-4">
        {lists.map((l) => (
          <Prepare key={l.id} list={l} products={products} />
        ))}
      </ul>
    </div>
  );
}
