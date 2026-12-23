'use client';
// Problems customers reported on delivered orders (Track your order →
// Report a problem; functions/order-problems.js). The ERP picks them up
// within 2 minutes and decides there; without the ERP link, an admin can
// decide one here (the credit or replacements are then up to you).
import {useEffect, useState} from 'react';
import {collection, doc, limit, onSnapshot, orderBy, query, updateDoc} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import {reportError} from '@/lib/errors';
import {REASONS} from '../track/report-problem';

type Row = {
  id: string;
  orderRef: string;
  customer?: {name?: string; phone?: string};
  lines?: {name: string; qty: number; unit: string; reason: string; price?: number}[];
  resolution: 'refund' | 'replace';
  note?: string;
  photos?: {url: string}[];
  value?: number;
  status: 'new' | 'received' | 'accepted' | 'done' | 'rejected';
  decisionNote?: string;
  creditNoteNo?: string;
  creditAmount?: number;
  replacementOrderNo?: string;
  createdAt?: {toDate?: () => Date};
};

const LABEL: Record<Row['status'], string> = {
  new: 'New',
  received: 'In the ERP',
  accepted: 'Accepted',
  done: 'Sorted',
  rejected: 'Turned down',
};

export function ProblemsAdmin() {
  const {settings, user, role} = useStore();
  const [list, setList] = useState<Row[]>([]);
  const [busy, setBusy] = useState('');
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'orderProblems'), orderBy('createdAt', 'desc'), limit(200)),
        (s) => setList(s.docs.map((d) => ({id: d.id, ...d.data()}) as Row)),
        (e) => reportError('admin:problems', e),
      ),
    [],
  );
  async function decide(r: Row, status: 'done' | 'rejected') {
    const note = window.prompt(
      status === 'done'
        ? 'What did you do? The customer sees this (e.g. "Credited RM12.00 to your account").'
        : 'Why is it turned down? The customer sees this.',
    );
    if (note === null) return;
    setBusy(r.id);
    try {
      await updateDoc(doc(db, 'orderProblems', r.id), {
        status,
        decisionNote: note.trim().slice(0, 300),
        decidedBy: user?.uid || '',
        decidedAt: new Date().toISOString(),
      });
    } catch (e) {
      reportError('admin:problem', e);
      window.alert('Could not save. It may already be in the ERP.');
    } finally {
      setBusy('');
    }
  }
  const open = list.filter((r) => ['new', 'received', 'accepted'].includes(r.status)).length;
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink/60">
        {`${open} open.`} Reports go to the ERP within 2 minutes, where staff accept them (a credit
        note or replacements) or turn them down; the customer sees the outcome on Track your order.
      </p>
      {list.length === 0 && <p className="text-sm text-ink/60">No problems reported.</p>}
      {list.map((r) => (
        <div
          key={r.id}
          className={
            'space-y-2 rounded-lg border bg-white p-3 text-sm ' +
            (r.status === 'new' ? 'border-amber-400' : 'border-line')
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-mono font-semibold">{r.orderRef}</span>
              <span className="ml-2" translate="no">
                {r.customer?.name}
              </span>
              <span className="ml-2 text-xs text-ink/50">{r.customer?.phone}</span>
            </div>
            <span className="text-xs font-semibold uppercase text-ink/60">{LABEL[r.status]}</span>
          </div>
          <ul>
            {(r.lines || []).map((l, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span translate="no">{l.name}</span>
                <span className="text-ink/60">{`${l.qty} ${l.unit} · ${REASONS[l.reason] || l.reason}`}</span>
              </li>
            ))}
          </ul>
          <p className="text-ink/70">
            {r.resolution === 'replace' ? 'Wants replacements' : 'Wants a credit'}
            {r.value != null ? ` · worth ${settings.currency}${r.value.toFixed(2)}` : ''}
            {r.createdAt?.toDate ? ` · ${r.createdAt.toDate().toLocaleString()}` : ''}
          </p>
          {r.note && <p className="rounded bg-frost p-2">{r.note}</p>}
          {!!r.photos?.length && (
            <div className="flex gap-2">
              {r.photos.map((p, i) => (
                <a key={i} href={p.url} target="_blank" rel="noopener noreferrer">
                  <img
                    src={p.url}
                    alt={`Photo ${i + 1}`}
                    className="h-20 w-20 rounded border border-line object-cover"
                  />
                </a>
              ))}
            </div>
          )}
          {(r.decisionNote || r.creditNoteNo || r.replacementOrderNo) && (
            <p className="text-ink/70">
              {[
                r.creditNoteNo
                  ? `Credit note ${r.creditNoteNo}${r.creditAmount != null ? ` (${settings.currency}${r.creditAmount.toFixed(2)})` : ''}`
                  : '',
                r.replacementOrderNo ? `Replacement order ${r.replacementOrderNo}` : '',
                r.decisionNote || '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          {r.status === 'new' && role === 'admin' && (
            <div className="flex gap-2">
              <button className="btn" disabled={busy === r.id} onClick={() => decide(r, 'done')}>
                Mark sorted
              </button>
              <button
                className="btn-alt"
                disabled={busy === r.id}
                onClick={() => decide(r, 'rejected')}
              >
                Turn down
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
