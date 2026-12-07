import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
try{
 const root=process.cwd(),require=createRequire(await realpath(resolve('node_modules/tesseract.js/package.json'))),core=dirname(require.resolve('tesseract.js-core/package.json'));
 const tesseract=JSON.parse(await readFile('node_modules/tesseract.js/package.json','utf8')),corePackage=JSON.parse(await readFile(resolve(core,'package.json'),'utf8'));if(tesseract.version!=='7.0.0'||corePackage.version!=='7.0.0')throw 0;
 const inputs=[{source:'node_modules/tesseract.js/dist/worker.min.js',target:'worker.min.js',package:'tesseract.js@7.0.0'},{source:'node_modules/tesseract.js/LICENSE.md',target:'TESSERACT-LICENSE.txt',package:'tesseract.js@7.0.0'},{source:resolve(core,'LICENSE'),target:'CORE-LICENSE.txt',package:'tesseract.js-core@7.0.0'}];
 for(const mode of ['','-simd','-relaxedsimd'])for(const suffix of ['','-lstm']){const name='tesseract-core'+mode+suffix+'.wasm.js';inputs.push({source:resolve(core,name),target:'core/'+name,package:'tesseract.js-core@7.0.0'});}
 for(const lang of ['kor','eng']){const p=JSON.parse(await readFile('node_modules/@tesseract.js-data/'+lang+'/package.json','utf8'));if(p.version!=='1.0.0')throw 0;inputs.push({source:'node_modules/@tesseract.js-data/'+lang+'/4.0.0_best_int/'+lang+'.traineddata.gz',target:'lang/'+lang+'.traineddata.gz',package:'@tesseract.js-data/'+lang+'@1.0.0 / 4.0.0_best_int'});}
 const files=[];
 for(const input of inputs){const data=await readFile(input.source),target='ocr/v7/'+input.target;if(data.length>25*1024*1024)throw 0;await mkdir(dirname(resolve('public',target)),{recursive:true});try{await writeFile(resolve('public',target),data,{flag:'wx'});}catch(error){if(error.code!=='EEXIST'||!(await readFile(resolve('public',target))).equals(data))throw 0;}files.push({path:target,sha256:createHash('sha256').update(data).digest('hex'),bytes:data.length,package:input.package});}
 const record={version:1,runtime:'tesseract.js@7.0.0',modelFamily:'4.0.0_best_int',publicRuntimeAndModelsOnly:true,privateDocumentsIncluded:false,upstream:'https://github.com/naptha/tesseract.js',modelUpstream:'https://github.com/naptha/tessdata',license:'Apache-2.0',files};await writeFile('config/ocr-assets.json',JSON.stringify(record,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({prepared:true,publicAssets:files.length,totalBytes:files.reduce((n,f)=>n+f.bytes,0),privateDocumentsIncluded:false}));
}catch{console.log(JSON.stringify({passed:false,phase:'prepare-pinned-public-ocr-assets',rawOutputWithheld:true}));process.exitCode=1;}
