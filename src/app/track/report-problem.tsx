'use client';
// Report a problem with a delivered order, and the reports already made on
// it (functions/order-problems.js, reportOrderProblem). Photos go up first
// to problems/ (storage.rules), made smaller on the phone.
import {useState} from 'react';
import {httpsCallable} from 'firebase/functions';
import {ref as storageRef, uploadBytes} from 'firebase/storage';
import {fns, storage} from '@/lib/firebase';
import {errorMessage, reportError} from '@/lib/errors';

// Same keys and words as functions/order-problems.js.
export const REASONS: Record<string, string> = {
  damaged: 'Damaged',
  missing: 'Missing',
  wrong: 'Wrong item',
  expired: 'Expired or close to expiry',
  short: 'Fewer than ordered',
  quality: 'Poor quality',
};
export const MAX_PHOTOS = 3;

export type Problem = {
  id: string;
  status: 'new' | 'received' | 'accepted' | 'done' | 'rejected';
  statusLabel: string;
  resolution: 'refund' | 'replace';
  lines: {name: string; qty: number; unit: string; reason: string}[];
  note: string;
  creditNoteNo: string;
  creditAmount: number | null;
  replacementOrderNo: string;
  at: string;
};

type Item = {name: string; qty: number; unit: string; sku?: string; byCarton?: boolean};

const TONE: Record<Problem['status'], string> = {
  new: 'bg-frost text-ink/70',
  received: 'bg-amber-50 text-amber-900',
  accepted: 'bg-sky-50 text-sky-900',
  done: 'bg-green-50 text-green-800',
  rejected: 'bg-red-50 text-red-800',
};

/** The reports already made on the order, with where each one is. */
export function ProblemList({problems, currency}: {problems: Problem[]; currency: string}) {
  if (!problems.length) return null;
  return (
    <div className="space-y-2">
      <p className="text-sm font-bold">Problems you reported</p>
      {problems.map((p) => (
        <div key={p.id} className="rounded-xl border border-line p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-ink/60">
              {p.at ? new Date(p.at).toLocaleDateString() : ''}
              {' · '}
              {p.resolution === 'replace' ? 'Send replacements' : 'Credit to my account'}
            </span>
            <span className={'rounded-full px-2.5 py-0.5 text-xs font-semibold ' + TONE[p.status]}>
              {p.statusLabel}
            </span>
          </div>
          <ul className="mt-1.5 space-y-0.5">
            {p.lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span translate="no">{l.name}</span>
                <span className="shrink-0 text-ink/60">{`${l.qty} ${l.unit} · ${l.reason}`}</span>
              </li>
            ))}
          </ul>
          {p.status === 'done' && p.creditNoteNo && (
            <p className="mt-1.5 text-green-800">
              {`Credited ${p.creditAmount != null ? currency + p.creditAmount.toFixed(2) : ''} (${p.creditNoteNo}).`}
            </p>
          )}
          {p.status === 'done' && p.replacementOrderNo && (
            <p className="mt-1.5 text-green-800">
              {`Replacements are on the way (${p.replacementOrderNo}).`}
            </p>
          )}
          {p.note && <p className="mt-1.5 text-ink/70">{p.note}</p>}
        </div>
      ))}
    </div>
  );
}

/** A phone photo, at most 1600 px and as JPEG, so it uploads quickly. */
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

const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

/** The form: which items, what is wrong, how many, photos, credit or replacements. */
export function ReportProblem({
  orderRef,
  phone,
  items,
  onDone,
  onCancel,
}: {
  orderRef: string;
  phone: string;
  items: Item[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const key = (i: Item) => `${i.sku}@${i.byCarton ? 'CTN' : 'PCS'}`;
  const [pick, setPick] = useState<Record<string, {qty: number; reason: string}>>({});
  const [resolution, setResolution] = useState<'refund' | 'replace'>('refund');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const chosen = items.filter((i) => i.sku && pick[key(i)]);
  const ready =
    chosen.length > 0 && chosen.every((i) => pick[key(i)].reason && pick[key(i)].qty > 0);

  async function send() {
    setErr('');
    setBusy(true);
    try {
      const paths: string[] = [];
      for (const f of photos) {
        const path = `problems/${randomId()}.jpg`;
        await uploadBytes(storageRef(storage, path), await smaller(f), {contentType: 'image/jpeg'});
        paths.push(path);
      }
      await httpsCallable(
        fns,
        'reportOrderProblem',
      )({
        ref: orderRef,
        phone,
        resolution,
        note: note.trim(),
        photos: paths,
        lines: chosen.map((i) => ({
          sku: i.sku,
          unit: i.byCarton ? 'CTN' : 'PCS',
          qty: pick[key(i)].qty,
          reason: pick[key(i)].reason,
        })),
      });
      onDone();
    } catch (e) {
      reportError('report-problem', e);
      setErr(errorMessage(e, 'Could not send the report. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 rounded-xl border border-line bg-frost/40 p-3 sm:p-4">
      <div>
        <p className="font-bold">Report a problem</p>
        <p className="text-xs text-ink/60">
          Tick the items with a problem, say what is wrong and how many.
        </p>
      </div>
      <ul className="space-y-2">
        {items
          .filter((i) => i.sku)
          .map((i) => {
            const k = key(i);
            const p = pick[k];
            return (
              <li key={k} className="rounded-lg border border-line bg-white p-2.5 text-sm">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!!p}
                    onChange={(e) => {
                      const next = {...pick};
                      if (e.target.checked) next[k] = {qty: i.qty, reason: ''};
                      else delete next[k];
                      setPick(next);
                    }}
                  />
                  <span className="min-w-0 flex-1" translate="no">
                    {i.name}
                  </span>
                  <span className="shrink-0 text-ink/60">{`${i.qty} ${i.unit}`}</span>
                </label>
                {p && (
                  <div className="mt-2 grid grid-cols-[1fr_6rem] gap-2 pl-6">
                    <select
                      className="inp"
                      aria-label={`What is wrong with ${i.name}`}
                      value={p.reason}
                      onChange={(e) => setPick({...pick, [k]: {...p, reason: e.target.value}})}
                    >
                      <option value="">What is wrong?</option>
                      {Object.entries(REASONS).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                    <input
                      className="inp"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={i.qty}
                      step={1}
                      aria-label={`How many ${i.name}`}
                      value={p.qty || ''}
                      onChange={(e) =>
                        setPick({
                          ...pick,
                          [k]: {
                            ...p,
                            qty: Math.max(
                              0,
                              Math.min(i.qty, Math.floor(Number(e.target.value) || 0)),
                            ),
                          },
                        })
                      }
                    />
                  </div>
                )}
              </li>
            );
          })}
      </ul>

      <div>
        <span className="lbl">What would you like?</span>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['refund', 'Credit to my account'],
              ['replace', 'Send replacements'],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => setResolution(k)}
              className={
                'rounded-lg border px-2 py-2.5 text-sm font-semibold transition-colors ' +
                (resolution === k
                  ? 'border-brine bg-brine/10 text-brine ring-1 ring-brine'
                  : 'border-line bg-white hover:border-brine/40')
              }
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="lbl">{`Photos (up to ${MAX_PHOTOS})`}</span>
        <label className="btn-alt inline-flex cursor-pointer items-center gap-2">
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden
          >
            <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
          {photos.length ? 'Change photos' : 'Add photos'}
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={(e) => setPhotos(Array.from(e.target.files || []).slice(0, MAX_PHOTOS))}
          />
        </label>
        {photos.length > 0 && (
          <p className="mt-1 text-xs text-ink/60">{`${photos.length} photo(s) added`}</p>
        )}
      </div>

      <textarea
        className="inp min-h-[70px]"
        maxLength={500}
        placeholder="Anything else we should know? (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button className="btn" type="button" disabled={busy || !ready} onClick={send}>
          {busy ? 'Sending…' : 'Send report'}
        </button>
        <button className="btn-alt" type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
