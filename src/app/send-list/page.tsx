'use client';
// Order by photo or voice note (functions/list-orders.js): the customer sends
// photos of a list or a voice note; staff turn it into products; the customer
// gets a link to Quick order with them filled in, checks them and checks out.
import {useEffect, useRef, useState} from 'react';
import Link from 'next/link';
import {collection, limit, onSnapshot, query, where} from 'firebase/firestore';
import {ref as storageRef, uploadBytes} from 'firebase/storage';
import {httpsCallable} from 'firebase/functions';
import {db, fns, storage} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import {errorMessage, reportError} from '@/lib/errors';
import {MAX_FILES} from '@/lib/list-orders';
import {PageHead} from '../info';

type Sent = {id: string; ref: string; status: string; path?: string; reply?: string};
type Pick = {kind: 'photo' | 'voice'; blob: Blob; ext: string; type: string; preview: string};

const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

// Photos made smaller on the phone (a list is readable at 1600 px).
async function smaller(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d')?.drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
    return out || file;
  } catch {
    return file;
  }
}

// The recorder's format, as the storage rules allow it.
function audioType(): {type: string; ext: string} {
  const MR = typeof MediaRecorder !== 'undefined' ? MediaRecorder : null;
  if (MR?.isTypeSupported?.('audio/webm')) return {type: 'audio/webm', ext: 'webm'};
  if (MR?.isTypeSupported?.('audio/mp4')) return {type: 'audio/mp4', ext: 'm4a'};
  return {type: 'audio/ogg', ext: 'ogg'};
}

export default function SendList() {
  const {user, role} = useStore();
  const [picks, setPicks] = useState<Pick[]>([]);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [secs, setSecs] = useState(0);
  const [sent, setSent] = useState<Sent[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'listOrders'), where('uid', '==', user.uid), limit(30)),
      (s) =>
        setSent(
          // Newest first (sorted here: no composite index needed).
          [...s.docs]
            .sort(
              (a, b) =>
                (b.data().createdAt?.toMillis?.() ?? Date.now()) -
                (a.data().createdAt?.toMillis?.() ?? Date.now()),
            )
            .slice(0, 10)
            .map((d) => ({
              id: d.id,
              ref: String(d.data().ref || ''),
              status: String(d.data().status || ''),
              path: d.data().path,
              reply: d.data().reply,
            })),
        ),
      () => setSent([]),
    );
  }, [user]);
  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );

  if (!user || role !== 'customer')
    return (
      <div className="mx-auto max-w-md space-y-3 py-10 text-center">
        <PageHead title="Send your list" sub="A photo of your list or a voice note." />
        <p className="text-sm text-ink/70">Log in with your shop account to send your list.</p>
        <Link href="/login" className="btn inline-block">
          Log in
        </Link>
      </div>
    );

  const room = MAX_FILES - picks.length;
  async function addPhotos(files: FileList | null) {
    const list = Array.from(files || []).slice(0, room);
    const out: Pick[] = [];
    for (const f of list) {
      const blob = await smaller(f);
      out.push({
        kind: 'photo',
        blob,
        ext: 'jpg',
        type: 'image/jpeg',
        preview: URL.createObjectURL(blob),
      });
    }
    setPicks((p) => [...p, ...out].slice(0, MAX_FILES));
  }
  async function startRec() {
    setMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      const {type, ext} = audioType();
      const r = new MediaRecorder(
        stream,
        MediaRecorder.isTypeSupported(type) ? {mimeType: type} : {},
      );
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timer.current) clearInterval(timer.current);
        const blob = new Blob(chunks, {type});
        if (blob.size)
          setPicks((p) =>
            [
              ...p,
              {kind: 'voice' as const, blob, ext, type, preview: URL.createObjectURL(blob)},
            ].slice(0, MAX_FILES),
          );
        setRec(null);
      };
      r.start();
      setRec(r);
      setSecs(0);
      timer.current = setInterval(
        () =>
          setSecs((s) => {
            // At most 2 minutes.
            if (s + 1 >= 120 && r.state === 'recording') r.stop();
            return s + 1;
          }),
        1000,
      );
    } catch (e) {
      reportError('send-list:mic', e);
      setMsg('Could not use the microphone. Allow it in your browser, or send a photo instead.');
    }
  }
  async function send() {
    setBusy(true);
    setMsg('');
    try {
      const paths: string[] = [];
      for (const p of picks) {
        const path = `lists/${randomId()}.${p.ext}`;
        await uploadBytes(storageRef(storage, path), p.blob, {contentType: p.type});
        paths.push(path);
      }
      const r = await httpsCallable<unknown, {ref: string}>(fns, 'sendOrderList')({paths, note});
      setPicks([]);
      setNote('');
      setMsg(`Sent: ${r.data.ref}. We will send you your order to check, usually within the hour.`);
    } catch (e) {
      reportError('send-list:send', e);
      setMsg(errorMessage(e, 'Could not send your list. Try again.'));
    }
    setBusy(false);
  }
  const label: Record<string, string> = {
    new: 'Sent: we are preparing it',
    ready: 'Ready to check',
    closed: 'Answered',
  };
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHead
        title="Send your list"
        sub="Take a photo of your handwritten list or record a voice note. We turn it into an order for you to check."
      />
      <section className="panel space-y-4">
        <div className="flex flex-wrap gap-2">
          <label
            className={'btn cursor-pointer ' + (room > 0 ? '' : 'pointer-events-none opacity-50')}
          >
            📷 Add photos
            <input
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              className="hidden"
              onChange={(e) => addPhotos(e.target.files)}
            />
          </label>
          {rec ? (
            <button type="button" className="btn-alt" onClick={() => rec.stop()}>
              {`⏹ Stop recording (${secs}s)`}
            </button>
          ) : (
            <button type="button" className="btn-alt" disabled={room <= 0} onClick={startRec}>
              🎤 Record a voice note
            </button>
          )}
        </div>
        {picks.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {picks.map((p, i) => (
              <li key={i} className="relative rounded-lg border border-line bg-white p-2">
                {p.kind === 'photo' ? (
                  <img src={p.preview} alt="" className="h-28 w-full rounded object-cover" />
                ) : (
                  <audio src={p.preview} controls className="w-full" />
                )}
                <button
                  type="button"
                  className="mt-1 text-xs text-red-700 underline"
                  onClick={() => setPicks((x) => x.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <div>
          <label className="lbl">Anything to add (optional)</label>
          <textarea
            className="inp"
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Brands you prefer, when you need it…"
          />
        </div>
        <button
          type="button"
          className="btn w-full"
          disabled={busy || !!rec || (!picks.length && !note.trim())}
          onClick={send}
        >
          {busy ? 'Sending…' : 'Send my list'}
        </button>
        {msg && <p className="text-sm">{msg}</p>}
      </section>
      {sent.length > 0 && (
        <section className="panel space-y-2">
          <h2 className="panel-title">My lists</h2>
          <ul className="divide-y divide-line text-sm">
            {sent.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-semibold" translate="no">
                    {s.ref}
                  </span>
                  <span className="block text-xs text-ink/60">{label[s.status] || s.status}</span>
                  {s.reply && <span className="block text-xs text-ink/70">{s.reply}</span>}
                </span>
                {s.status === 'ready' && s.path && (
                  <Link href={s.path} className="btn px-3 py-1.5 text-xs">
                    Check my order
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
