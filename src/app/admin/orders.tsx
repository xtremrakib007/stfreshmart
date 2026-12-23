'use client';
import {canMoveOrder} from '@/lib/staff-roles';
import {useState} from 'react';
import {httpsCallable} from 'firebase/functions';
import {fns, storage} from '@/lib/firebase';
import {getDownloadURL, ref as storageRef} from 'firebase/storage';
import {useStore} from '@/lib/store';
import {LOC} from '@/lib/country';
import {QR_NAME} from '@/lib/local';
import {SUBSTITUTE} from '@/lib/delivery';
import {errorMessage, reportError} from '@/lib/errors';
import type {Order, OrderItem} from '@/lib/types';

/** A customer's QR payment receipt (staff only, storage.rules receipts/). */
async function openReceipt(path: string) {
  const w = window.open('', '_blank');
  try {
    const url = await getDownloadURL(storageRef(storage, path));
    if (w) w.location.href = url;
    else window.open(url, '_blank');
  } catch (e) {
    w?.close();
    reportError('admin:orders:receipt', e);
    alert('Could not open the receipt.');
  }
}

// Urgent delivery quote, as the ERP's ⚡ Urgent deliveries page moves it.
const URGENT_STATE: Record<string, string> = {
  requested: 'Waiting for quote',
  quoted: 'Quoted, waiting for customer',
  accepted: 'Customer agreed',
  declined: 'Customer said no (normal delivery)',
  withdrawn: 'Not possible (normal delivery)',
  sent: 'Sent by rented transport',
};

// The urgent charge counts once the customer agreed to it.
const urgentOwed = (o: Order) =>
  o.method === 'URGENT DELIVERY' && ['accepted', 'sent'].includes(o.urgent?.state || '')
    ? Number(o.urgent?.charge) || 0
    : 0;

const NEXT: Record<string, [string, string]> = {
  Pending: ['Accepted', 'Accept'],
  Accepted: ['Preparing', 'Prepare'],
  Preparing: ['Ready', 'Mark ready'],
  Ready: ['Out For Delivery', 'Dispatch'],
  'Out For Delivery': ['Delivered', 'Complete'],
};

export function Orders({orders}: {orders: Order[]}) {
  const {settings, role, staffRole, user} = useStore();
  // Which status changes this person's job role may make (functions/staff-roles.js).
  const can = (to: string) => !!user && canMoveOrder({role, staffRole, active: true}, to);
  const [err, setErr] = useState('');
  const [flt, setFlt] = useState('Active');
  // Delivery day and time slot, to see and prepare one slot's orders together.
  const [slotFlt, setSlotFlt] = useState('');
  const [invOrder, setInvOrder] = useState<Order | null>(null);

  async function move(o: Order, to: string) {
    setErr('');
    try {
      const updateOrderStatus = httpsCallable(fns, 'updateOrderStatus');
      await updateOrderStatus({orderId: o.id, to});
    } catch (e) {
      reportError('admin:orders:status', e);
      setErr(errorMessage(e, 'Could not update this order. Try again.'));
    }
  }

  function shareWhatsAppInvoice(o: Order) {
    const d = o.delivery || {};
    const linesText = o.items
      .map(
        (i: OrderItem, idx: number) =>
          `${idx + 1}. *${i.name}* (${i.sku})\n   ${i.qty} ${i.unit} x ${settings.currency}${i.price.toFixed(2)} = *${settings.currency}${(i.qty * i.price).toFixed(2)}*`,
      )
      .join('\n');

    const addr =
      o.method === 'SELF PICKUP'
        ? `Self Pickup: Collector ${d.collector || ''} (${d.collectorPhone || ''})`
        : `Address: ${[d.address, d.city, d.state, d.postcode].filter(Boolean).join(', ')}`;

    const text = [
      `*${settings.companyName.toUpperCase()}*`,
      `*PRE-INVOICE / ORDER CONFIRMATION*`,
      `--------------------------------`,
      `*Order #:* ORD-${o.id.slice(-6).toUpperCase()}`,
      `*Date:* ${o.createdAt?.toDate ? o.createdAt.toDate().toLocaleString(LOC.locale) : new Date().toLocaleDateString()}`,
      `*Status:* ${o.status}`,
      `*Customer:* ${o.customer.name}`,
      o.customer.company ? `*Company:* ${o.customer.company}` : '',
      `*Phone:* ${o.customer.phone}`,
      `--------------------------------`,
      `*ITEMS ORDERED:*`,
      linesText,
      `--------------------------------`,
      o.deliveryFee
        ? `*Delivery:* ${o.deliveryFee.free ? 'Free' : `${settings.currency}${Number(o.deliveryFee.amount).toFixed(2)}`}`
        : '',
      `*TOTAL: ${settings.currency}${o.total.toFixed(2)}*`,
      `--------------------------------`,
      `*Method:* ${o.method}`,
      addr,
      d.date ? `*Scheduled Date:* ${d.date} ${d.time || ''}` : '',
      [d.instructions, d.notes].filter(Boolean).join('. ')
        ? `*Notes:* ${[d.instructions, d.notes].filter(Boolean).join('. ')}`
        : '',
      `--------------------------------`,
      `Thank you for your business! - ${settings.companyName}`,
    ]
      .filter(Boolean)
      .join('\n');

    const cleanPhone = (o.customer.phone || '').replace(/\D/g, '');
    const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  }

  const slotKey = (o: Order) =>
    o.delivery?.slot && o.delivery.date ? `${o.delivery.date} ${o.delivery.time || ''}` : '';
  const byStatus = orders.filter(
    (o) =>
      flt === 'All' ||
      (flt === 'Active' ? !['Delivered', 'Cancelled'].includes(o.status) : o.status === flt),
  );
  const slotKeys = [...new Set(byStatus.map(slotKey).filter(Boolean))].sort();
  const list = byStatus
    .filter((o) => !slotFlt || slotKey(o) === slotFlt)
    .sort((a, b) => (slotFlt || !slotKeys.length ? 0 : slotKey(a).localeCompare(slotKey(b))));

  return (
    <div>
      <div className="mb-3 flex gap-2 overflow-x-auto no-print">
        {['Active', 'Delivered', 'Cancelled', 'All'].map((x) => (
          <button key={x} onClick={() => setFlt(x)} className={flt === x ? 'btn' : 'btn-alt'}>
            {x}
          </button>
        ))}
        {slotKeys.length > 0 && (
          <select
            className="inp w-auto"
            aria-label="Delivery time"
            value={slotKeys.includes(slotFlt) ? slotFlt : ''}
            onChange={(e) => setSlotFlt(e.target.value)}
          >
            <option value="">All delivery times</option>
            {slotKeys.map((k) => (
              <option key={k} value={k}>
                {`🕘 ${k} (${byStatus.filter((o) => slotKey(o) === k).length})`}
              </option>
            ))}
          </select>
        )}
      </div>

      {err && (
        <p role="alert" className="mb-2 text-sm text-label no-print">
          {err}
        </p>
      )}
      {list.length === 0 && (
        <p className="py-10 text-center text-ink/60 no-print">No orders here yet.</p>
      )}

      <ul className="space-y-3 no-print">
        {list.map((o) => {
          // Orders sent to the ERP move on there; their status is synced back.
          const n = o.erpOrderId ? undefined : NEXT[o.status];
          const d = o.delivery || {};
          return (
            <li key={o.id} className="rounded-lg border border-line bg-white p-4 text-sm shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b>
                  {o.method === 'URGENT DELIVERY' && (
                    <span className="mr-2 rounded bg-label px-2 py-0.5 text-white text-xs">
                      URGENT
                    </span>
                  )}
                  {o.method === 'URGENT DELIVERY' && (
                    <span className="mr-2 rounded bg-amber-100 px-2 py-0.5 text-amber-900 text-xs">
                      {URGENT_STATE[o.urgent?.state || 'requested'] || o.urgent?.state}
                      {o.urgent?.charge
                        ? ` · ${settings.currency}${Number(o.urgent.charge).toFixed(2)}`
                        : ''}
                    </span>
                  )}
                  {o.customer.name} · {o.customer.phone}
                </b>
                <span className="rounded bg-frost px-2 py-0.5 font-medium">{o.status}</span>
              </div>
              <p className="text-ink/70 mt-1">
                {o.method}
                {o.delivery?.slot && ` · 🕘 ${o.delivery.date} ${o.delivery.time || ''}`} ·{' '}
                {settings.currency}
                {o.total.toFixed(2)} · {o.createdAt?.toDate?.().toLocaleString(LOC.locale)} · by{' '}
                {o.placedBy}
              </p>

              <details className="mt-2">
                <summary className="cursor-pointer font-medium text-ink/80 hover:text-ink">
                  Order details ({o.items?.length || 0} items)
                </summary>
                <div className="mt-2 space-y-1 bg-frost p-3 rounded border border-line/60">
                  <p>
                    {o.customer.company && `${o.customer.company} · `}
                    {o.method === 'SELF PICKUP'
                      ? `Collector ${d.collector || ''} ${d.collectorPhone || ''} ${d.vehicle || ''}`
                      : [d.address, d.city, d.state, d.postcode].filter(Boolean).join(', ')}
                  </p>
                  <p>
                    {d.date} {d.time} {d.reason && `· Reason: ${d.reason}`}
                  </p>
                  <p>Notes: {[d.instructions, d.notes].filter(Boolean).join('. ') || 'None'}</p>
                  <p>
                    Payment:{' '}
                    {o.payment?.method === 'qr' ? (
                      <>
                        <strong>{QR_NAME}</strong> · ref{' '}
                        <span className="font-mono" translate="no">
                          {o.payment.ref}
                        </span>
                        {o.payment.receiptPath && (
                          <button
                            type="button"
                            className="ml-2 text-brine underline"
                            onClick={() => openReceipt(o.payment!.receiptPath!)}
                          >
                            View receipt
                          </button>
                        )}
                      </>
                    ) : o.payment?.method === 'credit' ? (
                      <strong>Account credit (nothing to pay)</strong>
                    ) : o.payment?.method === 'online' ? (
                      <strong>
                        {o.payment.status === 'paid' ? 'Paid online' : 'Online, not paid yet'}
                      </strong>
                    ) : (
                      <strong>Cash on delivery</strong>
                    )}
                  </p>
                  {o.points && (
                    <p className="text-green-700">
                      {`⭐ ${o.points.used} points: −${settings.currency}${o.points.value.toFixed(2)}`}
                      {o.loyaltyEarned ? ` · earned ${o.loyaltyEarned}` : ''}
                    </p>
                  )}
                  {!!o.creditApplied && (
                    <p className="text-green-700">
                      {`💳 Account credit: −${settings.currency}${o.creditApplied.toFixed(2)} · left to pay ${settings.currency}${(o.toPay || 0).toFixed(2)}`}
                    </p>
                  )}
                  {o.discount && (
                    <p className="text-green-700">
                      {`Voucher ${o.discount.code} (${o.discount.label}): −${settings.currency}${o.discount.amount.toFixed(2)} · goods ${settings.currency}${(o.subtotal ?? o.total).toFixed(2)}`}
                    </p>
                  )}
                  {o.deliveryFee && (
                    <p>
                      {`🚚 Delivery${o.deliveryFee.zone ? ` (${o.deliveryFee.zone})` : ''}: ${o.deliveryFee.free ? 'free' : `${settings.currency}${Number(o.deliveryFee.amount).toFixed(2)}`}`}
                    </p>
                  )}
                  <ul className="list-disc pl-5 pt-1 space-y-0.5">
                    {o.items.map((i) => (
                      <li key={`${i.sku}-${i.byCarton ? 'c' : 'p'}`}>
                        {i.name} x {i.qty} {i.unit} @ {settings.currency}
                        {i.price}
                        {i.substitute && (
                          <span className="ml-1 rounded bg-amber-50 px-1.5 text-xs text-amber-900">
                            {`If out of stock: ${SUBSTITUTE[i.substitute]}`}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              </details>

              <div className="mt-3 flex flex-wrap items-center gap-2 pt-2 border-t border-line/60">
                {n && can(n[0]) && (
                  <button className="btn" onClick={() => move(o, n[0])}>
                    {n[1]}
                  </button>
                )}
                {n && can('Cancelled') && (
                  <button
                    className="btn-alt text-label"
                    onClick={() => confirm('Cancel this order?') && move(o, 'Cancelled')}
                  >
                    Cancel
                  </button>
                )}
                {o.erpOrderId && (
                  <span className="text-xs text-ink/60">Handled in the ERP · {o.erpOrderId}</span>
                )}
                <button
                  className="btn-alt ml-auto flex items-center gap-1.5"
                  onClick={() => setInvOrder(o)}
                >
                  <span>📄</span> Pre-Invoice / PDF
                </button>
                <button
                  className="btn-alt text-brine flex items-center gap-1.5"
                  onClick={() => shareWhatsAppInvoice(o)}
                >
                  <span>📲</span> Share WhatsApp
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      {/* Printable Pre-Invoice Modal */}
      {invOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto no-print"
          onClick={() => setInvOrder(null)}
        >
          <div
            className="relative w-full max-w-3xl bg-white rounded-xl shadow-2xl overflow-hidden my-6 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Action Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-frost border-b border-line no-print">
              <div>
                <h3 className="font-bold text-lg text-ink">Pre-Invoice Preview</h3>
                <p className="text-xs text-ink/60">
                  Order #ORD-{invOrder.id.slice(-6).toUpperCase()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="btn flex items-center gap-1.5 text-xs py-2 px-3"
                >
                  <span>🖨️</span> Print / Save PDF
                </button>
                <button
                  onClick={() => shareWhatsAppInvoice(invOrder)}
                  className="btn-alt flex items-center gap-1.5 text-xs py-2 px-3 text-brine"
                >
                  <span>📲</span> Send on WhatsApp
                </button>
                <button
                  onClick={() => setInvOrder(null)}
                  className="rounded-full bg-white border border-line h-8 w-8 flex items-center justify-center text-ink/70 hover:text-ink text-sm font-bold"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Printable Invoice Sheet */}
            <div id="printable-invoice" className="p-8 sm:p-10 space-y-6 bg-white text-ink text-sm">
              {/* Invoice Top Header */}
              <div className="flex justify-between items-start border-b border-line pb-6">
                <div>
                  {settings.logoUrl && (
                    <img src={settings.logoUrl} alt="" className="h-12 mb-2 object-contain" />
                  )}
                  <h1 className="text-2xl font-extrabold text-ink">{settings.companyName}</h1>
                  <p className="text-xs text-ink/70">Wholesale Meat, Poultry, Fish & Beverages</p>
                  <p className="text-xs text-ink/60">Perak, Malaysia</p>
                  {settings.supportPhone && (
                    <p className="text-xs text-ink/60">Tel: {settings.supportPhone}</p>
                  )}
                  {settings.supportEmail && (
                    <p className="text-xs text-ink/60">Email: {settings.supportEmail}</p>
                  )}
                </div>
                <div className="text-right">
                  <span className="inline-block bg-brine text-white px-3 py-1 rounded text-xs font-bold uppercase tracking-wider">
                    PRE-INVOICE
                  </span>
                  <p className="mt-2 text-lg font-bold">
                    #ORD-{invOrder.id.slice(-6).toUpperCase()}
                  </p>
                  <p className="text-xs text-ink/70">
                    Date:{' '}
                    {invOrder.createdAt?.toDate
                      ? invOrder.createdAt.toDate().toLocaleDateString(LOC.locale)
                      : new Date().toLocaleDateString()}
                  </p>
                  <p className="text-xs text-ink/70">
                    Status: <span className="font-semibold">{invOrder.status}</span>
                  </p>
                  <p className="text-xs text-ink/70">
                    Method: <span className="font-semibold">{invOrder.method}</span>
                  </p>
                </div>
              </div>

              {/* Bill To & Delivery Info */}
              <div className="grid grid-cols-2 gap-6 bg-frost/50 p-4 rounded-lg border border-line/70">
                <div>
                  <p className="text-xs font-bold uppercase text-ink/50 tracking-wider">
                    Customer / Bill To
                  </p>
                  <p className="font-bold text-base mt-1">{invOrder.customer?.name}</p>
                  {invOrder.customer?.company && (
                    <p className="text-xs font-medium text-ink/80">{invOrder.customer.company}</p>
                  )}
                  <p className="text-xs text-ink/70 mt-1">Phone: {invOrder.customer?.phone}</p>
                </div>
                <div>
                  <p className="text-xs font-bold uppercase text-ink/50 tracking-wider">
                    {invOrder.method === 'SELF PICKUP' ? 'Pickup Details' : 'Delivery Address'}
                  </p>
                  {invOrder.method === 'SELF PICKUP' ? (
                    <div className="text-xs space-y-0.5 mt-1">
                      <p className="font-semibold">
                        Collector: {invOrder.delivery?.collector || '-'}
                      </p>
                      <p>Phone: {invOrder.delivery?.collectorPhone || '-'}</p>
                      {invOrder.delivery?.vehicle && <p>Vehicle: {invOrder.delivery.vehicle}</p>}
                      <p>
                        Pickup Time: {invOrder.delivery?.date} {invOrder.delivery?.time}
                      </p>
                    </div>
                  ) : (
                    <div className="text-xs space-y-0.5 mt-1">
                      <p className="font-medium">
                        {[
                          invOrder.delivery?.address,
                          invOrder.delivery?.city,
                          invOrder.delivery?.state,
                          invOrder.delivery?.postcode,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                      <p className="text-ink/70 mt-1">
                        Delivery Date: {invOrder.delivery?.date} {invOrder.delivery?.time}
                      </p>
                      {invOrder.delivery?.reason && (
                        <p className="text-label font-medium">
                          Urgent Reason: {invOrder.delivery.reason}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Line Items Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border border-line">
                  <thead className="bg-frost text-ink/70 uppercase font-bold text-[10px] tracking-wider border-b border-line">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">SKU</th>
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3 text-center">Unit</th>
                      <th className="py-2.5 px-3 text-right">Price ({settings.currency})</th>
                      <th className="py-2.5 px-3 text-right">Qty</th>
                      <th className="py-2.5 px-3 text-right">Total ({settings.currency})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {invOrder.items?.map((i, idx) => (
                      <tr key={i.sku || idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-frost/30'}>
                        <td className="py-2 px-3 text-ink/50">{idx + 1}</td>
                        <td className="py-2 px-3 font-mono font-medium">{i.sku}</td>
                        <td className="py-2 px-3 font-semibold">{i.name}</td>
                        <td className="py-2 px-3 text-center">{i.unit}</td>
                        <td className="py-2 px-3 text-right">{i.price?.toFixed(2)}</td>
                        <td className="py-2 px-3 text-right font-semibold">{i.qty}</td>
                        <td className="py-2 px-3 text-right font-bold">
                          {(i.qty * i.price).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals & Notes */}
              <div className="flex justify-between items-start pt-2">
                <div className="max-w-xs space-y-1 text-xs">
                  {[invOrder.delivery?.instructions, invOrder.delivery?.notes].filter(Boolean)
                    .length > 0 && (
                    <div className="bg-frost p-2.5 rounded border border-line">
                      <p className="font-bold text-[10px] uppercase text-ink/60">
                        Special Instructions:
                      </p>
                      <p className="text-xs text-ink/80 mt-0.5">
                        {[invOrder.delivery?.instructions, invOrder.delivery?.notes]
                          .filter(Boolean)
                          .join('. ')}
                      </p>
                    </div>
                  )}
                </div>
                <div className="w-64 space-y-2 text-right">
                  <div className="flex justify-between text-xs text-ink/70">
                    <span>Subtotal:</span>
                    <span>
                      {settings.currency}
                      {invOrder.total?.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs text-ink/70">
                    <span>
                      {urgentOwed(invOrder) ? 'Urgent delivery (rented transport):' : 'Delivery:'}
                    </span>
                    <span>
                      {urgentOwed(invOrder)
                        ? `${settings.currency}${urgentOwed(invOrder).toFixed(2)}`
                        : 'Included'}
                    </span>
                  </div>
                  <div className="flex justify-between text-base font-extrabold border-t-2 border-ink pt-2 text-ink">
                    <span>Estimated Total:</span>
                    <span>
                      {settings.currency}
                      {((invOrder.total || 0) + urgentOwed(invOrder)).toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="border-t border-line pt-6 text-center text-xs text-ink/50 space-y-1">
                <p className="font-medium text-ink/70">
                  This is a computer-generated pre-invoice for order verification.
                </p>
                <p>
                  For any inquiries regarding this order, please contact {settings.companyName} at{' '}
                  {settings.supportPhone || settings.whatsappNumber}.
                </p>
                <p className="text-[10px]">Thank you for your business!</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
