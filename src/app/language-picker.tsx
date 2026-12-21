'use client';
// The language choice, at the bottom of every page (in the footer).
// Hidden until the shop turns a language on (or someone is already reading
// one); admins review the others from Admin → Settings.
import {useEffect, useState} from 'react';
import {useStore} from '@/lib/store';
import {loadLanguages, pickerLanguages, type Languages} from '@/lib/lang';

const Globe = (
  <svg
    viewBox="0 0 24 24"
    className="h-4 w-4 shrink-0"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    aria-hidden
  >
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
  </svg>
);

export function LanguagePicker() {
  const {settings, role} = useStore();
  // Languages load once the page is up (English needs nothing but the picker).
  const [i18n, setI18n] = useState<Languages | null>(null);
  useEffect(() => {
    loadLanguages()
      .then(setI18n)
      .catch(() => setI18n(null));
  }, []);
  const turnedOn = settings.languages || [];
  const langs =
    i18n && (turnedOn.length > 0 || i18n.lang !== 'en')
      ? pickerLanguages(i18n, turnedOn, role === 'admin')
      : [];
  if (!i18n || langs.length < 2) return null;
  return (
    <label className="inline-flex items-center gap-2 text-white/70">
      {Globe}
      <select
        aria-label="Language"
        translate="no"
        className="rounded border border-white/20 bg-ink px-2 py-1 text-xs text-white"
        value={i18n.lang}
        onChange={(e) => i18n.set(e.target.value)}
      >
        {langs.map((l) => (
          <option key={l.code} value={l.code}>
            {l.checked ? l.native : `${l.native} (not checked yet)`}
          </option>
        ))}
      </select>
    </label>
  );
}
