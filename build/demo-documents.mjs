import {readFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function prepareDemoDocuments(root,destination,target){
 if(target!=='demo')return {copied:[],catalogSha256:''};
 const directory=resolve(root,'config/demo-documents'),review=JSON.parse(await readFile(resolve(root,'config/demo-documents.json'),'utf8'));
 const catalog=await readFile(resolve(directory,'catalog.json'));
 if(review.schemaVersion!==1||digest(catalog)!==review.catalogSha256||JSON.stringify(JSON.parse(catalog).files)!==JSON.stringify(review.files)||review.files.length!==48)throw new Error('Reviewed demo documents required');
 const copied=[];
 for(const item of [...review.files,{file:'catalog.json',sha256:review.catalogSha256}]){
  if(!/^(?:catalog\.json|insurance-2026-(?:0[1-9]|1[0-2])-(?:health|pension|employment|accident)\.pdf)$/.test(item.file)||!/^[a-f0-9]{64}$/.test(item.sha256))throw new Error('Demo document path rejected');
  const source=resolve(directory,item.file);if(digest(await readFile(source))!==item.sha256)throw new Error('Demo document digest mismatch');
  const output=resolve(destination,'demo-documents',item.file);await mkdir(dirname(output),{recursive:true});await copyFile(source,output);copied.push('demo-documents/'+item.file);
 }
 return {copied,catalogSha256:review.catalogSha256};
}
