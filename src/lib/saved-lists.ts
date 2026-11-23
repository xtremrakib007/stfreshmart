// "My usual lists": named shopping lists a customer reuses (quantities by
// product and unit). Signed-in customers keep them in savedLists/{uid} so
// they follow the account to any device; guests keep them in this browser.
'use client';
import {useEffect, useState} from 'react';
import {doc, onSnapshot, serverTimestamp, setDoc} from 'firebase/firestore';
import type {User} from 'firebase/auth';
import {db} from './firebase';
import {reportError} from './errors';

export type ListItem = {sku: string; unit: 'PCS' | 'CTN'; qty: number};
export type SavedList = {id: string; name: string; items: ListItem[]};
export const MAX_LISTS = 10;
export const MAX_ITEMS = 150;
const KEY = 'fh-lists';

const clean = (lists: SavedList[]): SavedList[] =>
  lists.slice(0, MAX_LISTS).map((l) => ({
    id: String(l.id).slice(0, 40),
    name: String(l.name || 'My list').slice(0, 60),
    items: (l.items || [])
      .filter((i) => i && i.sku && i.qty > 0)
      .slice(0, MAX_ITEMS)
      .map((i) => ({
        sku: String(i.sku).slice(0, 100),
        unit: i.unit === 'CTN' ? 'CTN' : 'PCS',
        qty: Math.min(99999, Math.floor(i.qty)),
      })),
  }));

const readLocal = (): SavedList[] => {
  try {
    return clean(JSON.parse(localStorage.getItem(KEY) || '[]'));
  } catch {
    return [];
  }
};

/** The visitor's saved lists and a function to replace them. */
export function useSavedLists(user: User | null) {
  const [lists, setLists] = useState<SavedList[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!user) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage
      setLists(readLocal());
      return;
    }
    return onSnapshot(
      doc(db, 'savedLists', user.uid),
      (s) => {
        setError('');
        setLists(s.exists() ? clean((s.data().lists as SavedList[]) || []) : []);
      },
      (e) => {
        reportError('lists:load', e);
        setError('Could not load your lists. Check your connection.');
      },
    );
  }, [user]);

  async function save(next: SavedList[]) {
    const c = clean(next);
    setLists(c);
    if (!user) {
      try {
        localStorage.setItem(KEY, JSON.stringify(c));
      } catch {}
      return;
    }
    try {
      await setDoc(doc(db, 'savedLists', user.uid), {lists: c, updatedAt: serverTimestamp()});
    } catch (e) {
      reportError('lists:save', e);
      setError('Could not save your list. Check your connection and try again.');
    }
  }
  return {lists, save, error};
}

export const newListId = () => Math.random().toString(36).slice(2, 10);
