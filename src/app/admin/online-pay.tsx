'use client';
// Admin → Settings → Online payment (Billplz: FPX online banking, cards and
// e-wallets). The keys go to private/billplz (admins and the server only);
// settings.onlinePay shows the choice at checkout.
import {useEffect, useState} from 'react';
import {doc, getDoc, setDoc} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {SITE} from '@/lib/site';
import {errorMessage, reportError} from '@/lib/errors';

type Cfg = {
  enabled?: boolean;
  apiKey?: string;
  collectionId?: string;
  xSignatureKey?: string;
  sandbox?: boolean;
  siteUrl?: string;
};

export function OnlinePay() {
  const [cfg, setCfg] = useState<Cfg>({});
  const [apiKey, setApiKey] = useState('');
  const [sigKey, setSigKey] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    getDoc(doc(db, 'private', 'billplz'))
      .then((s) => setCfg(s.exists() ? (s.data() as Cfg) : {}))
      .catch((e) => reportError('admin:billplz:load', e));
  }, []);

  async function save() {
    setMsg('');
    const next: Cfg = {
      enabled: !!cfg.enabled,
      collectionId: (cfg.collectionId || '').trim(),
      sandbox: !!cfg.sandbox,
      siteUrl: (cfg.siteUrl || SITE).trim().replace(/\/$/, ''),
      // Blank key boxes keep the saved keys.
      apiKey: apiKey.trim() || cfg.apiKey || '',
      xSignatureKey: sigKey.trim() || cfg.xSignatureKey || '',
    };
    if (next.enabled && (!next.apiKey || !next.collectionId || !next.xSignatureKey))
      return setMsg('Enter the API key, collection ID and X Signature key to switch it on.');
    if (!/^https:\/\//.test(next.siteUrl || ''))
      return setMsg('Shop address must start with https://');
    try {
      await setDoc(doc(db, 'private', 'billplz'), next);
      await setDoc(doc(db, 'settings', 'main'), {onlinePay: !!next.enabled}, {merge: true});
      setCfg(next);
      setApiKey('');
      setSigKey('');
      setMsg(
        next.enabled ? 'Saved: online payment is on at checkout.' : 'Saved: online payment is off.',
      );
    } catch (e) {
      reportError('admin:billplz:save', e);
      setMsg('Could not save: ' + errorMessage(e, 'check your connection.'));
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-line p-3">
      <p className="font-semibold">
        Online payment (Billplz: FPX online banking, cards, e-wallets)
      </p>
      <p className="text-xs text-ink/60">
        Open an account at billplz.com, make a collection, then copy the keys from Billplz →
        Settings. In Billplz, set the X Signature key on. Payments are confirmed automatically.
      </p>
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox"
          checked={!!cfg.enabled}
          onChange={(e) => setCfg({...cfg, enabled: e.target.checked})}
        />
        Offer online payment at checkout
      </label>
      <input
        className="inp font-mono"
        type="password"
        autoComplete="off"
        placeholder={cfg.apiKey ? 'API secret key: saved (type to change)' : 'API secret key'}
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
      />
      <input
        className="inp font-mono"
        placeholder="Collection ID, e.g. inbmmepb"
        value={cfg.collectionId || ''}
        onChange={(e) => setCfg({...cfg, collectionId: e.target.value})}
      />
      <input
        className="inp font-mono"
        type="password"
        autoComplete="off"
        placeholder={
          cfg.xSignatureKey ? 'X Signature key: saved (type to change)' : 'X Signature key'
        }
        value={sigKey}
        onChange={(e) => setSigKey(e.target.value)}
      />
      <input
        className="inp"
        placeholder="Shop address, e.g. https://sairahtrading.my"
        value={cfg.siteUrl || ''}
        onChange={(e) => setCfg({...cfg, siteUrl: e.target.value})}
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={!!cfg.sandbox}
          onChange={(e) => setCfg({...cfg, sandbox: e.target.checked})}
        />
        Test mode (Billplz sandbox: no real money)
      </label>
      <button className="btn" type="button" onClick={save}>
        Save online payment
      </button>
      {msg && <p className="text-sm">{msg}</p>}
    </div>
  );
}
