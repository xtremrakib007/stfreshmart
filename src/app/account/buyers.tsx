'use client';
// My account → Buyers (functions/buyers.js): the business owner adds logins
// for their staff, sets each one's order limit, and approves orders above it.
import {useEffect, useState} from 'react';
import {collection, limit, onSnapshot, query, where} from 'firebase/firestore';
import {httpsCallable} from 'firebase/functions';
import {db, fns} from '@/lib/firebase';
import {errorMessage, reportError} from '@/lib/errors';
import {MAX_BUYERS} from '@/lib/buyers';

type Buyer = {uid: string; name: string; phone: string; active: boolean; orderLimit: number | null};
type Approval = {
  id: string;
  buyerName: string;
  total: number;
  note: string;
  status: string;
  lines: {sku: string; name: string; unit: string; qty: number}[];
};

function useLive<T>(
  uid: string,
  col: string,
  field: string,
  map: (id: string, x: Record<string, unknown>) => T,
) {
  const [list, setList] = useState<T[]>([]);
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      query(collection(db, col), where(field, '==', uid), limit(50)),
      (s) => setList(s.docs.map((d) => map(d.id, d.data()))),
      (e) => reportError(`account:${col}`, e),
    );
    // map is a stable module-level function for each caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, col, field]);
  return uid ? list : [];
}

const toBuyer = (id: string, x: Record<string, unknown>): Buyer => ({
  uid: id,
  name: String(x.name || ''),
  phone: String(x.phone || ''),
  active: x.active === true,
  orderLimit: x.orderLimit == null ? null : Number(x.orderLimit),
});
const toApproval = (id: string, x: Record<string, unknown>): Approval => ({
  id,
  buyerName: String(x.buyerName || ''),
  total: Number(x.total || 0),
  note: String(x.note || ''),
  status: String(x.status || ''),
  lines: Array.isArray(x.lines) ? (x.lines as Approval['lines']) : [],
});

function ApprovalRow({a, currency}: {a: Approval; currency: string}) {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  async function answer(approve: boolean) {
    setBusy(true);
    setMsg('');
    try {
      await httpsCallable(fns, 'answerOrderApproval')({id: a.id, approve, reply: reply.trim()});
    } catch (e) {
      setMsg(errorMessage(e, 'Could not send your answer. Try again.'));
    }
    setBusy(false);
  }
  return (
    <li className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
      <p className="font-semibold">
        <span translate="no">{a.buyerName || 'A buyer'}</span>
        {` · ${currency}${a.total.toFixed(2)}`}
      </p>
      {a.note && <p translate="no">{`“${a.note}”`}</p>}
      <ul className="text-xs text-ink/70">
        {a.lines.slice(0, 30).map((l, i) => (
          <li key={i}>
            <span translate="no">{l.name || l.sku}</span>
            {` × ${l.qty} ${l.unit === 'CTN' ? 'ctn' : 'pcs'}`}
          </li>
        ))}
      </ul>
      <input
        className="inp bg-white"
        maxLength={300}
        placeholder="Note for the buyer (optional)"
        value={reply}
        onChange={(e) => setReply(e.target.value)}
      />
      <div className="flex gap-2">
        <button type="button" className="btn" disabled={busy} onClick={() => answer(true)}>
          Approve
        </button>
        <button type="button" className="btn-alt" disabled={busy} onClick={() => answer(false)}>
          Decline
        </button>
      </div>
      {msg && <p className="text-red-700">{msg}</p>}
    </li>
  );
}

function BuyerRow({b, currency}: {b: Buyer; currency: string}) {
  const [lim, setLim] = useState(b.orderLimit == null ? '' : String(b.orderLimit));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  async function update(patch: Record<string, unknown>) {
    setBusy(true);
    setMsg('');
    try {
      await httpsCallable(fns, 'updateBuyer')({uid: b.uid, ...patch});
      if ('limit' in patch) setMsg('Saved.');
    } catch (e) {
      setMsg(errorMessage(e, 'Could not save. Try again.'));
    }
    setBusy(false);
  }
  return (
    <li className="space-y-2 py-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span>
          <span className="font-semibold" translate="no">
            {b.name}
          </span>
          <span className="ml-2 text-ink/60" translate="no">{`+${b.phone}`}</span>
          {!b.active && <span className="ml-2 text-xs text-amber-700">Paused</span>}
        </span>
        <span className="text-xs text-ink/60">
          {b.orderLimit == null
            ? 'No limit'
            : `Approval over ${currency}${b.orderLimit.toFixed(2)}`}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="inp w-36"
          inputMode="decimal"
          placeholder="No limit"
          value={lim}
          onChange={(e) => setLim(e.target.value)}
        />
        <button
          type="button"
          className="btn-alt px-3 py-1.5"
          disabled={busy}
          onClick={() => update({limit: lim})}
        >
          Save limit
        </button>
        <button
          type="button"
          className="btn-alt px-3 py-1.5"
          disabled={busy}
          onClick={() => update({active: !b.active})}
        >
          {b.active ? 'Pause' : 'Turn on'}
        </button>
        <button
          type="button"
          className="text-xs text-red-700 underline"
          disabled={busy}
          onClick={() => {
            if (window.confirm('Remove this buyer? Their login stops working.'))
              update({remove: true});
          }}
        >
          Remove
        </button>
      </div>
      {msg && <p className="text-xs">{msg}</p>}
    </li>
  );
}

export function BuyersCard({uid, currency}: {uid: string; currency: string}) {
  const list = useLive(uid, 'users', 'buyerOf', toBuyer);
  const approvals = useLive(uid, 'orderApprovals', 'ownerUid', toApproval).filter(
    (a) => a.status === 'waiting',
  );
  const [f, setF] = useState({name: '', phone: '', limit: ''});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  async function add() {
    setBusy(true);
    setMsg('');
    try {
      await httpsCallable(fns, 'addBuyer')(f);
      setMsg(
        `Added. ${f.name.trim()} logs in with their own mobile number: Log in → “First time or forgot password”, and a code comes on WhatsApp.`,
      );
      setF({name: '', phone: '', limit: ''});
    } catch (e) {
      setMsg(errorMessage(e, 'Could not add the buyer. Try again.'));
    }
    setBusy(false);
  }
  return (
    <section id="buyers" className="panel scroll-mt-24 space-y-3">
      <div>
        <h2 className="panel-title">👥 Buyers</h2>
        <p className="text-sm text-ink/65">
          Give your staff their own login. They order at your prices, charged to your account, but
          do not see your balance or use your credit. Set a limit, and orders above it wait for your
          approval.
        </p>
      </div>
      {approvals.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold">{`Waiting for your approval (${approvals.length})`}</h3>
          <ul className="space-y-2">
            {approvals.map((a) => (
              <ApprovalRow key={a.id} a={a} currency={currency} />
            ))}
          </ul>
        </div>
      )}
      {list.length > 0 && (
        <ul className="divide-y divide-line">
          {list.map((b) => (
            <BuyerRow key={b.uid} b={b} currency={currency} />
          ))}
        </ul>
      )}
      {list.length < MAX_BUYERS && (
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
          <input
            className="inp"
            placeholder="Name"
            maxLength={80}
            value={f.name}
            onChange={(e) => setF({...f, name: e.target.value})}
          />
          <input
            className="inp"
            inputMode="tel"
            placeholder="Mobile number"
            value={f.phone}
            onChange={(e) => setF({...f, phone: e.target.value})}
          />
          <input
            className="inp sm:w-32"
            inputMode="decimal"
            placeholder={`Limit (${currency})`}
            value={f.limit}
            onChange={(e) => setF({...f, limit: e.target.value})}
          />
          <button
            type="button"
            className="btn"
            disabled={busy || f.name.trim().length < 2 || f.phone.trim().length < 8}
            onClick={add}
          >
            Add buyer
          </button>
        </div>
      )}
      {msg && <p className="text-sm">{msg}</p>}
    </section>
  );
}

/** What a buyer sees in My account: whose account it is, and their approvals. */
export function BuyerCard(props: {
  uid: string;
  businessName: string;
  limit: number | null;
  currency: string;
}) {
  const {uid, businessName, limit: max, currency} = props;
  const mine = useLive(uid, 'orderApprovals', 'buyerUid', toApproval);
  const label: Record<string, string> = {
    waiting: 'Waiting for approval',
    approved: 'Approved: place it at checkout',
    declined: 'Declined',
    used: 'Ordered',
  };
  return (
    <section className="panel space-y-2">
      <h2 className="panel-title">👥 Buyer account</h2>
      <p className="text-sm text-ink/70">
        {'You order for '}
        <span className="font-semibold" translate="no">
          {businessName || 'your business'}
        </span>
        {max == null
          ? ', at its prices.'
          : `, at its prices. Orders over ${currency}${max.toFixed(2)} need the owner's approval.`}
      </p>
      {mine.length > 0 && (
        <ul className="divide-y divide-line text-sm">
          {mine.slice(0, 10).map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 py-1.5">
              <span>{`${currency}${a.total.toFixed(2)}`}</span>
              <span className="text-xs text-ink/60">{label[a.status] || a.status}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
