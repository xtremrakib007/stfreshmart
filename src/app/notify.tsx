'use client';
// "Notify me": a customer leaves their WhatsApp number on an out-of-stock
// product; when the ERP brings its stock back it sends them a message
// (stockAlerts/{id}, read by the ERP's shop link).
import {useState} from 'react';
import {addDoc, collection, serverTimestamp} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {reportError} from '@/lib/errors';
import {LOC} from '@/lib/country';
import type {Product} from '@/lib/types';

const saved = () => {
  try {
    const d = JSON.parse(localStorage.getItem('fh-customer-details') || '{}');
    return {name: String(d.name || ''), phone: String(d.phone || '')};
  } catch {
    return {name: '', phone: ''};
  }
};

export function NotifyButton({p, small}: {p: Product; small?: boolean}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [state, setState] = useState<'' | 'busy' | 'done' | 'error'>('');
  return (
    <>
      <button
        className={
          'btn-alt w-full rounded-lg ' + (small ? 'h-8 text-xs sm:h-9 sm:text-sm' : 'px-5 py-2.5')
        }
        onClick={() => {
          const s = saved();
          setName(s.name);
          setPhone(s.phone);
          setState('');
          setOpen(true);
        }}
      >
        🔔 Notify me
      </button>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Notify me when back in stock"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
          onClick={() => setOpen(false)}
        >
          <form
            className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-5 text-sm shadow-xl"
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              const digits = phone.replace(/\D/g, '');
              if (digits.length < 8) return setState('error');
              setState('busy');
              try {
                await addDoc(collection(db, 'stockAlerts'), {
                  sku: p.id,
                  name: name.trim().slice(0, 80),
                  phone: phone.trim().slice(0, 20),
                  status: 'waiting',
                  createdAt: serverTimestamp(),
                });
                setState('done');
              } catch (err) {
                reportError('notify', err);
                setState('error');
              }
            }}
          >
            <p className="text-base font-bold">Notify me when it is back</p>
            <p className="text-ink/70" translate="no">
              {p.name}
            </p>
            {state === 'done' ? (
              <>
                <p className="rounded-lg bg-green-50 p-3 text-green-800">
                  Done! We will send you a WhatsApp message when it is back in stock.
                </p>
                <button type="button" className="btn w-full" onClick={() => setOpen(false)}>
                  OK
                </button>
              </>
            ) : (
              <>
                <input
                  className="inp"
                  placeholder="Your name"
                  value={name}
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                />
                <input
                  className="inp"
                  inputMode="tel"
                  placeholder={`WhatsApp number, e.g. ${LOC.mobileHint}`}
                  value={phone}
                  maxLength={20}
                  onChange={(e) => setPhone(e.target.value)}
                />
                {state === 'error' && (
                  <p className="text-red-700">Enter your WhatsApp number and try again.</p>
                )}
                <button className="btn w-full" disabled={state === 'busy'}>
                  {state === 'busy' ? 'Saving…' : 'Notify me'}
                </button>
              </>
            )}
          </form>
        </div>
      )}
    </>
  );
}
