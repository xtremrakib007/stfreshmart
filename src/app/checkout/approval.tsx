'use client';
// A buyer's order over their limit (functions/buyers.js): ask the business
// owner to approve it, then place it once with the approval.
import {useEffect, useState} from 'react';
import {collection, limit, onSnapshot, query, where} from 'firebase/firestore';
import {httpsCallable} from 'firebase/functions';
import {db, fns} from '@/lib/firebase';
import {APPROVAL_DAYS} from '@/lib/buyers';
import {errorMessage, reportError} from '@/lib/errors';

type Approval = {
  id: string;
  status: string;
  total: number;
  usedBy?: string;
  reply?: string;
  answeredAt?: {toMillis?: () => number};
  /** Approved within the last APPROVAL_DAYS when it was read. */
  fresh?: boolean;
};

/** Whether an approval is still within its days. */
export function isFresh(answeredMs: number, nowMs: number): boolean {
  return answeredMs > 0 && nowMs - answeredMs <= APPROVAL_DAYS * 86400000;
}

/** The approved, unused, fresh approval covering this total (the smallest), or null. */
export function coveringApproval(list: Approval[], total: number): Approval | null {
  const ok = list.filter(
    (a) =>
      a.status === 'approved' &&
      !a.usedBy &&
      a.fresh === true &&
      Math.round(total * 100) <= Math.round(a.total * 100),
  );
  ok.sort((a, b) => a.total - b.total);
  return ok[0] || null;
}

/** The buyer's approvals, live. */
export function useApprovals(uid: string): Approval[] {
  const [list, setList] = useState<Approval[]>([]);
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      query(collection(db, 'orderApprovals'), where('buyerUid', '==', uid), limit(30)),
      (s) => {
        const now = Date.now();
        setList(
          s.docs.map((d) => {
            const a = {id: d.id, ...(d.data() as Omit<Approval, 'id'>)};
            return {...a, fresh: isFresh(a.answeredAt?.toMillis?.() ?? 0, now)};
          }),
        );
      },
      (e) => reportError('checkout:approvals', e),
    );
  }, [uid]);
  return uid ? list : [];
}

export function ApprovalBox(props: {
  limit: number;
  businessName: string;
  currency: string;
  total: number;
  approvals: Approval[];
  lines: {sku: string; unit: string; qty: number}[];
}) {
  const {limit: max, businessName, currency, total, approvals, lines} = props;
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const money = (v: number) => `${currency}${v.toFixed(2)}`;
  const waiting = approvals.some((a) => a.status === 'waiting');
  const declined = approvals
    .filter((a) => a.status === 'declined')
    .sort((a, b) => (b.answeredAt?.toMillis?.() ?? 0) - (a.answeredAt?.toMillis?.() ?? 0))[0];
  async function ask() {
    setBusy(true);
    setMsg('');
    try {
      await httpsCallable(fns, 'askOrderApproval')({lines, total, note: note.trim()});
      setMsg('Sent. You get a notification when it is approved; then place your order here.');
    } catch (e) {
      reportError('checkout:ask-approval', e);
      setMsg(errorMessage(e, 'Could not send it. Try again.'));
    }
    setBusy(false);
  }
  return (
    <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <p className="font-semibold">
        {`Orders over ${money(max)} need approval from `}
        <span translate="no">{businessName || 'the business owner'}</span>.
      </p>
      {waiting ? (
        <p>⏳ Waiting for approval. You get a notification when it is answered.</p>
      ) : (
        <>
          {declined?.reply && <p>{`Last answer: “${declined.reply}”`}</p>}
          <input
            className="inp bg-white"
            maxLength={300}
            placeholder="Note for the owner (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <button type="button" className="btn w-full" disabled={busy} onClick={ask}>
            {busy ? 'Sending…' : `Ask for approval (${money(total)})`}
          </button>
        </>
      )}
      {msg && <p>{msg}</p>}
    </div>
  );
}
