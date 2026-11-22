'use client';
// "Install app": the shop on the home screen like an app. Android and desktop
// Chrome/Edge offer it straight away; on iPhone and iPad we show how to add it
// from Safari's Share menu. Hidden once the shop is running as the app.
import {useEffect, useState} from 'react';

type InstallPrompt = Event & {prompt: () => Promise<void>; userChoice: Promise<{outcome: string}>};

const standalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & {standalone?: boolean}).standalone === true);
const isIos = () =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/** Registers the service worker once (every page, quietly). */
export function useServiceWorker() {
  useEffect(() => {
    if (!('serviceWorker' in navigator) || location.hostname === 'localhost') return;
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
}

export function InstallApp({
  className = '',
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [ios, setIos] = useState(false);
  const [help, setHelp] = useState(false);
  const [done, setDone] = useState(false);
  useServiceWorker();

  useEffect(() => {
    if (standalone()) return;
    const offer = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPrompt);
    };
    const installed = () => {
      setDone(true);
      setPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', offer);
    window.addEventListener('appinstalled', installed);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser check after the first render
    setIos(isIos());
    return () => {
      window.removeEventListener('beforeinstallprompt', offer);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  if (done || (!prompt && !ios)) return null;
  return (
    <>
      <button
        className={
          'inline-flex items-center gap-1.5 rounded-lg border border-brine/40 bg-white px-2.5 py-1.5 text-sm font-semibold text-brine hover:bg-frost ' +
          className
        }
        aria-label="Install app"
        onClick={async () => {
          if (prompt) {
            await prompt.prompt();
            const r = await prompt.userChoice.catch(() => ({outcome: ''}));
            if (r.outcome === 'accepted') setDone(true);
            setPrompt(null);
          } else setHelp(true);
        }}
      >
        <span aria-hidden>📲</span>
        <span className={compact ? 'hidden sm:inline' : ''}>Install app</span>
      </button>
      {help && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install the app"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
          onClick={() => setHelp(false)}
        >
          <div
            className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-5 text-sm shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-base font-bold">Install the app</p>
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>Tap the Share button in Safari (the square with an arrow).</li>
              <li>Choose “Add to Home Screen”.</li>
              <li>Tap “Add”. The shop opens from your home screen like an app.</li>
            </ol>
            <button className="btn w-full" onClick={() => setHelp(false)}>
              OK
            </button>
          </div>
        </div>
      )}
    </>
  );
}
