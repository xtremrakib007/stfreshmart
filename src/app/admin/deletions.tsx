'use client';
// Requests to delete an account, left on /delete-account by customers who
// cannot log in. Check it is really them (e.g. message the number on
// WhatsApp), then delete: deleteCustomerAccount removes the account
// (functions/account-delete.js) and marks the request done.
import {useEffect, useState} from 'react';
import {collection, doc, limit, onSnapshot, orderBy, query, updateDoc} from 'firebase/firestore';
import {httpsCallable} from 'firebase/functions';
import {db, fns} from '@/lib/firebase';
import {errorMessage, reportError} from '@/lib/errors';
import {waLink} from '@/lib/whatsapp';
import {normalizePhone} from '@/lib/phone';

type Req = {
  id: string;
  name: string;
  phone: string;
  note?: string;
  status: 'new' | 'done' | 'rejected';
  createdAt?: {toDate?: () => Date};
};

export function Deletions() {
  const [list, setList] = useState<Req[]>([]);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'deletionRequests'), orderBy('createdAt', 'desc'), limit(200)),
        (s) => setList(s.docs.map((d) => ({id: d.id, ...d.data()}) as Req)),
        (e) => reportError('admin:deletions', e),
      ),
    [],
  );
  async function remove(r: Req) {
    if (!confirm(`Delete the shop account of ${r.phone} (${r.name})? This cannot be undone.`))
      return;
    setBusy(r.id);
    setMsg('');
    try {
      await httpsCallable(fns, 'deleteCustomerAccount')({phone: r.phone, requestId: r.id});
      setMsg(`Account ${r.phone} deleted.`);
    } catch (e) {
      reportError('admin:delete-account', e);
      setMsg(errorMessage(e, 'Could not delete the account.'));
    } finally {
      setBusy('');
    }
  }
  const reject = (r: Req) =>
    updateDoc(doc(db, 'deletionRequests', r.id), {status: 'rejected'}).catch((e) =>
      reportError('admin:deletion-reject', e),
    );
  const waiting = list.filter((r) => r.status === 'new').length;
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink/60">
        {`${waiting} waiting.`} Customers who can log in delete their own account (My account →
        Delete my account). Answer each request within 30 days: first check it is really the
        customer.
      </p>
      {msg && <p className="text-sm text-brine">{msg}</p>}
      {list.length === 0 && <p className="text-sm text-ink/60">No requests.</p>}
      {list.map((r) => (
        <div
          key={r.id}
          className={
            'rounded-lg border bg-white p-3 ' +
            (r.status === 'new' ? 'border-amber-400' : 'border-line')
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold" translate="no">
                {r.name}
              </span>
              <a
                href={waLink(normalizePhone(r.phone) || r.phone, '')}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm underline"
                translate="no"
              >
                {r.phone}
              </a>
              <span className="text-xs text-ink/50">
                {r.createdAt?.toDate?.().toLocaleString() || ''}
              </span>
            </div>
            <span className="text-xs font-semibold uppercase text-ink/50">{r.status}</span>
          </div>
          {r.note && (
            <p className="mt-1 whitespace-pre-line text-sm" translate="no">
              {r.note}
            </p>
          )}
          {r.status === 'new' && (
            <div className="mt-2 flex gap-2">
              <button className="btn" disabled={busy === r.id} onClick={() => remove(r)}>
                {busy === r.id ? 'Deleting…' : 'Delete account'}
              </button>
              <button className="btn-alt" onClick={() => reject(r)}>
                Not them
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
