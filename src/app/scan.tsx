'use client';
// Scan a product's barcode with the phone camera and search for it. Uses the
// browser's own barcode reader where there is one (Chrome on Android, Edge,
// Samsung Internet); everywhere else (iPhone and iPad Safari, Firefox,
// desktop Chrome on some systems) it loads a reader the shop serves itself
// (public/scanner/zxing_reader.wasm, copied by scripts/copy-scanner.mjs).
import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';

type Detector = {detect: (src: HTMLCanvasElement) => Promise<{rawValue: string}[]>};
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
    if (formats.length) {
      const det = new Native({formats});
      // Some phones list formats but then fail: test it once on a blank frame.
      const probe = document.createElement('canvas');
      probe.width = probe.height = 8;
      if (
        await det.detect(probe as never).then(
          () => true,
          () => false,
        )
      )
        return det;
    }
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
      {/* On the page itself, not inside the header: the header's blur would
          otherwise squeeze this full-screen window into the header strip. */}
      {open &&
        createPortal(
          <Scanner
            onClose={() => setOpen(false)}
            onCode={(c) => {
              setOpen(false);
              onCode(c);
            }}
          />,
          document.body,
        )}
    </>
  );
}

function Scanner({onClose, onCode}: {onClose: () => void; onCode: (c: string) => void}) {
  const video = useRef<HTMLVideoElement>(null);
  const [msg, setMsg] = useState('Starting the camera…');
  const [typed, setTyped] = useState('');
  // Shown when the browser won't start the video by itself (iPhone, iPad).
  const [needTap, setNeedTap] = useState(false);
  const [live, setLive] = useState(false);
  // The latest handler, so a re-render of the page doesn't restart the camera.
  const done = useRef(onCode);
  useEffect(() => {
    done.current = onCode;
  }, [onCode]);

  const start = () => {
    const v = video.current;
    if (!v) return;
    v.play().then(
      () => setNeedTap(false),
      () => setNeedTap(true),
    );
  };

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stop = false;
    const v = video.current;
    (async () => {
      if (!v) return;
      // Safari only plays a camera video inline when these are real attributes.
      v.muted = true;
      v.setAttribute('muted', '');
      v.setAttribute('playsinline', '');
      v.setAttribute('autoplay', '');
      if (!navigator.mediaDevices?.getUserMedia) {
        setMsg(
          window.isSecureContext
            ? 'This browser cannot use the camera. Type the numbers under the barcode instead.'
            : 'The camera only works on the secure (https) site. Type the barcode below.',
        );
        return;
      }
      try {
        stream = await navigator.mediaDevices
          .getUserMedia({
            video: {facingMode: {ideal: 'environment'}, width: {ideal: 1280}, height: {ideal: 720}},
            audio: false,
          })
          // Some cameras refuse the size: ask for any camera.
          .catch((e) => {
            if ((e as {name?: string})?.name === 'NotAllowedError') throw e;
            return navigator.mediaDevices.getUserMedia({video: true, audio: false});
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
      if (stop) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      v.srcObject = stream;
      await new Promise<void>((ok) => {
        if (v.readyState >= 1) return ok();
        v.addEventListener('loadedmetadata', () => ok(), {once: true});
        setTimeout(ok, 3000);
      });
      try {
        await v.play();
      } catch {
        setNeedTap(true);
      }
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
      // Read from a still of each frame: works the same in every browser.
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', {willReadFrequently: true});
      let waited = 0;
      while (!stop) {
        if (v.readyState >= 2 && v.videoWidth && ctx) {
          setLive(true);
          const scale = Math.min(1, 1280 / v.videoWidth);
          canvas.width = Math.round(v.videoWidth * scale);
          canvas.height = Math.round(v.videoHeight * scale);
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const found = await det.detect(canvas).catch(() => []);
          const code = found[0]?.rawValue?.trim();
          if (code) {
            navigator.vibrate?.(60);
            done.current(code);
            return;
          }
        } else if ((waited += 200) >= 2500 && v.paused) {
          setNeedTap(true);
        }
        await new Promise((r) => setTimeout(r, 200));
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
      if (v) v.srcObject = null;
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
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-black">
          <video
            ref={video}
            className="absolute inset-0 h-full w-full object-cover"
            autoPlay
            muted
            playsInline
          />
          {live && !needTap && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-6 top-1/2 h-24 -translate-y-1/2 rounded-lg border-2 border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]"
            />
          )}
          {needTap && (
            <button
              type="button"
              className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 font-semibold text-white"
              onClick={start}
            >
              <span className="rounded-full bg-white/20 px-4 py-2">Tap to start the camera</span>
            </button>
          )}
        </div>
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
