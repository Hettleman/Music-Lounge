// supabase.js — shared Supabase client (browser, anon/publishable key)
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing Supabase config. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file.'
  );
}

// detectSessionInUrl (default: true) reads the tokens Supabase appends to the
// URL after an email-confirmation / magic-link redirect and establishes the
// session automatically, which then triggers onAuthStateChange.
export const supabase = createClient(supabaseUrl, supabaseAnonKey);
