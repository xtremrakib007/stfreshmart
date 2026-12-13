'use client';
// Closing a shop account, which app stores require: a logged-in customer
// deletes it here (deleteMyAccount); anyone else leaves a request that an
// admin handles (Admin → Deletions). What is removed and what is kept:
// functions/account-delete.js.
import {useState} from 'react';
import Link from 'next/link';
import {EmailAuthProvider, reauthenticateWithCredential, signOut} from 'firebase/auth';
import {addDoc, collection, serverTimestamp} from 'firebase/firestore';
import {httpsCallable} from 'firebase/functions';
import {auth, db, fns} from '@/lib/firebase';
import {errorMessage, reportError} from '@/lib/errors';
import {useStore} from '@/lib/store';
import {Card, PageHead} from '../info';

function WhatHappens() {
  return (
    <Card title="What is deleted">
      <ul className="list-disc space-y-1 pl-5 text-sm text-ink/80">
        <li>Your login, profile and saved shopping lists.</li>
        <li>Your chats with us, with their photos and files.</li>
        <li>Notifications on your devices.</li>
      </ul>
      <p className="mt-3 text-sm text-ink/70">
        Orders, invoices and payments are kept for as long as the law requires us to keep business
        and tax records (usually 7 years), then deleted. See our{' '}
        <Link href="/terms#privacy" className="underline">
          Privacy Notice
        </Link>
        .
      </p>
    </Card>
  );
}

function DeleteOwn({email}: {email: string}) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState(false);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    if (confirm.trim() !== 'DELETE') {
      setMsg('Type DELETE to confirm.');
      return;
    }
    setBusy(true);
    try {
      const u = auth.currentUser;
      if (!u) throw new Error('Log in first.');
      await reauthenticateWithCredential(u, EmailAuthProvider.credential(email, password));
      await httpsCallable(fns, 'deleteMyAccount')({confirm: 'DELETE'});
      await signOut(auth).catch(() => {});
      setDone(true);
    } catch (err) {
      const code = (err as {code?: string}).code || '';
      if (/wrong-password|invalid-credential|invalid-login/.test(code))
        setMsg('That password is not right.');
      else {
        reportError('account:delete', err);
        setMsg(errorMessage(err, 'Could not delete your account. Try again.'));
      }
    } finally {
      setBusy(false);
    }
  }
  if (done)
    return (
      <Card title="Your account is deleted">
        <p className="text-sm text-ink/70">
          Thank you for shopping with us. You can still order as a visitor, or sign up again at any
          time.
        </p>
      </Card>
    );
  return (
    <form onSubmit={go} className="space-y-3 rounded-xl border border-red-200 bg-white p-5">
      <h2 className="text-lg font-extrabold">Delete my account</h2>
      <p className="text-sm text-ink/70">
        This cannot be undone. Enter your password and type DELETE.
      </p>
      <input
        className="inp"
        type="password"
        autoComplete="current-password"
        placeholder="Your password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <input
        className="inp"
        placeholder="Type DELETE"
        autoCapitalize="characters"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
      />
      {msg && <p className="text-sm text-red-700">{msg}</p>}
      <button className="btn bg-red-700" disabled={busy || !password}>
        {busy ? 'Deleting…' : 'Delete my account'}
      </button>
      <p className="text-xs text-ink/60">
        Forgot your password?{' '}
        <Link href="/login" className="underline">
          Get a login code
        </Link>{' '}
        first.
      </p>
    </form>
  );
}

function RequestForm() {
  const [f, setF] = useState({name: '', phone: '', note: ''});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    const phone = f.phone.replace(/[^\d+]/g, '');
    if (!f.name.trim() || phone.length < 8) {
      setMsg('Enter your name and the mobile number of your account.');
      return;
    }
    setBusy(true);
    try {
      await addDoc(collection(db, 'deletionRequests'), {
        name: f.name.trim().slice(0, 80),
        phone: phone.slice(0, 20),
        note: f.note.trim().slice(0, 500),
        status: 'new',
        createdAt: serverTimestamp(),
      });
      setF({name: '', phone: '', note: ''});
      setMsg(
        'Thank you. We will contact you on WhatsApp to confirm it is you, then delete your account within 30 days.',
      );
    } catch (err) {
      reportError('account:delete-request', err);
      setMsg('Could not send your request. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={send} className="space-y-3 rounded-xl border border-line bg-white p-5">
      <h2 className="text-lg font-extrabold">Ask us to delete it</h2>
      <p className="text-sm text-ink/70">
        Can&apos;t log in? Leave your details and we will delete your account for you.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <input
          className="inp"
          placeholder="Your name or shop name"
          maxLength={80}
          value={f.name}
          onChange={(e) => setF({...f, name: e.target.value})}
        />
        <input
          className="inp"
          placeholder="Mobile number of the account"
          inputMode="tel"
          maxLength={20}
          value={f.phone}
          onChange={(e) => setF({...f, phone: e.target.value})}
        />
      </div>
      <textarea
        className="inp"
        rows={3}
        maxLength={500}
        placeholder="Anything we should know (optional)"
        value={f.note}
        onChange={(e) => setF({...f, note: e.target.value})}
      />
      {msg && <p className="text-sm text-brine">{msg}</p>}
      <button className="btn" disabled={busy}>
        {busy ? 'Sending…' : 'Send request'}
      </button>
    </form>
  );
}

export default function DeleteAccount() {
  const {user, role} = useStore();
  const email = user?.email || '';
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHead
        title="Delete your account"
        sub="Close your shop account in the app or on the website, and remove your personal data."
      />
      <WhatHappens />
      {user && role !== 'customer' ? (
        <Card>
          <p className="text-sm text-ink/70">
            Staff and admin accounts are closed by an admin (Admin → Staff).
          </p>
        </Card>
      ) : user && email ? (
        <DeleteOwn email={email} />
      ) : (
        <Card>
          <p className="text-sm text-ink/70">
            <Link href="/login" className="underline">
              Log in
            </Link>{' '}
            to delete your account yourself, straight away.
          </p>
        </Card>
      )}
      {!user && <RequestForm />}
    </div>
  );
}
