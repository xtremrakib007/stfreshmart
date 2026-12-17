// Standing orders: one of "My usual lists" repeated every week or every two
// weeks on a chosen day (standingOrders/{uid}, signed-in customers only).
// The day before, the shop sends a reminder; the link puts the list in the
// cart (/quick-order?standing=<id>) to check and place it as usual. The
// server (functions/repeat-orders.js) moves the date on after each order day.
'use client';
import {useEffect, useState} from 'react';
import {doc, onSnapshot, serverTimestamp, setDoc} from 'firebase/firestore';
import type {User} from 'firebase/auth';
import {db} from './firebase';
import {reportError} from './errors';
import type {ListItem} from './saved-lists';

export type Plan = {
  id: string;
  name: string;
  items: ListItem[];
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
  /** Every 1 or 2 weeks */
  every: 1 | 2;
  /** The next order day, YYYY-MM-DD */
  nextDate: string;
  active: boolean;
  lastRemindedFor?: string;
};
export const MAX_PLANS = 5;
export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The first `weekday` after today (at least tomorrow), as YYYY-MM-DD. */
export function firstDate(weekday: number, today = new Date()): string {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  d.setDate(d.getDate() + ((weekday - d.getDay() + 7) % 7));
  return ymd(d);
}

/** A readable date, e.g. "Mon 21 Dec". */
export function showDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

/** The visitor's standing orders and a function to replace them (signed in only). */
export function useStandingOrders(user: User | null) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!user) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- signed out
      setPlans([]);
      return;
    }
    return onSnapshot(
      doc(db, 'standingOrders', user.uid),
      (s) => {
        setError('');
        setPlans(s.exists() ? ((s.data().plans as Plan[]) || []).slice(0, MAX_PLANS) : []);
      },
      (e) => {
        reportError('standing:load', e);
        setError('Could not load your standing orders. Check your connection.');
      },
    );
  }, [user]);
  async function save(next: Plan[]) {
    if (!user) return;
    setPlans(next);
    try {
      await setDoc(doc(db, 'standingOrders', user.uid), {
        plans: next.slice(0, MAX_PLANS),
        updatedAt: serverTimestamp(),
      });
    } catch (e) {
      reportError('standing:save', e);
      setError('Could not save your standing order. Check your connection and try again.');
    }
  }
  return {plans, save, error};
}
