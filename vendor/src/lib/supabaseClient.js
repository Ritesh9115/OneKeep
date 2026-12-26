import { vendorSupabaseStorage } from './supabaseStorage';

let cachedClient = null;

export function isSupabaseConfigured() {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
}

// The SDK is only needed for Google sign-in and email links, so it loads on first use
export async function getSupabaseClient() {
  if (cachedClient) return cachedClient;
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return null;
  }
  const { createClient } = await import('@supabase/supabase-js');
  if (cachedClient) return cachedClient;
  cachedClient = createClient(url, anonKey, {
    auth: {
      storage: vendorSupabaseStorage,
      flowType: 'pkce',
      autoRefreshToken: false,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
  return cachedClient;
}
