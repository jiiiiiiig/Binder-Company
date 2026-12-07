import {readdir,readFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,relative,isAbsolute,dirname} from 'node:path';
import {createHash} from 'node:crypto';
export function checkedAssetPath(name) {
 if(typeof name!=='string'||!name||name.includes('\\')||name.split('/').some(part=>!part||part==='.'||part==='..')||isAbsolute(name))throw new Error('Asset path rejected');
 return name;
}
export async function preparePublicAssets(root,destination,approved,retired) {
 const base=resolve(root,'public'),target=resolve(destination),withheld=[],copied=[],excluded=[];
 for(const name of [...Object.keys(approved),...retired])checkedAssetPath(name);
 if(Object.keys(approved).some(name=>retired.includes(name)))throw new Error('Asset cannot be both approved and retired');
 await mkdir(target,{recursive:true});
 async function walk(dir=''){
  for(const item of await readdir(resolve(base,dir),{withFileTypes:true})){
   const name=[dir,item.name].filter(Boolean).join('/');checkedAssetPath(name);
   if(retired.includes(name)){excluded.push(`public/${name}`);continue;}
   if(item.isSymbolicLink())throw new Error('Public asset link rejected');
   if(item.isDirectory()){await walk(name);continue;}
   if(!/^[a-f0-9]{64}$/.test(approved[name]||'')){withheld.push(`public/${name}`);continue;}
   const data=await readFile(resolve(base,name));
   if(createHash('sha256').update(data).digest('hex')!==approved[name])throw new Error('Public asset digest mismatch');
   const output=resolve(target,name),suffix=relative(target,output);
   if(isAbsolute(suffix)||suffix.startsWith('..'))throw new Error('Asset output path rejected');
   await mkdir(dirname(output),{recursive:true});await copyFile(resolve(base,name),output);copied.push(name);
  }
 }
 await walk();
 if(Object.keys(approved).some(name=>!copied.includes(name)))throw new Error('Approved asset is missing');
 return {withheld:withheld.sort(),excluded:excluded.sort(),copied:copied.sort()};
}
