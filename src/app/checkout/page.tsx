'use client';
import {useState, useEffect} from 'react';
import {httpsCallable} from 'firebase/functions';
import {db, fns, storage} from '@/lib/firebase';
import {doc, onSnapshot} from 'firebase/firestore';
import {ref as storageRef, uploadBytes} from 'firebase/storage';
import Link from 'next/link';
import {useStore} from '@/lib/store';
import {CTN} from '@/lib/pricing';
import {errorMessage, reportError} from '@/lib/errors';
import {
  SUBSTITUTE,
  type Substitute,
  checkOrder,
  deliveryDates,
  deliveryFee,
  feeConfig,
  slotList,
  slotProblem,
  slotsLeft,
} from '@/lib/delivery';
import {DeliveryNote, niceDate, useDelivery} from '../delivery-note';
import {TermsCheck} from '../terms-check';
import {track} from '@/lib/analytics';
import {ONLINE_BANKING, QR_NAME} from '@/lib/local';
import {linkPush} from '@/lib/push';
import {PushPrompt} from '../push-prompt';
import {config as loyaltyConfig, redeem, earnFor} from '@/lib/loyalty';
import {codAllowed} from '@/lib/pay-guard';
import {ApprovalBox, coveringApproval, useApprovals} from './approval';
const M = {
  standard: 'STANDARD DELIVERY',
  urgent: 'URGENT DELIVERY',
  pickup: 'SELF PICKUP',
} as const;
const SAVED_KEYS = [
  'name',
  'phone',
  'company',
  'address',
  'city',
  'state',
  'postcode',
  'collector',
  'collectorPhone',
  'vehicle',
  'instructions',
];

/** A request id when the browser has no crypto.randomUUID. */
function randomId() {
  return (
    Date.now().toString(36) +
    '-' +
    Math.random().toString(36).slice(2) +
    '-' +
    Math.random().toString(36).slice(2)
  );
}

export default function Checkout() {
  const {
    lines: cartLines,
    settings,
    clear,
    offerDiscount,
    credit,
    points,
    buyer,
    user,
  } = useStore();
  // A buyer's approvals from the business owner (functions/buyers.js).
  const approvals = useApprovals(buyer ? user?.uid || '' : '');
  // Loyalty points: used unless unticked (Admin → Settings → Loyalty points).
  const lcfg = loyaltyConfig(settings);
  const [usePts, setUsePts] = useState(true);
  // Account credit (credit notes and payments beyond the bills): used unless unticked.
  const [useCred, setUseCred] = useState(true);
  const [m, setM] = useState<keyof typeof M>('standard');
  const [f, setF] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [agree, setAgree] = useState(false);
  // Voucher code: checked with checkVoucher, applied again by createOrder.
  const [vCode, setVCode] = useState('');
  const [voucher, setVoucher] = useState<null | {
    code: string;
    amount: number;
    label: string;
    forTotal: number;
  }>(null);
  const [vMsg, setVMsg] = useState('');
  const [vBusy, setVBusy] = useState(false);
  const [hasSaved, setHasSaved] = useState(false);
  const [remember, setRemember] = useState(true);
  // Placed order, shown on the confirmation screen (no WhatsApp step: the
  // order is saved here and the ERP picks it up as a Sales Order WEB-…).
  const [done, setDone] = useState<null | {
    orderId: string;
    ref: string;
    /** One per product: its cartons and pieces together, as the server priced them. */
    lines: {name: string; qtyText: string; amount: number}[];
    total: number;
    discount?: {code: string; amount: number; label: string} | null;
    fee?: {amount: number; zone?: string; free?: boolean} | null;
    offers: {id: string; name: string; label: string; amount: number}[];
    /** Loyalty points used, and what they took off. */
    points?: {used: number; value: number} | null;
    /** Paid from account credit, and what is left to pay. */
    creditApplied?: number;
    toPay?: number;
    note?: string;
    currency: string;
    method: string;
    when: string;
    address: string;
  }>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('fh-customer-details');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          setF((prev) => ({...parsed, ...prev}));
          if (parsed.name || parsed.phone) setHasSaved(true);
        }
      }
    } catch {}
  }, []);

  const set =
    (k: string) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setF((prev) => ({...prev, [k]: e.target.value}));
  const clearSaved = () => {
    try {
      localStorage.removeItem('fh-customer-details');
    } catch {}
    setF({});
    setHasSaved(false);
  };

  const lines = cartLines.map((l) => ({
    sku: l.product.sku,
    name: l.product.name,
    unit: l.unit === CTN ? 'CTN' : l.product.unit,
    qty: l.qty,
    price: l.price,
  }));
  const total = lines.reduce((sum, line) => sum + line.qty * line.price, 0);
  // Shop offers (mix and match, quantity steps) come off first; a voucher
  // then counts on what is left (createOrder does the same).
  const afterOffers = Math.max(0, Math.round((total - offerDiscount.amount) * 100) / 100);
  // A voucher counts only for the cart value it was checked on.
  const applied = voucher && Math.abs(voucher.forTotal - afterOffers) < 0.005 ? voucher : null;
  // Delivery fee by postcode area, free above an amount (Admin → Settings → Delivery).
  const fee = deliveryFee(feeConfig(settings), {
    method: M[m],
    goods: afterOffers,
    postcode: f.postcode || '',
  });
  const goodsToPay = Math.max(0, afterOffers - (applied?.amount || 0));
  // Points come off the goods (up to the share set in Admin); createOrder works it out again.
  const canPoints = lcfg.enabled && !!points && points.usable >= Math.max(1, lcfg.minRedeem);
  const ptsUse =
    canPoints && usePts && points ? redeem(lcfg, {balance: points.usable}, goodsToPay) : null;
  const ptsValue = ptsUse && ptsUse.points > 0 ? ptsUse.value : 0;
  const toPay = Math.round((goodsToPay - ptsValue + fee.fee) * 100) / 100;
  // Over the buyer's limit: the owner's approval first (createOrder checks it again).
  const overLimit = !!buyer && buyer.limit != null && toPay > buyer.limit;
  const approval = overLimit ? coveringApproval(approvals, toPay) : null;
  const needsAsk = overLimit && !approval;
  // What this order earns once delivered (goods paid for, not points or delivery).
  const willEarn =
    lcfg.enabled && points ? earnFor(lcfg, {total: toPay, deliveryFee: {amount: fee.fee}}) : 0;
  // Account credit comes off last; the server works it out again.
  const creditUse =
    useCred && credit && credit.usable > 0
      ? Math.round(Math.min(credit.usable, toPay) * 100) / 100
      : 0;
  const payNow = Math.max(0, Math.round((toPay - creditUse) * 100) / 100);
  const allCredit = creditUse > 0 && payNow === 0;
  // Delivery times for Standard delivery, with the places left on the chosen day.
  const slotDefs = slotList(settings);
  const [slot, setSlot] = useState('');
  const [taken, setTaken] = useState<{date: string; counts: Record<string, number>}>({
    date: '',
    counts: {},
  });
  const slotDate = m === 'standard' && slotDefs.length ? f.date || '' : '';
  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(slotDate)) return;
    return onSnapshot(
      doc(db, 'deliverySlots', slotDate),
      (snap) => setTaken({date: slotDate, counts: (snap.exists() && snap.data().counts) || {}}),
      () => setTaken({date: slotDate, counts: {}}),
    );
  }, [slotDate]);
  const slots = slotsLeft(slotDefs, taken.date === slotDate ? taken.counts : {});
  // If an item is out of stock: one choice for the order, changeable per item.
  const [subAll, setSubAll] = useState<Substitute>('call');
  const [subOne, setSubOne] = useState<Record<string, Substitute>>({});
  const [subOpen, setSubOpen] = useState(false);
  const productIds = [...new Set(cartLines.map((l) => l.product.id))];
  async function applyVoucher() {
    setVMsg('');
    setVBusy(true);
    try {
      const r = await httpsCallable<unknown, {code: string; amount: number; label: string}>(
        fns,
        'checkVoucher',
      )({code: vCode, subtotal: afterOffers, phone: f.phone || ''});
      setVoucher({...r.data, forTotal: afterOffers});
    } catch (e) {
      setVoucher(null);
      setVMsg(errorMessage(e, 'Could not check the voucher. Try again.'));
    } finally {
      setVBusy(false);
    }
  }
  const dl = useDelivery();
  // Payment: cash on delivery, or the country’s QR payment (DuitNow QR in Malaysia) with the reference and an optional receipt photo.
  const [pay, setPay] = useState<'cod' | 'qr' | 'online'>('cod');
  const [payRef, setPayRef] = useState('');
  const [receipt, setReceipt] = useState<File | null>(null);
  // Online banking (Billplz, FPX) only for Malaysian shops that set it up.
  const onlinePay = !!settings.onlinePay && ONLINE_BANKING;
  // Cash on delivery only while the ERP account allows it; otherwise pay now.
  const codCheck = codAllowed(
    credit?.account ?? null,
    Math.max(0, toPay - creditUse),
    settings.currency,
  );
  const payChoice = !codCheck.ok && pay === 'cod' ? (onlinePay ? 'online' : 'qr') : pay;
  const dates = dl.cfg.days.length ? deliveryDates(dl.cfg, dl.today, dl.hour, 12) : [];
  const F = (k: string, l: string, type = 'text', req = false) => (
    <div key={k}>
      <label className="lbl">
        {l}
        {req && ' *'}
      </label>
      <input type={type} className="inp" value={f[k] || ''} onChange={set(k)} />
    </div>
  );

  async function submit() {
    const need = [
      'name',
      'phone',
      ...(m === 'pickup'
        ? ['date', 'time', 'collector']
        : [
            'address',
            'city',
            'state',
            'postcode',
            ...(m === 'urgent' ? ['date', 'time', 'reason'] : ['date']),
          ]),
    ];
    const miss = need.filter((k) => !f[k]?.trim());
    if (miss.length || !lines.length) {
      setErr('Fill in all fields marked *.');
      return;
    }
    // The same delivery rules checkout checks (minimum order, delivery days).
    const rule = checkOrder(dl.cfg, {
      method: m,
      total,
      date: f.date,
      today: dl.today,
      hour: dl.hour,
      currency: settings.currency,
    });
    const timeRule = slotProblem(slots, M[m], slot);
    if (rule || fee.error || timeRule) {
      setErr(rule || fee.error || timeRule);
      return;
    }
    if (payChoice === 'qr' && !allCredit && payRef.trim().length < 4) {
      setErr('Enter the payment reference from your banking app (at least 4 characters).');
      return;
    }
    setBusy(true);
    setErr('');

    if (remember) {
      try {
        const toSave: Record<string, string> = {};
        SAVED_KEYS.forEach((k) => {
          if (f[k]) toSave[k] = f[k].trim();
        });
        localStorage.setItem('fh-customer-details', JSON.stringify(toSave));
      } catch {}
    }

    // The receipt photo goes up first; the order keeps where it is (staff can see it).
    let receiptPath = '';
    if (payChoice === 'qr' && !allCredit && receipt) {
      try {
        const ext = (receipt.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
        const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
          b.toString(16).padStart(2, '0'),
        ).join('');
        receiptPath = `receipts/${id}.${ext}`;
        await uploadBytes(storageRef(storage, receiptPath), receipt, {contentType: receipt.type});
      } catch (e) {
        reportError('checkout:receipt', e);
        receiptPath = '';
      }
    }
    const payload = {
      customer: {name: f.name.trim(), phone: f.phone.trim(), company: (f.company || '').trim()},
      method: M[m],
      delivery: m === 'standard' && slotDefs.length ? {...f, slot} : f,
      acceptTerms: true,
      substitutions: Object.fromEntries(productIds.map((id) => [id, subOne[id] || subAll])),
      ...(applied ? {voucher: applied.code} : {}),
      ...(creditUse > 0 ? {useCredit: true} : {}),
      ...(ptsValue > 0 ? {usePoints: true} : {}),
      ...(approval ? {approvalId: approval.id} : {}),
      payment: allCredit
        ? {method: 'cod'}
        : payChoice === 'qr'
          ? {method: 'qr', ref: payRef.trim(), ...(receiptPath ? {receiptPath} : {})}
          : payChoice === 'online'
            ? {method: 'online'}
            : {method: 'cod'},
      // Pieces and cartons by product, as createOrder expects.
      items: Object.fromEntries(
        cartLines.filter((l) => l.unit !== CTN).map((l) => [l.product.id, l.qty]),
      ),
      cartons: Object.fromEntries(
        cartLines.filter((l) => l.unit === CTN).map((l) => [l.product.id, l.qty]),
      ),
    };
    const fingerprint = JSON.stringify(payload);
    let requestId = '';
    try {
      const saved = JSON.parse(sessionStorage.getItem('fh-checkout-request') || 'null');
      requestId =
        saved?.fingerprint === fingerprint && typeof saved?.requestId === 'string'
          ? saved.requestId
          : '';
      if (!requestId) {
        requestId =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : randomId();
        sessionStorage.setItem('fh-checkout-request', JSON.stringify({fingerprint, requestId}));
      }
    } catch {
      requestId = randomId();
    }

    try {
      const createOrder = httpsCallable(fns, 'createOrder');
      const result = await createOrder({...payload, requestId});
      const verified = result.data as {
        orderId: string;
        lines: {sku: string; name: string; unit: string; qty: number; price: number}[];
        total: number;
        currency: string;
        discount?: {code: string; amount: number; label: string};
        offers?: {
          amount: number;
          applied: {id: string; name: string; label: string; amount: number}[];
        };
        paymentUrl?: string;
        paymentError?: string;
        deliveryFee?: {amount: number; zone?: string; free?: boolean};
        creditApplied?: number;
        toPay?: number;
        points?: {used: number; value: number};
      };
      // The server prices cartons and pieces as separate lines; show one per product.
      const bySku = new Map<string, {name: string; parts: string[]; amount: number}>();
      for (const l of [...verified.lines].sort((a, b) =>
        a.unit === 'CTN' && b.unit !== 'CTN' ? -1 : b.unit === 'CTN' && a.unit !== 'CTN' ? 1 : 0,
      )) {
        const g = bySku.get(l.sku) || {name: l.name, parts: [], amount: 0};
        g.parts.push(`${l.qty} ${l.unit}`);
        g.amount += l.qty * l.price;
        bySku.set(l.sku, g);
      }
      const verifiedLines = [...bySku.values()].map((g) => ({
        name: g.name,
        qtyText: g.parts.join(' + '),
        amount: g.amount,
      }));
      const address = m === 'pickup' ? '' : [f.address, f.city, f.state, f.postcode].join(', ');
      const slotLabel = slots.find((x) => x.id === slot)?.label;
      const when = [f.date, m === 'standard' && slotLabel ? slotLabel : f.time]
        .filter(Boolean)
        .join(' ');
      try {
        sessionStorage.removeItem('fh-checkout-request');
      } catch {}
      // Same number the ERP gives this order (stfm-sales shop-sync.js).
      const ref = 'WEB-' + String(verified.orderId).slice(0, 10).toUpperCase();
      // "Buy again" on the home page, also for guests (this browser only).
      try {
        // Track your order opens straight on this order on this device.
        localStorage.setItem('fh-track', JSON.stringify({ref, phone: f.phone || ''}));
        localStorage.setItem(
          'fh-last-order',
          JSON.stringify(cartLines.map((l) => ({sku: l.product.id, unit: l.unit, qty: l.qty}))),
        );
      } catch {}
      track('purchase', {
        transaction_id: ref,
        value: verified.total,
        currency: verified.currency || settings.currency,
      });
      clear();
      // Notifications already on here: this order's updates come too.
      linkPush({orderId: verified.orderId});
      setDone({
        orderId: verified.orderId,
        ref,
        lines: verifiedLines,
        total: verified.total,
        discount: verified.discount || null,
        fee: verified.deliveryFee || null,
        offers: verified.offers?.applied || [],
        currency: verified.currency || settings.currency,
        method: M[m],
        when,
        address,
        note: verified.paymentError || '',
        points: verified.points || null,
        ...(verified.creditApplied
          ? {creditApplied: verified.creditApplied, toPay: verified.toPay || 0}
          : {}),
      });
      // Online payment: on to Billplz to pay (they come back to /pay).
      if (verified.paymentUrl) {
        window.location.assign(verified.paymentUrl);
        return;
      }
      window.scrollTo(0, 0);
    } catch (caught) {
      const e = caught as {code?: unknown; message?: string} | null;
      const code = String(e?.code || '');
      // Reasons the server gives (stock, price, limits, missing details) are
      // shown as they are; anything else shows its code so it can be traced.
      const shown = [
        'functions/failed-precondition',
        'functions/invalid-argument',
        'functions/resource-exhausted',
        'functions/permission-denied',
        'functions/unauthenticated',
      ];
      if (shown.includes(code) && e?.message) setErr(e.message);
      else if (code === 'functions/unavailable' || code === 'functions/deadline-exceeded' || !code)
        setErr('Could not reach the server. Check your connection and try again.');
      else
        setErr(
          `Could not save the order (${code.replace('functions/', '')}). Please try again or contact us.`,
        );
      console.error('[checkout]', code, e?.message);
      setBusy(false);
    }
  }

  if (done)
    return (
      <div className="max-w-xl space-y-4">
        <div className="rounded-xl border border-line bg-white p-6 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-brine text-2xl text-white">
            ✓
          </div>
          <h1 className="text-2xl font-bold">Order placed</h1>
          <p className="mt-1 text-ink/70">
            Thank you! We have received your order and will prepare it.
          </p>
          <p className="mt-3 inline-block rounded-md bg-frost px-3 py-1 font-mono text-lg font-bold">
            {done.ref}
          </p>
          <p className="mt-1 text-xs text-ink/60">Your order number — quote it if you call us.</p>
          <a
            href={`/track?ref=${encodeURIComponent(done.ref)}`}
            className="btn-alt mt-3 inline-block"
          >
            📦 Track this order
          </a>
          <PushPrompt
            link={{orderId: done.orderId}}
            label="🔔 Notify me about this order"
            className="mt-4 text-left"
          />
        </div>
        <div className="rounded-xl border border-line bg-white p-4 text-sm shadow-sm">
          <p className="font-semibold">
            {done.method}
            {done.when && <> · {done.when}</>}
          </p>
          {done.address && <p className="text-ink/70">{done.address}</p>}
          <ul className="mt-3 divide-y divide-line">
            {done.lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-3 py-2">
                <span>
                  {l.name} <span className="text-ink/60">× {l.qtyText}</span>
                </span>
                <span className="font-medium">
                  {done.currency}
                  {l.amount.toFixed(2)}
                </span>
              </li>
            ))}
          </ul>
          {done.offers.map((o) => (
            <p
              key={o.id}
              className="mt-3 flex justify-between border-t border-line pt-3 text-green-700"
            >
              <span>{`🎁 ${o.name} (${o.label})`}</span>
              <span>
                −{done.currency}
                {o.amount.toFixed(2)}
              </span>
            </p>
          ))}
          {done.discount && (
            <p className="mt-3 flex justify-between border-t border-line pt-3 text-green-700">
              <span>{`Voucher ${done.discount.code} (${done.discount.label})`}</span>
              <span>
                −{done.currency}
                {done.discount.amount.toFixed(2)}
              </span>
            </p>
          )}
          {done.points && (
            <p className="mt-3 flex justify-between border-t border-line pt-3 text-green-700">
              <span>{`⭐ ${done.points.used} points`}</span>
              <span>{`−${done.currency}${done.points.value.toFixed(2)}`}</span>
            </p>
          )}
          {done.fee && (
            <p className="mt-3 flex justify-between border-t border-line pt-3">
              <span>{`🚚 Delivery${done.fee.zone ? ` (${done.fee.zone})` : ''}`}</span>
              <span>
                {done.fee.free
                  ? 'Free'
                  : `${done.currency}${Number(done.fee.amount || 0).toFixed(2)}`}
              </span>
            </p>
          )}
          <p className="mt-3 flex justify-between border-t border-line pt-3 text-base font-bold">
            <span>Total</span>
            <span>
              {done.currency}
              {done.total.toFixed(2)}
            </span>
          </p>
          {!!done.creditApplied && (
            <>
              <p className="mt-1 flex justify-between text-green-700">
                <span>💳 Paid from your account credit</span>
                <span>{`−${done.currency}${done.creditApplied.toFixed(2)}`}</span>
              </p>
              <p className="mt-1 flex justify-between font-bold">
                <span>Left to pay</span>
                <span>{`${done.currency}${(done.toPay || 0).toFixed(2)}`}</span>
              </p>
            </>
          )}
        </div>
        {done.method === M.urgent && (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            ⚡ Urgent delivery requested. We will send you the charge on WhatsApp to agree before we
            send it.
          </p>
        )}
        {done.note && (
          <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            {done.note}
          </p>
        )}
        <p className="text-sm text-ink/70">
          We will contact you on your phone number if anything changes. Payment on delivery or
          pickup.
        </p>
        <Link href="/" className="btn block w-full text-center">
          Continue shopping
        </Link>
      </div>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Checkout</h1>
        {hasSaved && (
          <span className="flex items-center gap-2 text-xs text-brine bg-brine/10 px-2.5 py-1 rounded-full font-medium">
            ✓ Details pre-filled
            <button
              type="button"
              onClick={clearSaved}
              className="text-ink/50 hover:text-ink underline ml-1"
            >
              Clear
            </button>
          </span>
        )}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-4">
          <section className="panel space-y-3">
            <h2 className="panel-title">
              <Step n={1} /> Your details
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {F('name', 'Customer name', 'text', true)}
              {F('phone', 'Phone number', 'tel', true)}
            </div>
            {F('company', 'Company name')}
          </section>

          <section className="panel space-y-3">
            <h2 className="panel-title">
              <Step n={2} /> Delivery
            </h2>
            <div>
              <span className="lbl">Delivery method *</span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['standard', '🚚 Standard'],
                    ['urgent', '⚡ Urgent'],
                    ['pickup', '📦 Pickup'],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setM(k)}
                    className={
                      'rounded-lg border px-2 py-2.5 text-sm font-semibold transition-colors ' +
                      (m === k
                        ? 'border-brine bg-brine/10 text-brine ring-1 ring-brine'
                        : 'border-line bg-white hover:border-brine/40')
                    }
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>

            {m === 'urgent' && (
              <>
                <p className="rounded bg-label px-3 py-2 text-sm font-bold text-white">
                  URGENT ORDER
                </p>
                <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  Urgent orders go by rented transport and cost extra. We send you the charge on
                  WhatsApp, and nothing is sent until you agree. If you say no, the order comes on
                  the normal delivery day with no extra charge.
                </p>
              </>
            )}
            {m !== 'pickup' && (
              <>
                {F('address', 'Address', 'text', true)}
                <div className="grid gap-3 sm:grid-cols-3">
                  {F('city', 'City', 'text', true)}
                  {F('state', 'State', 'text', true)}
                  {F('postcode', 'Postcode', 'text', true)}
                </div>
              </>
            )}
            {m === 'standard' &&
              (dates.length ? (
                <div>
                  <label className="lbl">Delivery date *</label>
                  <select className="inp" value={f.date || ''} onChange={set('date')}>
                    <option value="">Choose…</option>
                    {dates.map((d) => (
                      <option key={d} value={d}>
                        {niceDate(d)}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                F('date', 'Delivery date', 'date', true)
              ))}
            {m === 'standard' && slotDefs.length > 0 && (
              <div>
                <span className="lbl">Delivery time *</span>
                {!f.date ? (
                  <p className="text-sm text-ink/60">Choose the day first.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {slots.map((x) => (
                      <button
                        key={x.id}
                        type="button"
                        disabled={x.full}
                        onClick={() => setSlot(x.id)}
                        className={
                          'rounded-lg border px-2 py-2 text-sm font-semibold transition-colors ' +
                          (x.full
                            ? 'cursor-not-allowed border-line bg-frost text-ink/40 line-through'
                            : slot === x.id
                              ? 'border-brine bg-brine/10 text-brine ring-1 ring-brine'
                              : 'border-line bg-white hover:border-brine/40')
                        }
                      >
                        {x.label}
                        <span className="block text-xs opacity-80">
                          {x.full ? 'Full' : x.left <= 3 ? `${x.left} left` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {m !== 'pickup' && <DeliveryNote total={total} postcode={f.postcode || ''} />}
            {m === 'urgent' && (
              <>
                {F('date', 'Required date', 'date', true)}
                {F('time', 'Required time', 'time', true)}
                {F('reason', 'Urgent reason', 'text', true)}
              </>
            )}
            {m === 'pickup' && (
              <>
                {F('date', 'Pickup date', 'date', true)}
                {F('time', 'Pickup time', 'time', true)}
                {F('collector', 'Collector name', 'text', true)}
                {F('collectorPhone', 'Collector phone', 'tel')}
                {F('vehicle', 'Vehicle number')}
              </>
            )}
            {m !== 'pickup' && F('instructions', 'Delivery instructions')}
            {F('notes', 'Order notes')}
            <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-ink/70">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="rounded text-brine"
              />
              Save my contact & delivery details on this device for future orders
            </label>
          </section>

          <section className="panel space-y-2 text-sm">
            <h2 className="panel-title">
              <Step n={3} />
              <label htmlFor="sub-all">If an item is out of stock</label>
            </h2>
            <select
              id="sub-all"
              className="inp"
              value={subAll}
              onChange={(e) => setSubAll(e.target.value as Substitute)}
            >
              {(Object.entries(SUBSTITUTE) as [Substitute, string][]).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            {productIds.length > 1 && (
              <button
                type="button"
                className="text-xs text-brine underline"
                onClick={() => setSubOpen(!subOpen)}
              >
                {subOpen ? 'Hide items' : 'Choose for each item'}
              </button>
            )}
            {subOpen &&
              productIds.length > 1 &&
              productIds.map((id) => {
                const p = cartLines.find((l) => l.product.id === id)?.product;
                return (
                  <div key={id} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 flex-1 truncate">{p?.name || id}</span>
                    <select
                      className="inp w-auto"
                      aria-label={`If ${p?.name || id} is out of stock`}
                      value={subOne[id] || subAll}
                      onChange={(e) => setSubOne({...subOne, [id]: e.target.value as Substitute})}
                    >
                      {(Object.entries(SUBSTITUTE) as [Substitute, string][]).map(([k, l]) => (
                        <option key={k} value={k}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
          </section>

          <section className="panel space-y-3">
            <h2 className="panel-title">
              <Step n={4} /> Payment
            </h2>
            {canPoints && points && (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-brine"
                  checked={usePts}
                  onChange={(e) => setUsePts(e.target.checked)}
                />
                <span>
                  <span className="font-semibold">Use my points</span>
                  <span className="block text-ink/65">
                    {ptsUse && ptsUse.points > 0
                      ? `${ptsUse.points} of ${points.usable} points = ${settings.currency}${ptsUse.value.toFixed(2)} off`
                      : `${points.usable} points`}
                  </span>
                </span>
              </label>
            )}
            {credit && credit.usable > 0 && (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-brine/30 bg-brine/5 p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-brine"
                  checked={useCred}
                  onChange={(e) => setUseCred(e.target.checked)}
                />
                <span>
                  <span className="font-semibold">Use my account credit</span>
                  <span className="block text-ink/65">
                    {`${settings.currency}${credit.usable.toFixed(2)} available`}
                  </span>
                </span>
              </label>
            )}
            {allCredit ? (
              <p className="rounded-xl border border-line bg-white p-3 text-sm text-green-700">
                Paid in full from your account credit: nothing to pay.
              </p>
            ) : (
              <>
                {!codCheck.ok && (
                  <p
                    role="alert"
                    className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
                  >
                    {codCheck.message}
                  </p>
                )}
                <div
                  className={
                    'grid gap-2 ' +
                    ((onlinePay ? 1 : 0) + (codCheck.ok ? 1 : 0) === 2
                      ? 'grid-cols-3'
                      : (onlinePay ? 1 : 0) + (codCheck.ok ? 1 : 0) === 1
                        ? 'grid-cols-2'
                        : 'grid-cols-1')
                  }
                >
                  {(
                    [
                      ...(codCheck.ok
                        ? ([
                            [
                              'cod',
                              m === 'pickup' ? '💵 Pay when you collect' : '💵 Cash on delivery',
                            ],
                          ] as const)
                        : []),
                      ['qr', `📱 ${QR_NAME}`],
                      ...(onlinePay ? ([['online', '🏦 Online banking (FPX)']] as const) : []),
                    ] as const
                  ).map(([k, l]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setPay(k)}
                      className={
                        'rounded-lg border px-2 py-2.5 text-sm font-semibold transition-colors ' +
                        (payChoice === k
                          ? 'border-brine bg-brine/10 text-brine ring-1 ring-brine'
                          : 'border-line bg-white hover:border-brine/40')
                      }
                    >
                      {l}
                    </button>
                  ))}
                </div>
                {payChoice === 'online' && (
                  <p className="rounded-xl border border-line bg-white p-3 text-sm text-ink/70">
                    After you place the order you go to Billplz to pay with your bank (FPX), card or
                    e-wallet. We confirm the payment automatically.
                  </p>
                )}
                {payChoice === 'qr' && (
                  <div className="space-y-3 rounded-xl border border-line bg-white p-4 text-sm">
                    {settings.qrImageUrl ? (
                      <>
                        <p>
                          {`Scan the QR with your banking app and pay ${settings.currency}${payNow.toFixed(2)}, then enter the reference below.`}
                        </p>
                        <img
                          src={settings.qrImageUrl}
                          alt={QR_NAME}
                          className="mx-auto h-56 w-56 rounded-lg border border-line object-contain"
                        />
                      </>
                    ) : (
                      <p>
                        {`Pay ${settings.currency}${payNow.toFixed(2)} by bank transfer to the account below, then enter the reference.`}
                      </p>
                    )}
                    {(settings.bankName || settings.bankAccount) && (
                      <p className="rounded bg-frost p-2" translate="no">
                        {[settings.bankName, settings.accountName, settings.bankAccount]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    <div>
                      <label className="lbl">Payment reference *</label>
                      <input
                        className="inp"
                        value={payRef}
                        maxLength={60}
                        onChange={(e) => setPayRef(e.target.value)}
                        placeholder="e.g. 202611221234567"
                      />
                    </div>
                    <div>
                      <label className="lbl">Receipt photo (optional)</label>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          setReceipt(file && file.size < 5 * 1024 * 1024 ? file : null);
                        }}
                      />
                    </div>
                    <p className="text-xs text-ink/60">
                      We check your payment and confirm your order.
                    </p>
                  </div>
                )}
              </>
            )}
          </section>
        </div>

        <aside className="panel space-y-3 lg:sticky lg:top-24">
          <h2 className="panel-title mb-1">Order summary</h2>
          <ul className="max-h-72 divide-y divide-line overflow-y-auto text-sm">
            {cartLines.map((l) => (
              <li key={`${l.product.id}-${l.unit}`} className="flex items-center gap-2.5 py-2">
                <span className="h-10 w-10 shrink-0 overflow-hidden rounded-md border border-line bg-frost/50">
                  {l.product.imageUrl && (
                    <img
                      src={l.product.imageUrl}
                      alt=""
                      className="h-full w-full object-contain p-0.5"
                    />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 leading-tight">{l.product.name}</span>
                  <span className="text-xs text-ink/55">
                    {`${l.qty} × ${settings.currency}${l.price.toFixed(2)} / ${l.unit === CTN ? 'CTN' : l.product.unit}`}
                  </span>
                </span>
                <span className="whitespace-nowrap font-semibold">
                  {`${settings.currency}${(l.qty * l.price).toFixed(2)}`}
                </span>
              </li>
            ))}
          </ul>
          <dl className="space-y-1.5 border-t border-line pt-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-ink/65">Goods</dt>
              <dd>{`${settings.currency}${total.toFixed(2)}`}</dd>
            </div>
            {offerDiscount.applied.map((o) => (
              <div key={o.id} className="flex justify-between gap-3 text-green-700">
                <dt>{`${o.name} (${o.label})`}</dt>
                <dd className="whitespace-nowrap">{`−${settings.currency}${o.amount.toFixed(2)}`}</dd>
              </div>
            ))}
          </dl>
          <div className="space-y-2">
            <div className="flex gap-2">
              <input
                className="inp min-w-0 flex-1 font-mono uppercase"
                placeholder="Voucher code"
                value={vCode}
                onChange={(e) => setVCode(e.target.value)}
              />
              <button className="btn-alt" disabled={vBusy || !vCode.trim()} onClick={applyVoucher}>
                {vBusy ? 'Checking…' : 'Apply'}
              </button>
            </div>
            {vMsg && <p className="text-sm text-red-700">{vMsg}</p>}
            {voucher && !applied && (
              <p className="text-sm text-amber-800">Your cart changed: press Apply again.</p>
            )}
            {applied && (
              <p className="flex justify-between text-sm text-green-700">
                <span>{`Voucher ${applied.code} (${applied.label})`}</span>
                <span>
                  −{settings.currency}
                  {applied.amount.toFixed(2)}
                </span>
              </p>
            )}
          </div>
          {ptsValue > 0 && ptsUse && (
            <p className="flex justify-between text-sm text-green-700">
              <span>{`⭐ ${ptsUse.points} points`}</span>
              <span>{`−${settings.currency}${ptsValue.toFixed(2)}`}</span>
            </p>
          )}
          {m !== 'pickup' && (fee.base > 0 || fee.error) && (
            <p
              className={
                'flex justify-between text-sm ' + (fee.error ? 'text-red-700' : 'text-ink/80')
              }
            >
              {fee.error ? (
                <span>{fee.error}</span>
              ) : (
                <>
                  <span className="text-ink/65">{`Delivery${fee.zone ? ` (${fee.zone})` : ''}`}</span>
                  <span>{fee.free ? 'Free' : `${settings.currency}${fee.fee.toFixed(2)}`}</span>
                </>
              )}
            </p>
          )}
          <p className="flex items-baseline justify-between border-t border-line pt-3 text-lg font-bold">
            <span>Estimated total</span>
            <span>
              {settings.currency}
              {toPay.toFixed(2)}
            </span>
          </p>
          {creditUse > 0 && (
            <>
              <p className="flex justify-between text-sm text-green-700">
                <span>💳 Account credit</span>
                <span>{`−${settings.currency}${creditUse.toFixed(2)}`}</span>
              </p>
              <p className="flex items-baseline justify-between text-base font-bold">
                <span>To pay</span>
                <span>{`${settings.currency}${payNow.toFixed(2)}`}</span>
              </p>
            </>
          )}
          {willEarn > 0 && (
            <p className="text-sm text-amber-800">{`⭐ You earn ${willEarn} points when it is delivered`}</p>
          )}
          <TermsCheck checked={agree} onChange={setAgree} />
          {err && (
            <p
              role="alert"
              className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-label"
            >
              {err}
            </p>
          )}
          {overLimit && buyer && (
            <ApprovalBox
              limit={buyer.limit ?? 0}
              businessName={buyer.businessName}
              currency={settings.currency}
              total={toPay}
              approvals={approvals}
              lines={cartLines.map((l) => ({sku: l.product.id, unit: l.unit, qty: l.qty}))}
            />
          )}
          {approval && (
            <p className="text-sm font-medium text-brine">✓ Approved by the business owner</p>
          )}
          <button
            className="btn w-full py-3 text-base"
            disabled={busy || !agree || needsAsk}
            onClick={submit}
          >
            {busy ? 'Placing order…' : 'Place order'}
          </button>
        </aside>
      </div>
    </div>
  );
}

/** The number in front of a checkout section's title. */
function Step({n}: {n: number}) {
  return (
    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brine text-xs font-bold text-white">
      {n}
    </span>
  );
}
