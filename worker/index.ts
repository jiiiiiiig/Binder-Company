import {environment,timelineStartYear} from '../app/runtime-environment';
import {securityHeaders} from '../app/environment.mjs';
/** Cloudflare Worker entry point for the vinext-starter template. */
import handler from "vinext/server/app-router-entry";

interface Env {
  ASSETS: Fetcher;

}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if(url.origin!==environment.origin)return new Response('Origin rejected',{status:421,headers:{'Cache-Control':'no-store'}});
    const protect=(response:Response)=>{
      const safe=new Response(response.body,response);
      for(const [key,value] of Object.entries(securityHeaders(environment)))safe.headers.set(key,value);
      return safe;
    };
    if(url.pathname==='/__binder/release')return protect(Response.json({environment:environment.target,sourceCommit:environment.sourceCommit,sourceTree:environment.sourceTree,templateSha256:process.env.NEXT_PUBLIC_BINDER_TEMPLATE_SHA256,migrationSetSha256:process.env.NEXT_PUBLIC_BINDER_MIGRATION_SET_SHA256,timelineStartYear}));

    if(['GET','HEAD'].includes(request.method)&&url.pathname!=='/_vinext/image'){
      const asset=await env.ASSETS.fetch(request);
      if(asset.status!==404)return protect(asset);
    }

    if(url.pathname==='/_vinext/image')return protect(new Response('Not found',{status:404}));

    return protect(await handler.fetch(request, env, ctx));
  },
};

export default worker;
