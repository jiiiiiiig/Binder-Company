import {readFile,readdir} from 'node:fs/promises';
export async function workspaceSources(){
 const directory=new URL('../../app/workspace/',import.meta.url);
 async function walk(url){let text='';for(const item of await readdir(url,{withFileTypes:true})){const child=new URL(item.name+(item.isDirectory()?'/':''),url);if(item.isDirectory())text+=await walk(child);else if(/\.tsx?$/.test(item.name))text+=await readFile(child,'utf8');}return text;}
 return walk(directory);
}
export async function compatibilityStyles(){
 const directory=new URL('../../app/styles/',import.meta.url),index=await readFile(new URL('compatibility.css',directory),'utf8');
 return (await Promise.all([...index.matchAll(/@import\s+["']([^"']+)["']/g)].map(m=>readFile(new URL(m[1],directory),'utf8')))).join('\n');
}
