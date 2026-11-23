'use client';
// Admin → Vouchers: codes customers type at checkout. Percentage or fixed
// amount off, with a minimum spend, a cap, dates, a use limit, once per
// customer or first order only. The server checks and counts every use
// (functions/vouchers.js).
import {useEffect, useState} from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import {errorMessage, reportError} from '@/lib/errors';
import type {TimestampLike} from '@/lib/types';

type Voucher = {
  id: string;
  type: 'percent' | 'amount';
  value: number;
  minSpend?: number;
  maxDiscount?: number;
  maxUses?: number;
  uses?: number;
  startsAt?: TimestampLike | null;
  endsAt?: TimestampLike | null;
  firstOrderOnly?: boolean;
  oncePerCustomer?: boolean;
  active: boolean;
  note?: string;
};

const blank = {
  code: '',
  type: 'percent' as 'percent' | 'amount',
  value: 10,
  minSpend: 0,
  maxDiscount: 0,
  maxUses: 0,
  starts: '',
  ends: '',
  firstOrderOnly: false,
  oncePerCustomer: true,
  note: '',
};
const day = (t?: TimestampLike | null) => {
  try {
    return t?.toDate ? t.toDate().toLocaleDateString() : '';
  } catch {
    return '';
  }
};

export function Vouchers() {
  const {settings} = useStore();
  const [list, setList] = useState<Voucher[]>([]);
  const [f, setF] = useState(blank);
  const [msg, setMsg] = useState('');
  const money = (v: number) => `${settings.currency}${v.toFixed(2)}`;

  useEffect(
    () =>
      onSnapshot(
        collection(db, 'vouchers'),
        (s) => setList(s.docs.map((d) => ({id: d.id, ...d.data()}) as Voucher)),
        (e) => {
          reportError('admin:vouchers', e);
          setMsg('Could not load vouchers. Reload the page.');
        },
      ),
    [],
  );

  async function create() {
    setMsg('');
    const code = f.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,30}$/.test(code))
      return setMsg('Code: 3–30 letters or digits (no spaces), e.g. WELCOME10.');
    if (!(f.value > 0) || (f.type === 'percent' && f.value > 100))
      return setMsg(f.type === 'percent' ? 'Percent: 1 to 100.' : 'Enter the amount off.');
    try {
      if ((await getDoc(doc(db, 'vouchers', code))).exists())
        return setMsg(`${code} already exists.`);
      await setDoc(doc(db, 'vouchers', code), {
        type: f.type,
        value: f.value,
        minSpend: f.minSpend || 0,
        maxDiscount: f.type === 'percent' ? f.maxDiscount || 0 : 0,
        maxUses: f.maxUses || 0,
        uses: 0,
        startsAt: f.starts ? Timestamp.fromDate(new Date(f.starts + 'T00:00:00')) : null,
        endsAt: f.ends ? Timestamp.fromDate(new Date(f.ends + 'T23:59:59')) : null,
        firstOrderOnly: f.firstOrderOnly,
        oncePerCustomer: f.oncePerCustomer,
        note: f.note.slice(0, 120),
        active: true,
        createdAt: serverTimestamp(),
      });
      setF(blank);
      setMsg(`${code} created.`);
    } catch (e) {
      reportError('admin:vouchers:create', e);
      setMsg('Could not save: ' + errorMessage(e, 'check your connection.'));
    }
  }

  const num =
    (k: 'value' | 'minSpend' | 'maxDiscount' | 'maxUses') =>
    (e: React.ChangeEvent<HTMLInputElement>) =>
      setF({...f, [k]: Math.max(0, +e.target.value || 0)});

  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <div className="space-y-2 rounded-xl border border-line bg-white p-4">
        <h2 className="font-bold">New voucher</h2>
        <input
          className="inp font-mono uppercase"
          placeholder="Code, e.g. WELCOME10"
          value={f.code}
          onChange={(e) => setF({...f, code: e.target.value})}
        />
        <div className="grid grid-cols-2 gap-2">
          <select
            className="inp"
            value={f.type}
            onChange={(e) => setF({...f, type: e.target.value as 'percent' | 'amount'})}
          >
            <option value="percent">% off</option>
            <option value="amount">{`${settings.currency} off`}</option>
          </select>
          <input type="number" min={0} className="inp" value={f.value} onChange={num('value')} />
        </div>
        <label className="block text-xs text-ink/60">
          Minimum spend ({settings.currency}, 0 = none)
          <input
            type="number"
            min={0}
            className="inp"
            value={f.minSpend}
            onChange={num('minSpend')}
          />
        </label>
        {f.type === 'percent' && (
          <label className="block text-xs text-ink/60">
            Most it takes off ({settings.currency}, 0 = no cap)
            <input
              type="number"
              min={0}
              className="inp"
              value={f.maxDiscount}
              onChange={num('maxDiscount')}
            />
          </label>
        )}
        <label className="block text-xs text-ink/60">
          Uses in total (0 = unlimited)
          <input
            type="number"
            min={0}
            className="inp"
            value={f.maxUses}
            onChange={num('maxUses')}
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-ink/60">
            From
            <input
              type="date"
              className="inp"
              value={f.starts}
              onChange={(e) => setF({...f, starts: e.target.value})}
            />
          </label>
          <label className="block text-xs text-ink/60">
            Until
            <input
              type="date"
              className="inp"
              value={f.ends}
              onChange={(e) => setF({...f, ends: e.target.value})}
            />
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.oncePerCustomer}
            onChange={(e) => setF({...f, oncePerCustomer: e.target.checked})}
          />
          Once per customer
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.firstOrderOnly}
            onChange={(e) => setF({...f, firstOrderOnly: e.target.checked})}
          />
          First order only (new customers)
        </label>
        <input
          className="inp"
          placeholder="Note for staff (optional)"
          value={f.note}
          onChange={(e) => setF({...f, note: e.target.value})}
        />
        <button className="btn w-full" onClick={create}>
          Create voucher
        </button>
        {msg && <p className="text-sm">{msg}</p>}
      </div>

      <div className="space-y-2">
        {list.length === 0 && <p className="text-sm text-ink/60">No vouchers yet.</p>}
        {list
          .slice()
          .sort((a, b) => Number(b.active) - Number(a.active) || a.id.localeCompare(b.id))
          .map((v) => (
            <div
              key={v.id}
              className={
                'flex flex-wrap items-center gap-3 rounded-xl border bg-white p-3 text-sm ' +
                (v.active ? 'border-brine/30' : 'border-line opacity-60')
              }
            >
              <div className="min-w-0 flex-1">
                <p className="font-mono text-base font-bold">{v.id}</p>
                <p className="text-ink/70">
                  {v.type === 'percent' ? `${v.value}% off` : `${money(v.value)} off`}
                  {v.minSpend ? ` · min ${money(v.minSpend)}` : ''}
                  {v.maxDiscount ? ` · max ${money(v.maxDiscount)}` : ''}
                  {v.firstOrderOnly ? ' · first order' : ''}
                  {v.oncePerCustomer ? ' · once each' : ''}
                </p>
                <p className="text-xs text-ink/50">
                  {`Used ${v.uses || 0}${v.maxUses ? ` of ${v.maxUses}` : ''}`}
                  {v.startsAt || v.endsAt
                    ? ` · ${day(v.startsAt) || '…'} – ${day(v.endsAt) || '…'}`
                    : ''}
                  {v.note ? ` · ${v.note}` : ''}
                </p>
              </div>
              <button
                className="btn-alt px-3 py-1 text-xs"
                onClick={() =>
                  updateDoc(doc(db, 'vouchers', v.id), {active: !v.active}).catch((e) =>
                    setMsg(errorMessage(e, 'Could not save.')),
                  )
                }
              >
                {v.active ? 'Switch off' : 'Switch on'}
              </button>
              <button
                className="px-2 text-xs text-label hover:underline"
                onClick={() =>
                  confirm(`Delete ${v.id}?`) &&
                  deleteDoc(doc(db, 'vouchers', v.id)).catch((e) =>
                    setMsg(errorMessage(e, 'Could not delete.')),
                  )
                }
              >
                Delete
              </button>
            </div>
          ))}
      </div>
    </div>
  );
}
