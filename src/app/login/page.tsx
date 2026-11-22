'use client';
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {signInWithEmailAndPassword, signInWithCustomToken} from 'firebase/auth';
import {doc, getDoc} from 'firebase/firestore';
import {httpsCallable} from 'firebase/functions';
import {auth, db, fns} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import {LOC} from '@/lib/country';
import {loginEmail, normalizePhone} from '@/lib/phone';
import {reportError} from '@/lib/errors';

// Login codes are sent by the STSB backend (it runs the WhatsApp sender).
const CODE_URL =
  process.env.NEXT_PUBLIC_STSB_LOGIN_CODE_URL || 'https://stfm-sales.web.app/api/shop-login-code';

export default function Login() {
  const {user, mustChangePassword} = useStore();
  const [tab, setTab] = useState<'login' | 'code'>('login');
  const [e, setE] = useState('');
  const [p, setP] = useState('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  // Code flow
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(false);
  const [wait, setWait] = useState(0);
  const [code, setCode] = useState('');
  const [n1, setN1] = useState('');
  const [n2, setN2] = useState('');
  const [busy, setBusy] = useState(false);

  // Still logged in on an account the customer has not set up yet: set a password with a code.
  useEffect(() => {
    if (user && mustChangePassword) {
      setTab('code');
      setPhone((p0) => p0 || String(user.email || '').split('@')[0] || '');
    }
  }, [user, mustChangePassword]);
  // Straight after signing up on /signup: the login code is already on its way.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('signup') !== '1') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the address
    setTab('code');
    setPhone(q.get('phone') || '');
    setSent(true);
    setWait(60);
    setInfo(
      'Thank you for signing up! A login code is on its way on WhatsApp: enter it below and choose your password. You see visitor prices until we approve your account.',
    );
  }, []);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const go = async () => {
    setErr('');
    const email = loginEmail(e);
    if (!email) {
      setErr('Enter your mobile number or email.');
      return;
    }
    let uid = '';
    try {
      uid = (await signInWithEmailAndPassword(auth, email, p)).user.uid;
    } catch {
      setErr(
        'Mobile number / email or password is wrong. Customers: use “First time or forgot password” to get a code on WhatsApp.',
      );
      return;
    }
    const u = await getDoc(doc(db, 'users', uid)).catch(() => null);
    // A full page load, so the store starts over with the signed-in account's prices.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload on purpose
    if (!u?.data()?.mustChangePassword) window.location.assign('/');
  };

  const sendCode = async () => {
    setErr('');
    setInfo('');
    if (!normalizePhone(phone)) {
      setErr(`Enter your shop’s mobile number, e.g. ${LOC.mobileHint}.`);
      return;
    }
    setBusy(true);
    try {
      const r = await fetch(CODE_URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phone}),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(j.error || 'Could not send a code. Please try again.');
      } else {
        setSent(true);
        setWait(60);
        setInfo(j.message || 'A login code is on its way on WhatsApp.');
      }
    } catch (e) {
      reportError('login:send-code', e);
      setErr('Could not reach the server. Check your internet and try again.');
    }
    setBusy(false);
  };

  const useCode = async () => {
    setErr('');
    if (!/^\d{6}$/.test(code.trim())) {
      setErr('Enter the 6-digit code from WhatsApp.');
      return;
    }
    if (n1.length < 8) {
      setErr('Use at least 8 characters for your password.');
      return;
    }
    if (n1 !== n2) {
      setErr('The two passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const r = await httpsCallable<unknown, {token: string}>(
        fns,
        'verifyLoginCode',
      )({phone, code: code.trim(), password: n1});
      await signInWithCustomToken(auth, r.data.token);
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload on purpose
      window.location.assign('/');
    } catch (x) {
      setErr(
        (x as {message?: string})?.message?.replace(/^.*?:\s*/, '') ||
          'Could not check the code. Try again.',
      );
    }
    setBusy(false);
  };

  const tabs = (
    <div className="flex gap-2 text-sm" role="tablist">
      <button
        role="tab"
        aria-selected={tab === 'login'}
        className={tab === 'login' ? 'btn' : 'btn-alt'}
        onClick={() => {
          setTab('login');
          setErr('');
        }}
      >
        Log in
      </button>
      <button
        role="tab"
        aria-selected={tab === 'code'}
        className={tab === 'code' ? 'btn' : 'btn-alt'}
        onClick={() => {
          setTab('code');
          setErr('');
        }}
      >
        First time or forgot password
      </button>
    </div>
  );

  if (tab === 'code')
    return (
      <div className="mx-auto max-w-sm space-y-3 py-10">
        {!(user && mustChangePassword) && tabs}
        <h1 className="text-2xl font-bold">
          {user && mustChangePassword ? 'Set your password' : 'Get a login code'}
        </h1>
        <p className="text-sm text-ink/70">
          For shop customers. We send a 6-digit code on WhatsApp to your shop’s mobile number; then
          you choose your own password.
        </p>
        <input
          className="inp"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="Shop mobile number"
          value={phone}
          onChange={(x) => setPhone(x.target.value)}
          disabled={sent && busy}
        />
        <button className="btn w-full" disabled={busy || wait > 0} onClick={sendCode}>
          {busy && !sent
            ? 'Sending…'
            : wait > 0
              ? `Send again in ${wait}s`
              : sent
                ? 'Send a new code'
                : 'Send code on WhatsApp'}
        </button>
        {info && <p className="text-sm text-ink/70">{info}</p>}
        {sent && (
          <>
            <input
              className="inp"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="6-digit code"
              value={code}
              onChange={(x) => setCode(x.target.value.replace(/\D/g, ''))}
            />
            <input
              className="inp"
              type="password"
              autoComplete="new-password"
              placeholder="New password (at least 8 characters)"
              value={n1}
              onChange={(x) => setN1(x.target.value)}
            />
            <input
              className="inp"
              type="password"
              autoComplete="new-password"
              placeholder="New password again"
              value={n2}
              onChange={(x) => setN2(x.target.value)}
            />
            <button className="btn w-full" disabled={busy} onClick={useCode}>
              {busy ? 'Checking…' : 'Save password and log in'}
            </button>
          </>
        )}
        {err && (
          <p role="alert" className="text-sm text-label">
            {err}
          </p>
        )}
      </div>
    );

  return (
    <div className="mx-auto max-w-sm space-y-3 py-10">
      {tabs}
      <h1 className="text-2xl font-bold">Log in</h1>
      <p className="text-sm text-ink/70">
        Customers: log in with your shop&apos;s mobile number to see your customer prices. First
        time here? Use “First time or forgot password”. Staff: use your email.
      </p>
      <p className="text-sm">
        New business?{' '}
        <Link href="/signup" className="font-semibold text-brine underline">
          Sign up with your company details
        </Link>
      </p>
      <input
        className="inp"
        type="text"
        inputMode="email"
        autoComplete="username"
        placeholder="Mobile number or email"
        value={e}
        onChange={(x) => setE(x.target.value)}
      />
      <input
        className="inp"
        type="password"
        autoComplete="current-password"
        placeholder="Password"
        value={p}
        onChange={(x) => setP(x.target.value)}
      />
      {err && (
        <p role="alert" className="text-sm text-label">
          {err}
        </p>
      )}
      <button className="btn w-full" onClick={go}>
        Log in
      </button>
    </div>
  );
}
