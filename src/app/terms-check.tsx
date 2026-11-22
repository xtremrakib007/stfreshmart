'use client';
// "I agree to the Terms & Conditions and Privacy Notice", for sign-up and checkout.
import Link from 'next/link';

/** Same as TERMS_VERSION in functions/index.js. */
export const TERMS_VERSION = '2026-11-23';
export const TERMS_DATE = '23 November 2026';

export function TermsCheck({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 shrink-0 accent-brine"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        required
      />
      <span>
        I agree to the{' '}
        <Link href="/terms" target="_blank" className="font-semibold text-brine underline">
          Terms & Conditions
        </Link>{' '}
        and{' '}
        <Link href="/terms#privacy" target="_blank" className="font-semibold text-brine underline">
          Privacy Notice
        </Link>
        .
      </span>
    </label>
  );
}
