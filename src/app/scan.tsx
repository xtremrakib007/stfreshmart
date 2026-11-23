'use client';
// Scan a product's barcode with the phone camera and search for it. Uses the
// browser's own barcode reader (Chrome on Android, Edge, Samsung Internet);
// where there is none (e.g. iPhone Safari) it says to type the barcode.
import {useEffect, useRef, useState} from 'react';

type Detector = {detect: (src: HTMLVideoElement) => Promise<{rawValue: string}[]>};
type DetectorClass = new (o: {formats: string[]}) => Detector;

export function ScanButton({onCode}: {onCode: (code: string) => void}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="rounded-lg px-1.5 py-1 text-lg leading-none text-ink/60 hover:bg-frost hover:text-ink"
        aria-label="Scan a barcode"
        title="Scan a barcode"
        onClick={() => setOpen(true)}
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden
        >
          <path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2" />
          <path d="M8 8v8M11 8v8M14 8v8M17 8v8" />
        </svg>
      </button>
      {open && (
        <Scanner
          onClose={() => setOpen(false)}
          onCode={(c) => {
            setOpen(false);
            onCode(c);
          }}
        />
      )}
    </>
  );
}

function Scanner({onClose, onCode}: {onClose: () => void; onCode: (c: string) => void}) {
  const video = useRef<HTMLVideoElement>(null);
  const [msg, setMsg] = useState('Starting the camera…');
  const [typed, setTyped] = useState('');

  useEffect(() => {
    const BD = (window as unknown as {BarcodeDetector?: DetectorClass}).BarcodeDetector;
    let stream: MediaStream | null = null;
    let stop = false;
    (async () => {
      if (!BD || !navigator.mediaDevices?.getUserMedia) {
        setMsg('This browser cannot scan barcodes. Type the numbers under the barcode instead.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}});
        if (stop || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        setMsg('Point the camera at the barcode.');
        const det = new BD({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'],
        });
        while (!stop) {
          const found = await det.detect(video.current).catch(() => []);
          const code = found[0]?.rawValue;
          if (code) {
            onCode(code);
            return;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        setMsg('Could not open the camera. Allow camera access, or type the barcode below.');
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Scan a barcode"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-4 text-sm shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <p className="font-bold">Scan a barcode</p>
          <button aria-label="Close" className="text-lg" onClick={onClose}>
            ✕
          </button>
        </div>
        <video
          ref={video}
          className="aspect-video w-full rounded-lg bg-black object-cover"
          muted
          playsInline
        />
        <p className="text-ink/70">{msg}</p>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) onCode(typed.trim());
          }}
        >
          <input
            className="inp flex-1"
            inputMode="numeric"
            placeholder="Or type the barcode"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
          <button className="btn" disabled={!typed.trim()}>
            Search
          </button>
        </form>
      </div>
    </div>
  );
}
