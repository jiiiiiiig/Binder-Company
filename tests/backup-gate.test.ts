import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir,mkdtemp,unlink,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { assertPreservation,backupInstallationRoot,verifyBackupProgram } from '../build/backup-gate.mjs';
const sha=(value:string)=>createHash('sha256').update(value).digest('hex');
test('company promotion cannot run the primary backup installation or authorize another company',()=>{
 const candidate={environment:'production',siteId:'company-b',origin:'https://b.example.invalid',projectRef:'b'.repeat(20),worker:'binder-b'};
 const site={primary:false,siteId:candidate.siteId,entry:{origin:candidate.origin,projectRef:candidate.projectRef,workerName:candidate.worker}};
 const profile=resolve(tmpdir(),'binder-backup-profile-fixture');
 const authorization={environment:'production',siteId:candidate.siteId,origin:candidate.origin,projectRef:candidate.projectRef,directory:resolve(profile,'Documents','BinderBackup-company-b')};
 assert.equal(backupInstallationRoot(candidate,authorization,profile,site),authorization.directory);
 for(const patch of [{siteId:undefined},{siteId:'company-c'},{origin:'https://a.example.invalid'},{projectRef:'a'.repeat(20)},{directory:resolve(profile,'Documents','BinderBackup')},{directory:resolve(profile,'Documents','BinderBackup-company-c')}])assert.throws(()=>backupInstallationRoot(candidate,{...authorization,...patch},profile,site));
 assert.throws(()=>backupInstallationRoot({...candidate,siteId:'../company-b'},authorization,profile,site));
 assert.throws(()=>backupInstallationRoot(candidate,authorization,profile,{...site,primary:true}));
 const primary={...candidate,siteId:undefined},primarySite={...site,primary:true},primaryAuthorization={...authorization,siteId:undefined,directory:resolve(profile,'Documents','BinderBackup')};
 assert.equal(backupInstallationRoot(primary,primaryAuthorization,profile,primarySite),primaryAuthorization.directory);
 assert.throws(()=>backupInstallationRoot(primary,authorization,profile,primarySite));
});
test('production promotion refuses stale or cross-environment preservation',()=>{
 const now=Date.parse('2026-11-03T10:00:00Z'),candidate={environment:'production',origin:'https://binder.example.invalid',projectRef:'p'.repeat(20)};
 const receipt={preservationVerified:true,environment:'production',origin:candidate.origin,projectRef:candidate.projectRef,encryptedSha256:'a'.repeat(64),databaseBackupAt:'2026-11-03T09:59:00Z',browserPreservedAt:'2026-11-01T09:00:00Z'};
 assert.equal(assertPreservation(candidate,receipt,now),receipt);
 for(const change of [{preservationVerified:false},{environment:'demo'},{projectRef:'d'.repeat(20)},{origin:'https://different.invalid'},{databaseBackupAt:'2026-11-03T07:00:00Z'},{databaseBackupAt:'2026-11-03T10:01:00Z'},{encryptedSha256:'not-a-digest'}])assert.throws(()=>assertPreservation(candidate,{...receipt,...change},now));
 assert.throws(()=>assertPreservation({...candidate,environment:'demo'},receipt,now));
});
test('only the reviewed backup executable and source bytes may read production credentials',async()=>{
 const root=await mkdtemp(resolve(tmpdir(),'binder-backup-gate-')),paths=['cli.py','engine.py','crypto_store.py','runtime/python/python.exe','runtime/python/python313._pth'],files=[];
 for(const path of paths){await mkdir(resolve(root,'program',path,'..'),{recursive:true});await writeFile(resolve(root,'program',path),'fixture');files.push({path:'app/'+path,sha256:sha('fixture'),bytes:7});}
 const packageId=sha(JSON.stringify(files));await writeFile(resolve(root,'installed-package.json'),JSON.stringify({packageId,files}));const approval={approved:true,freeOnly:true,maximumAdditionalCost:0,packageId};
 assert.equal(await verifyBackupProgram(root,approval),true);
 await writeFile(resolve(root,'program/unreviewed.py'),'fixture');await assert.rejects(verifyBackupProgram(root,approval));await unlink(resolve(root,'program/unreviewed.py'));
 await assert.rejects(verifyBackupProgram(root,{...approval,packageId:'b'.repeat(64)}));
 await writeFile(resolve(root,'program/cli.py'),'changed');await assert.rejects(verifyBackupProgram(root,approval));
 await writeFile(resolve(root,'program/cli.py'),'fixture');const changed=[...files,{path:'app/../../unreviewed',sha256:sha('fixture'),bytes:7}];await writeFile(resolve(root,'installed-package.json'),JSON.stringify({packageId,files:changed}));await assert.rejects(verifyBackupProgram(root,approval));
});
