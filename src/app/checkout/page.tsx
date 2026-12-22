'use client';
import {useState, useEffect} from 'react';
import {httpsCallable} from 'firebase/functions';
import {fns, storage} from '@/lib/firebase';
import {ref as storageRef, uploadBytes} from 'firebase/storage';
import Link from 'next/link';
import {useStore} from '@/lib/store';
import {CTN} from '@/lib/pricing';
import {errorMessage, reportError} from '@/lib/errors';
import {checkOrder, deliveryDates} from '@/lib/delivery';
import {DeliveryNote, niceDate, useDelivery} from '../delivery-note';
import {TermsCheck} from '../terms-check';
import {track} from '@/lib/analytics';
import {ONLINE_BANKING, QR_NAME} from '@/lib/local';
import {linkPush} from '@/lib/push';
import {PushPrompt} from '../push-prompt';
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

export default function Checkout() {
  const {lines: cartLines, settings, clear, offerDiscount} = useStore();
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
    offers: {id: string; name: string; label: string; amount: number}[];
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
  const toPay = Math.max(0, afterOffers - (applied?.amount || 0));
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
    if (rule) {
      setErr(rule);
      return;
    }
    if (pay === 'qr' && payRef.trim().length < 4) {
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
    if (pay === 'qr' && receipt) {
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
      delivery: f,
      acceptTerms: true,
      ...(applied ? {voucher: applied.code} : {}),
      payment:
        pay === 'qr'
          ? {method: 'qr', ref: payRef.trim(), ...(receiptPath ? {receiptPath} : {})}
          : pay === 'online'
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
            : Date.now().toString(36) +
              '-' +
              Math.random().toString(36).slice(2) +
              '-' +
              Math.random().toString(36).slice(2);
        sessionStorage.setItem('fh-checkout-request', JSON.stringify({fingerprint, requestId}));
      }
    } catch {
      requestId =
        Date.now().toString(36) +
        '-' +
        Math.random().toString(36).slice(2) +
        '-' +
        Math.random().toString(36).slice(2);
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
      const when = [f.date, f.time].filter(Boolean).join(' ');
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
        offers: verified.offers?.applied || [],
        currency: verified.currency || settings.currency,
        method: M[m],
        when,
        address,
        note: verified.paymentError || '',
      });
      // Online payment: on to Billplz to pay (they come back to /pay).
      if (verified.paymentUrl) {
        window.location.href = verified.paymentUrl;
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
          <p className="mt-3 flex justify-between border-t border-line pt-3 text-base font-bold">
            <span>Total</span>
            <span>
              {done.currency}
              {done.total.toFixed(2)}
            </span>
          </p>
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
    <div className="max-w-xl space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Checkout</h1>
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

      {F('name', 'Customer name', 'text', true)}
      {F('phone', 'Phone number', 'tel', true)}
      {F('company', 'Company name')}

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
                'rounded-md border px-2 py-2 text-sm ' +
                (m === k ? 'border-ink bg-ink text-white' : 'border-line bg-white')
              }
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {m === 'urgent' && (
        <>
          <p className="rounded bg-label px-3 py-2 text-sm font-bold text-white">URGENT ORDER</p>
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Urgent orders go by rented transport and cost extra. We send you the charge on WhatsApp,
            and nothing is sent until you agree. If you say no, the order comes on the normal
            delivery day with no extra charge.
          </p>
        </>
      )}
      {m !== 'pickup' && (
        <>
          {F('address', 'Address', 'text', true)}
          {F('city', 'City', 'text', true)}
          {F('state', 'State', 'text', true)}
          {F('postcode', 'Postcode', 'text', true)}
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
      {m !== 'pickup' && <DeliveryNote total={total} />}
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

      <label className="flex items-center gap-2 text-xs text-ink/70 cursor-pointer pt-1">
        <input
          type="checkbox"
          checked={remember}
          onChange={(e) => setRemember(e.target.checked)}
          className="rounded text-brine"
        />
        Save my contact & delivery details on this device for future orders
      </label>

      {err && (
        <p role="alert" className="text-sm text-label font-medium">
          {err}
        </p>
      )}
      <div className="space-y-2">
        <span className="lbl">Payment *</span>
        <div className={'grid gap-2 ' + (onlinePay ? 'grid-cols-3' : 'grid-cols-2')}>
          {(
            [
              ['cod', m === 'pickup' ? '💵 Pay when you collect' : '💵 Cash on delivery'],
              ['qr', `📱 ${QR_NAME}`],
              ...(onlinePay ? ([['online', '🏦 Online banking (FPX)']] as const) : []),
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => setPay(k)}
              className={
                'rounded-md border px-2 py-2 text-sm ' +
                (pay === k ? 'border-ink bg-ink text-white' : 'border-line bg-white')
              }
            >
              {l}
            </button>
          ))}
        </div>
        {pay === 'online' && (
          <p className="rounded-xl border border-line bg-white p-3 text-sm text-ink/70">
            After you place the order you go to Billplz to pay with your bank (FPX), card or
            e-wallet. We confirm the payment automatically.
          </p>
        )}
        {pay === 'qr' && (
          <div className="space-y-3 rounded-xl border border-line bg-white p-4 text-sm">
            {settings.qrImageUrl ? (
              <>
                <p>
                  {`Scan the QR with your banking app and pay ${settings.currency}${toPay.toFixed(2)}, then enter the reference below.`}
                </p>
                <img
                  src={settings.qrImageUrl}
                  alt={QR_NAME}
                  className="mx-auto h-56 w-56 rounded-lg border border-line object-contain"
                />
              </>
            ) : (
              <p>
                {`Pay ${settings.currency}${toPay.toFixed(2)} by bank transfer to the account below, then enter the reference.`}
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
            <p className="text-xs text-ink/60">We check your payment and confirm your order.</p>
          </div>
        )}
      </div>
      {offerDiscount.applied.length > 0 && (
        <div className="space-y-1 rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          {offerDiscount.applied.map((o) => (
            <p key={o.id} className="flex justify-between">
              <span>{`🎁 ${o.name} (${o.label})`}</span>
              <span>
                −{settings.currency}
                {o.amount.toFixed(2)}
              </span>
            </p>
          ))}
        </div>
      )}
      <div className="space-y-2 rounded-xl border border-line bg-white p-3">
        <div className="flex gap-2">
          <input
            className="inp flex-1 font-mono uppercase"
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
      <p className="text-lg font-bold">
        Estimated total {settings.currency}
        {toPay.toFixed(2)}
      </p>
      <TermsCheck checked={agree} onChange={setAgree} />
      <button className="btn w-full" disabled={busy || !agree} onClick={submit}>
        {busy ? 'Placing order…' : 'Place order'}
      </button>
    </div>
  );
}
