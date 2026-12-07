import {createHash} from 'node:crypto';
const hash=value=>createHash('sha256').update(value).digest('hex');
/** A new company's reviewed static 503 setup page is not a legacy ERP release. */
export function assertBootstrapBaseline({metadata,approval,proof,source,primary}){
 const reject=()=>{throw Error('Reviewed company bootstrap baseline required');};
 if(primary||!metadata?.siteId||approval?.initialCompanyLaunchApproved!==true||approval?.staticSetupBaselineOnly!==true)reject();
 if(proof?.siteId!==metadata.siteId||proof.worker!==metadata.worker||proof.versionId!==metadata.versionId||proof.applicationRelease!==false||proof.noDatabaseConnection!==true||proof.noPrivateKeyInWorker!==true||proof.knownSourceVerified!==true||proof.sourceSha256!==hash(source))reject();
 for(const key of ['origin','projectRef','accountId'])if(!metadata[key]||proof[key]!==metadata[key])reject();
 // The Worker itself may only return one known static page. It cannot access
 // a database, request, environment binding, file or network service.
 const match=source.match(/^const page=(.+);\nexport default \{fetch\(\)\{return new Response\(page,\{status:503,headers:(.+)\}\);\}\};\n$/);
 if(!match)reject();
 let page,headers;try{page=JSON.parse(match[1]);headers=JSON.parse(match[2]);}catch{reject();}
 if(typeof page!=='string'||!page.startsWith('<!doctype html>')||headers['cache-control']!=='no-store'||headers['content-type']!=='text/html; charset=utf-8'||!/default-src 'none'/.test(headers['content-security-policy']||'')||/sb_secret_|GOCSPX-|-----BEGIN .*PRIVATE KEY-----|service_role/.test(source))reject();
 if(proof.pageSha256!==hash(page))reject();
 return {kind:'reviewed-static-company-setup',sourceSha256:proof.sourceSha256,pageSha256:proof.pageSha256,applicationSourceCommitKnown:false,noDatabaseConnection:true};
}
