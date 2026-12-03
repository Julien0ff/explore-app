// @ts-nocheck — ancienne interface (mobile), voir src/legacy/entry.tsx
import { createClient } from '@supabase/supabase-js';
import type { Profile, HistoryItem, Bookmark } from '../types';

export type { Profile, HistoryItem, Bookmark };

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn('Missing Supabase environment variables. Features requiring backend will not work.');
}

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder'
);
