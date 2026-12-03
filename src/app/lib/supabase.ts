import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Faux si l'app est compilée sans projet Supabase : comptes et synchro masqués. */
export const supabaseConfigured = Boolean(url && key);

export const supabase = createClient(url || 'https://placeholder.supabase.co', key || 'placeholder', {
  auth: { flowType: 'pkce', detectSessionInUrl: false, persistSession: true },
});

/** Termine une connexion à partir de l'URL de retour (code PKCE ou jetons dans le fragment). */
export async function completeAuth(href: string): Promise<'signed-in' | 'recovery' | null> {
  const u = new URL(href);
  const params = new URLSearchParams(u.search);
  const hash = new URLSearchParams(u.hash.slice(1));
  const type = params.get('type') ?? hash.get('type');
  const code = params.get('code');
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw error;
  } else if (hash.get('access_token') && hash.get('refresh_token')) {
    const { error } = await supabase.auth.setSession({
      access_token: hash.get('access_token')!,
      refresh_token: hash.get('refresh_token')!,
    });
    if (error) throw error;
  } else {
    const message = params.get('error_description') ?? hash.get('error_description');
    if (message) throw new Error(message);
    return null;
  }
  return type === 'recovery' ? 'recovery' : 'signed-in';
}
