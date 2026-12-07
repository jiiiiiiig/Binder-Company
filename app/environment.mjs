const TARGETS = new Set(['demo', 'preview', 'production', 'local']);
const fail = code => { throw new Error(`Binder configuration rejected: ${code}`); };
export function validateRuntimeEnvironment(input) {
  const { target, origin, supabaseUrl, publishableKey, sourceCommit, sourceTree } = input;
  if (!TARGETS.has(target)) fail('target');
  if (!origin || !supabaseUrl || !publishableKey || !sourceCommit || !sourceTree) fail('missing-required-setting');
  let app, backend;
  try { app = new URL(origin); backend = new URL(supabaseUrl); } catch { fail('url'); }
  if (app.origin !== origin || app.username || app.password || backend.username || backend.password || backend.search || backend.hash || backend.pathname !== '/') fail('url-shape');
  if (!/^[a-f0-9]{40}$/.test(sourceCommit) || !/^[a-f0-9]{64}$/.test(sourceTree)) fail('source-version');
  if (!/^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(publishableKey)) fail('publishable-key-required');
  if (target === 'local') {
    if (!['localhost', '127.0.0.1'].includes(app.hostname) || app.protocol !== 'http:' || backend.origin !== 'http://127.0.0.1:54321') fail('local-only');
  } else {
    if (app.protocol !== 'https:' || backend.protocol !== 'https:') fail('https-required');
    if (!/^[a-z0-9]{20}$/.test(input.projectRef || '') || backend.origin !== `https://${input.projectRef}.supabase.co`) fail('project-pin');
  }
  return Object.freeze({ target, origin, supabaseUrl: backend.origin, publishableKey, sourceCommit, sourceTree, projectRef: target === 'local' ? 'local' : input.projectRef });
}
export function validateEnvironment(input, registry) {
  const config=validateRuntimeEnvironment({...input,projectRef:registry?.[input.target]?.projectRef});
  const {target,origin,supabaseUrl}=config;
  if(target!=='local') {
    const names=['demo','preview','production'];
    for (const name of names) {
      const entry = registry?.[name];
      if(name!==target&&!entry?.origin&&!entry?.projectRef)continue;
      if (!entry?.origin || !/^[a-z0-9]{20}$/.test(entry.projectRef || '') || !/^binder(?:-[a-z0-9-]+)?$/.test(entry.workerName || '')) fail('registry-incomplete');
      let registered;
      try { registered = new URL(entry.origin); } catch { fail('registry-origin'); }
      if (registered.origin !== entry.origin || registered.protocol !== 'https:' || registered.username || registered.password) fail('registry-origin');
    }
    if(target==='production'&&(!registry?.demo?.origin||!registry?.demo?.projectRef))fail('verified-demo-required');
    const entries = names.map(name=>registry?.[name]).filter(entry=>entry?.origin&&entry?.projectRef);
    if (new Set(entries.map(e => e.origin)).size !== entries.length || new Set(entries.map(e => e.workerName)).size !== entries.length) fail('shared-origin-or-worker');
    const productionRef=registry?.production?.projectRef;
    if (productionRef&&[registry?.demo?.projectRef,registry?.preview?.projectRef].includes(productionRef)) fail('shared-production-project');
    const entry = registry[target];
    if (origin !== entry.origin || supabaseUrl !== `https://${entry.projectRef}.supabase.co`) fail('target-mismatch');
  }
  return config;
}
export function assertBrowserOrigin(config, actualOrigin) {
  if (actualOrigin !== config.origin) fail('browser-origin');
}
export function createIsolatedFetch(config, transport = globalThis.fetch) {
  return (input, init = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.origin !== config.supabaseUrl || url.username || url.password) fail('backend-origin');
    return transport(input, { ...init, redirect: 'error', cache: 'no-store' });
  };
}
export function securityHeaders(config) {
  const websocket = config.supabaseUrl.replace(/^http/, 'ws');
  return {
    'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': `default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ${config.supabaseUrl} ${websocket}; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`,
    'X-Binder-Commit': config.sourceCommit, 'X-Binder-Source': config.sourceTree, 'X-Binder-Environment': config.target,
  };
}
