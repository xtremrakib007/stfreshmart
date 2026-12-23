'use client';
// Scan a product's barcode with the phone camera and search for it. Uses the
// browser's own barcode reader where there is one (Chrome on Android, Edge,
// Samsung Internet); everywhere else (iPhone and iPad Safari, Firefox,
// desktop Chrome on some systems) it loads a reader the shop serves itself
// (public/scanner/zxing_reader.wasm, copied by scripts/copy-scanner.mjs).
import {useEffect, useRef, useState} from 'react';

type Detector = {detect: (src: HTMLVideoElement) => Promise<{rawValue: string}[]>};
type DetectorClass = (new (o: {formats: string[]}) => Detector) & {
  getSupportedFormats?: () => Promise<string[]>;
};

export const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];

/** The browser's own reader if it reads shop barcodes, else the bundled one. */
async function makeDetector(): Promise<Detector> {
  const Native = (window as unknown as {BarcodeDetector?: DetectorClass}).BarcodeDetector;
  if (Native) {
    const ok: string[] = await (Native.getSupportedFormats?.() ?? Promise.resolve([])).catch(
      () => [],
    );
    const formats = FORMATS.filter((f) => ok.includes(f));
    if (formats.length) return new Native({formats});
  }
  const {BarcodeDetector, prepareZXingModule} = await import('barcode-detector/ponyfill');
  prepareZXingModule({
    overrides: {
      locateFile: (file: string, prefix: string) =>
        file.endsWith('.wasm') ? '/scanner/zxing_reader.wasm' : prefix + file,
    },
  });
  return new BarcodeDetector({formats: FORMATS as never});
}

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
  // The latest handler, so a re-render of the page doesn't restart the camera.
  const done = useRef(onCode);
  useEffect(() => {
    done.current = onCode;
  }, [onCode]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stop = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMsg(
          window.isSecureContext
            ? 'This browser cannot use the camera. Type the numbers under the barcode instead.'
            : 'The camera only works on the secure (https) site. Type the barcode below.',
        );
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {facingMode: {ideal: 'environment'}, width: {ideal: 1280}, height: {ideal: 720}},
          audio: false,
        });
      } catch (e) {
        const name = (e as {name?: string})?.name;
        setMsg(
          name === 'NotAllowedError'
            ? 'Camera access is blocked. Allow the camera for this site in your browser settings, or type the barcode below.'
            : 'Could not open the camera. Type the barcode below.',
        );
        return;
      }
      if (stop || !video.current) return;
      const v = video.current;
      v.srcObject = stream;
      await v.play().catch(() => undefined);
      let det: Detector;
      try {
        setMsg('Getting the scanner ready…');
        det = await makeDetector();
      } catch {
        setMsg('The scanner could not load. Check your connection, or type the barcode below.');
        return;
      }
      if (stop) return;
      setMsg('Point the camera at the barcode.');
      while (!stop) {
        if (v.readyState >= 2 && v.videoWidth) {
          const found = await det.detect(v).catch(() => []);
          const code = found[0]?.rawValue?.trim();
          if (code) {
            navigator.vibrate?.(60);
            done.current(code);
            return;
          }
        }
        await new Promise((r) => setTimeout(r, 200));
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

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
