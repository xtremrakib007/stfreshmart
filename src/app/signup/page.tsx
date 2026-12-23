'use client';
// New business sign-up: company details → an account at visitor prices
// until staff approve it (it becomes an outlet in the Sales App / ERP).
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {REG_LABEL, TAX_LABEL} from '@/lib/local';
import {TermsCheck} from '../terms-check';
import {track} from '@/lib/analytics';
import {httpsCallable} from 'firebase/functions';
import {fns} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import {LOC} from '@/lib/country';
import {normalizePhone} from '@/lib/phone';
import {errorMessage, reportError} from '@/lib/errors';

const CODE_URL =
  process.env.NEXT_PUBLIC_STSB_LOGIN_CODE_URL || 'https://stfm-sales.web.app/api/shop-login-code';
// Same list as functions/signup.js.
const BUSINESS_TYPES = [
  'Restaurant',
  'Cafe',
  'Grocery / mini market',
  'Hotel',
  'Caterer',
  'Wholesaler',
  'Other',
];
type Form = Record<
  | 'company'
  | 'regNo'
  | 'taxNo'
  | 'businessType'
  | 'contact'
  | 'phone'
  | 'email'
  | 'address'
  | 'city'
  | 'state'
  | 'postcode'
  | 'note',
  string
>;
const EMPTY: Form = {
  company: '',
  regNo: '',
  taxNo: '',
  businessType: '',
  contact: '',
  phone: '',
  email: '',
  address: '',
  city: '',
  state: '',
  postcode: '',
  note: '',
};

export default function Signup() {
  const {user} = useStore();
  const [f, setF] = useState<Form>(EMPTY);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  // Referred by a customer: their code from the link (/signup?ref=CODE), or typed in.
  const [refCode, setRefCode] = useState('');
  useEffect(() => {
    const r = new URLSearchParams(window.location.search).get('ref');
    if (r) setRefCode(r.toUpperCase().slice(0, 12));
  }, []);
  const set = (k: keyof Form) => (e: {target: {value: string}}) =>
    setF({...f, [k]: e.target.value});

  if (user)
    return (
      <div className="mx-auto max-w-md space-y-3 py-10 text-center">
        <h1 className="text-2xl font-bold">Sign up</h1>
        <p className="text-sm text-ink/70">
          You are already logged in. Log out first to sign up a new business.
        </p>
        <Link href="/" className="btn inline-block">
          Browse products
        </Link>
      </div>
    );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    if (!agree) {
      setErr('Tick the box to agree to our Terms & Conditions and Privacy Notice.');
      return;
    }
    if (!normalizePhone(f.phone)) {
      setErr(
        `Enter a mobile number, e.g. ${LOC.mobileHint}. We send a login code to it on WhatsApp.`,
      );
      return;
    }
    setBusy(true);
    try {
      const r = await httpsCallable(
        fns,
        'registerBusiness',
      )({
        ...f,
        acceptTerms: true,
        ...(refCode.trim() ? {ref: refCode.trim()} : {}),
      });
      const phone = (r.data as {phone: string}).phone;
      track('sign_up', {method: 'shop'});
      // The login code to choose a password (and prove the number is theirs).
      await fetch(CODE_URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phone}),
      }).catch(() => null);
      // A full page load, so the store starts over with the new account.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload on purpose
      window.location.assign(`/login?signup=1&phone=${encodeURIComponent(phone)}`);
    } catch (e2) {
      reportError('signup', e2);
      setErr(errorMessage(e2, 'Could not sign you up. Check your connection and try again.'));
      setBusy(false);
    }
  }

  const field = (k: keyof Form, label: string, req = false, extra = {}) => (
    <div>
      <label className="lbl">
        {label}
        {req ? ' *' : ''}
      </label>
      <input className="inp" value={f[k]} onChange={set(k)} required={req} {...extra} />
    </div>
  );
  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-4 py-8">
      <div>
        <h1 className="text-2xl font-bold">Sign up your business</h1>
        <p className="text-sm text-ink/70">
          Open a customer account with your company details. You can order straight away at visitor
          prices; once we have checked your details you get customer prices, and your orders and
          balance appear under My account.
        </p>
      </div>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-1 font-semibold">Company</legend>
        {field('company', 'Company name', true, {maxLength: 120, autoComplete: 'organization'})}
        {field('regNo', REG_LABEL, true, {maxLength: 40})}
        {field('taxNo', TAX_LABEL, false, {maxLength: 40})}
        <div>
          <label className="lbl">Business type *</label>
          <select className="inp" value={f.businessType} onChange={set('businessType')} required>
            <option value="">Choose…</option>
            {BUSINESS_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-1 font-semibold">Contact</legend>
        {field('contact', 'Contact person', true, {maxLength: 80, autoComplete: 'name'})}
        {field('phone', 'Mobile number (WhatsApp)', true, {
          maxLength: 20,
          inputMode: 'tel',
          autoComplete: 'tel',
          placeholder: LOC.mobileHint,
        })}
        {field('email', 'Email', false, {maxLength: 120, type: 'email', autoComplete: 'email'})}
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-1 font-semibold">Delivery address</legend>
        <div className="sm:col-span-2">
          {field('address', 'Address', true, {maxLength: 200, autoComplete: 'street-address'})}
        </div>
        {field('city', 'City', true, {maxLength: 60})}
        {field('state', 'State', true, {maxLength: 60})}
        {field('postcode', 'Postcode', true, {maxLength: 12, inputMode: 'numeric'})}
      </fieldset>
      <div>
        <label className="lbl">Anything we should know (optional)</label>
        <textarea
          className="inp"
          rows={2}
          maxLength={500}
          value={f.note}
          onChange={set('note')}
          placeholder="Delivery times, products you buy often…"
        />
      </div>
      <div>
        <label className="lbl">Referral code (optional)</label>
        <input
          className="inp font-mono uppercase"
          maxLength={12}
          value={refCode}
          onChange={(e) => setRefCode(e.target.value.toUpperCase())}
          placeholder="From a business that told you about us"
        />
      </div>
      <TermsCheck checked={agree} onChange={setAgree} />
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      <button className="btn w-full sm:w-auto" disabled={busy}>
        {busy ? 'Signing up…' : 'Sign up'}
      </button>
      <p className="text-sm text-ink/70">
        Already a customer?{' '}
        <Link href="/login" className="font-semibold underline">
          Log in
        </Link>
      </p>
    </form>
  );
}
