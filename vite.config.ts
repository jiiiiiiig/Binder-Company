import {readFileSync} from 'node:fs';
import vinext from 'vinext';
import {defineConfig,loadEnv} from 'vite';
import {isolationConfig} from './build/isolation-config.mjs';
import {workerObservability} from './build/worker-observability.mjs';
export default defineConfig(async({mode})=>{
 const isolated=await isolationConfig({...loadEnv(mode,process.cwd(),'BINDER_'),...process.env});
 process.env.WRANGLER_WRITE_LOGS='false';
 process.env.WRANGLER_LOG_PATH??='.wrangler/logs';
 process.env.MINIFLARE_REGISTRY_PATH??='.wrangler/registry';
 process.env.WRANGLER_REGISTRY_PATH??='.wrangler/registry';
 const {cloudflare}=await import('@cloudflare/vite-plugin');
 return {
  publicDir:isolated.publicDir,define:isolated.define,envPrefix:[],
  build:{sourcemap:false},
  server:{fs:{deny:['.env','.env.*','.dev.vars*','.git','supabase','docs','tests','work']},watch:{ignored:['**/.wrangler/**','**/work/**','**/dist/**']}},
  plugins:[vinext(),isolated.plugin,cloudflare({viteEnvironment:{name:'rsc',childEnvironments:['ssr']},config:{name:isolated.workerName,main:'./worker/index.ts',compatibility_date:'2026-05-22',compatibility_flags:['nodejs_compat'],assets:{binding:'ASSETS',run_worker_first:true},observability:workerObservability(isolated.config.target,isolated.siteId,JSON.parse(readFileSync('config/worker-observability.json','utf8')).production)}})],
 };
});


