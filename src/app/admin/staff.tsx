'use client';
import {useEffect, useState} from 'react';
import {collection, onSnapshot} from 'firebase/firestore';
import {httpsCallable} from 'firebase/functions';
import {db, fns} from '@/lib/firebase';
import {errorMessage, reportError} from '@/lib/errors';
import type {Role} from '@/lib/types';
import {STAFF_ROLES, staffRoleOf, type StaffRole} from '@/lib/staff-roles';

type StaffUser = {
  id: string;
  name?: string;
  email?: string;
  role?: Role;
  staffRole?: string;
  active?: boolean;
};
/** What each job role sees and does (as functions/staff-roles.js). */
const DOES: Record<StaffRole, string> = {
  sr: 'Orders (view), customer chats, products (view).',
  office: 'Orders (all steps and cancel), chats, products (view), stock history.',
  rm: 'Orders (all steps and cancel), chats, products (view), stock history.',
  storeman: 'Orders: prepare and mark ready. Products and stock history (view). No chats.',
  delivery: 'Orders: dispatch and mark delivered. Nothing else.',
};
const ROLE_KEYS = Object.keys(STAFF_ROLES) as StaffRole[];
type CallResult = {link?: string} | null | undefined;
const call = (n: string, d: unknown) =>
  httpsCallable<unknown, CallResult>(fns, n)(d).then((r) => r.data);
export function Staff() {
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [f, setF] = useState({name: '', email: '', phone: '', job: 'sr'});
  const [msg, setMsg] = useState('');
  const [link, setLink] = useState('');
  useEffect(
    () =>
      onSnapshot(
        collection(db, 'users'),
        (s) => setUsers(s.docs.map((d) => ({id: d.id, ...d.data()}) as StaffUser)),
        (e) => {
          reportError('admin:staff', e);
          setMsg('Could not load staff accounts. Reload the page to try again.');
        },
      ),
    [],
  );
  const run = async (fn: () => Promise<CallResult>) => {
    setMsg('');
    setLink('');
    try {
      const r = await fn();
      if (r?.link) {
        setLink(r.link);
        setMsg('Send this link to the staff member so they can set a password.');
      }
    } catch (e) {
      setMsg(errorMessage(e, 'Something went wrong.'));
    }
  };
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="space-y-2">
        <h2 className="font-bold">Add staff account</h2>
        {(['name', 'email', 'phone'] as const).map((k) => (
          <input
            key={k}
            className="inp"
            placeholder={k}
            value={f[k]}
            onChange={(e) => setF({...f, [k]: e.target.value})}
          />
        ))}
        <label className="block text-sm">
          <span className="text-xs text-ink/60">Job role</span>
          <select className="inp" value={f.job} onChange={(e) => setF({...f, job: e.target.value})}>
            {ROLE_KEYS.map((k) => (
              <option key={k} value={k}>
                {STAFF_ROLES[k]}
              </option>
            ))}
            <option value="admin">Admin (everything)</option>
          </select>
        </label>
        <p className="text-xs text-ink/60">
          {f.job === 'admin'
            ? 'Everything, including products, prices, staff and settings.'
            : DOES[f.job as StaffRole]}
        </p>
        <button
          className="btn"
          onClick={() =>
            run(async () => {
              const {job, ...rest} = f;
              const r = await call(
                'createStaff',
                job === 'admin'
                  ? {...rest, role: 'admin'}
                  : {...rest, role: 'staff', staffRole: job},
              );
              setF({name: '', email: '', phone: '', job: 'sr'});
              return r;
            })
          }
        >
          Create account
        </button>
        {msg && (
          <p role="status" className="text-sm">
            {msg}
          </p>
        )}
        {link && (
          <textarea readOnly className="inp h-24" value={link} onFocus={(e) => e.target.select()} />
        )}
      </div>
      <ul className="divide-y divide-line rounded-lg border border-line bg-white">
        {users
          .filter((u) => u.role === 'staff' || u.role === 'admin' || u.role === 'catalogue')
          .map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-2 p-3 text-sm">
              <span className="min-w-0 flex-1">
                {u.name} · {u.email}
                {u.role === 'admin' && ' · Admin'}
                {u.role === 'catalogue' && ' · Sales App catalogue'}
                {!u.active && ' (disabled)'}
              </span>
              {u.role === 'staff' && (
                <select
                  className="inp w-auto py-1 text-xs"
                  aria-label="Job role"
                  value={staffRoleOf(u)}
                  onChange={(e) =>
                    run(() => call('setStaffRole', {uid: u.id, staffRole: e.target.value}))
                  }
                >
                  {ROLE_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {STAFF_ROLES[k]}
                    </option>
                  ))}
                </select>
              )}
              <button
                className="underline"
                onClick={() => run(() => call('resetStaffPassword', {uid: u.id}))}
              >
                Reset password
              </button>
              <button
                className="underline"
                onClick={() => run(() => call('setStaffActive', {uid: u.id, active: !u.active}))}
              >
                {u.active ? 'Disable' : 'Enable'}
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}
