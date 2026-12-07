import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

/** Generate schema only. No transport, users, company records or credentials. */
export async function makeFreshSchema(root=process.cwd()){
 const plan=JSON.parse(await readFile(resolve(root,'supabase/schema-plan.json'),'utf8'));
 const parts=[];
 for(const name of plan.baselineOrder){
  if(!/^\d{8}_[a-z_]+\.sql$/.test(name))throw new Error('Schema plan path rejected');
  const source=await readFile(resolve(root,'supabase/migrations',name),'utf8');
  parts.push(`-- Source: ${name}\n`+source.replace(/^\s*(?:begin|commit);\s*$/gmi,''));
 }
 return `-- FRESH EMPTY ISOLATED DATABASE ONLY. Separate review and approval required.\nbegin;
do $$ begin
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m','f','S')) then raise exception 'Empty public schema required'; end if;
 if exists(select 1 from auth.users) or exists(select 1 from storage.objects) or exists(select 1 from storage.buckets) then raise exception 'Fresh isolated Auth and Storage required'; end if;
end $$;
${parts.join('\n')}
commit;\n`;
}
