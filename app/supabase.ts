import {createClient} from '@supabase/supabase-js';
import {environment} from './runtime-environment';
import {createIsolatedFetch} from './environment.mjs';
export const supabase = createClient(environment.supabaseUrl, environment.publishableKey, {
  global: {fetch: createIsolatedFetch(environment)},
  auth: {
    persistSession: true, autoRefreshToken: true, detectSessionInUrl: false,
    storageKey: `binder-auth:${environment.target}:${environment.projectRef}`,
    storage: {
      getItem: (key: string) => typeof window === 'undefined' ? null : window.sessionStorage.getItem(key),
      setItem: (key: string, value: string) => { if (typeof window !== 'undefined') window.sessionStorage.setItem(key, value); },
      removeItem: (key: string) => { if (typeof window !== 'undefined') window.sessionStorage.removeItem(key); },
    },
  },
});
