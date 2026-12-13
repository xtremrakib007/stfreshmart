'use client';
// Admin → Notifications: send a deal or news to every phone and computer
// that asked for deals (functions/index.js, sendPromoPush). Chat replies
// and order updates are sent by themselves.
import {useEffect, useState} from 'react';
import {collection, limit, onSnapshot, orderBy, query} from 'firebase/firestore';
import {httpsCallable} from 'firebase/functions';
import {db, fns} from '@/lib/firebase';
import {errorMessage, reportError} from '@/lib/errors';
import type {TimestampLike} from '@/lib/types';

type Campaign = {
  id: string;
  title: string;
  body: string;
  url: string;
  sent?: number;
  failed?: number;
  at?: TimestampLike;
};

const TITLE_MAX = 60; // functions/push.js
const BODY_MAX = 180;

export function PushTab() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [url, setUrl] = useState('/promotions');
  const [image, setImage] = useState('');
  const [devices, setDevices] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [log, setLog] = useState<Campaign[]>([]);

  useEffect(() => {
    httpsCallable(
      fns,
      'sendPromoPush',
    )({dryRun: true})
      .then((r) => setDevices((r.data as {devices: number}).devices))
      .catch((e) => reportError('push:count', e));
    return onSnapshot(
      query(collection(db, 'pushCampaigns'), orderBy('at', 'desc'), limit(20)),
      (s) => setLog(s.docs.map((d) => ({id: d.id, ...d.data()}) as Campaign)),
      (e) => reportError('push:log', e),
    );
  }, []);

  async function send() {
    if (!confirm(`Send "${title}" to ${devices ?? 'all'} device(s)? This cannot be undone.`))
      return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const r = await httpsCallable(fns, 'sendPromoPush')({title, body, url, image});
      const d = r.data as {sent: number; failed: number; removed: number};
      setMsg(
        `Sent to ${d.sent} device(s).` +
          (d.failed ? ` ${d.failed} could not be reached (${d.removed} removed).` : ''),
      );
      setTitle('');
      setBody('');
      setImage('');
    } catch (e) {
      setErr(errorMessage(e, 'Could not send. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  const ok = title.trim() && body.trim() && url.startsWith('/');
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="space-y-3 rounded-lg border border-line bg-white p-4 text-sm">
        <h2 className="text-lg font-bold">Send a notification</h2>
        <p className="text-ink/70">
          Goes to shoppers who tapped “Tell me about new deals”
          {devices !== null && (
            <>
              {' '}
              — <b>{devices}</b> device{devices === 1 ? '' : 's'} now
            </>
          )}
          . Chat replies and order updates are sent by themselves.
        </p>
        <label className="block">
          Title ({title.length}/{TITLE_MAX})
          <input
            className="inp mt-1 w-full"
            maxLength={TITLE_MAX}
            value={title}
            placeholder="Weekend sale!"
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="block">
          Message ({body.length}/{BODY_MAX})
          <textarea
            className="inp mt-1 w-full"
            rows={3}
            maxLength={BODY_MAX}
            value={body}
            placeholder="Milo 1kg and Nescafé 20% off until Sunday."
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <label className="block">
          Opens this page
          <input
            className="inp mt-1 w-full"
            value={url}
            placeholder="/promotions"
            onChange={(e) => setUrl(e.target.value.trim())}
          />
          <span className="text-xs text-ink/60">
            A page of the shop, e.g. /promotions, /new or /product?id=SKU
          </span>
        </label>
        <label className="block">
          Picture link (optional, https://)
          <input
            className="inp mt-1 w-full"
            value={image}
            placeholder="https://…"
            onChange={(e) => setImage(e.target.value.trim())}
          />
          <span className="text-xs text-ink/60">Shown large on Android and desktop.</span>
        </label>
        {err && <p className="text-red-700">{err}</p>}
        {msg && <p className="text-green-700">{msg}</p>}
        <button className="btn w-full" disabled={busy || !ok || devices === 0} onClick={send}>
          {busy ? 'Sending…' : '🔔 Send now'}
        </button>
        {devices === 0 && (
          <p className="text-xs text-ink/60">
            No one has turned on deal notifications yet. Shoppers can do it on the Promotions page.
          </p>
        )}
      </div>
      <div className="space-y-3">
        <div className="rounded-lg border border-line bg-white p-3 text-sm shadow-sm">
          <p className="text-xs text-ink/60">Preview</p>
          <p className="font-semibold">{title || 'Title'}</p>
          <p className="text-ink/80">{body || 'Your message'}</p>
          {image.startsWith('https://') && (
            <img src={image} alt="" className="mt-2 max-h-40 rounded" />
          )}
        </div>
        <h3 className="font-semibold">Sent</h3>
        {log.length === 0 && <p className="text-sm text-ink/60">Nothing sent yet.</p>}
        <ul className="divide-y divide-line rounded-lg border border-line bg-white text-sm">
          {log.map((c) => (
            <li key={c.id} className="p-3">
              <p className="font-semibold">{c.title}</p>
              <p className="text-ink/70">{c.body}</p>
              <p className="text-xs text-ink/60">
                {c.at?.toDate?.().toLocaleString()} · {c.url} · sent {c.sent ?? 0}
                {c.failed ? `, ${c.failed} failed` : ''}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
