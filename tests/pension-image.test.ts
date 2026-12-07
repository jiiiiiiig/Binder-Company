import test from 'node:test';import assert from 'node:assert/strict';
import {readPensionImage,confirmImagePension,type ImagePensionDraft,type OcrRectangle} from '../app/hr/pension-image.ts';
import {insuranceNameMapping} from '../app/hr/name-links.ts';
import {buildRedactionPlan} from '../app/hr/evidence.ts';
const columns=[30,60,110,200,290,380,470,570],header=['순번','성명','생년월일','기준소득월액(원)','연금보험료(원)','근로자기여금(원)','사용자부담금(원)'];
function fixture(page=0,options:{broken?:boolean;title?:string;missingAmount?:boolean;wrongTotal?:boolean}={}){
 const width=600,height=800,data=new Uint8ClampedArray(width*height*4).fill(255),ink=(x:number,y:number)=>{for(let c=0;c<3;c++)data[(y*width+x)*4+c]=0;};
 for(const y of [30,70,120,145,170,195])for(let x=30;x<=570;x++)ink(x,y);
 for(const x of columns)for(let y=120;y<=195;y++)if(!(options.broken&&x===110&&y>145))ink(x,y);
 for(const y of [155,180])for(const x of [45,80,150,240,330,420,510])ink(x,y);
 const values=[['1','예시가','PRIVATE_DOB_NOT_TO_RETAIN','PRIVATE_INCOME_NOT_TO_RETAIN','40000','20000','20000'],['2','예시나','PRIVATE_DOB_NOT_TO_RETAIN','PRIVATE_INCOME_NOT_TO_RETAIN','0','0','0']];if(page)for(let i=0;i<values.length;i++){values[i][0]=String(page*2+i+1);values[i][1]=i?'예시라':'예시다';}
 if(options.missingAmount)values[0][5]='';if(options.wrongTotal)values[0][4]='41000';
 const read=async(rect:OcrRectangle)=>{const x=(rect.left+rect.right)/2,y=(rect.top+rect.bottom)/2;if(y<100)return {text:options.title??'2024년03월 국민연금 보험료 결정내역서',confidence:95};const col=columns.findIndex((left,i)=>x>left&&x<columns[i+1]);return {text:y<145?header[col]:values[Math.floor((y-145)/25)]?.[col]??'',confidence:95};};
 return {image:{width,height,data},scale:1,read};
}
async function draft(options:Parameters<typeof fixture>[1]={}):Promise<ImagePensionDraft>{const result=await readPensionImage(fixture(0,options));return {month:result.context.month,pages:[result.page],columns:[result.context.columns],rows:result.rows.map(row=>({...row,page:0}))};}

test('image pension stays a review draft; explicit confirmation preserves zero and saved document-name links',async()=>{
 const value=await draft();assert.equal(value.month,'2024-03');assert.equal(value.rows.length,2);assert.throws(()=>confirmImagePension(value,value.rows,false));
 const parsed=confirmImagePension(value,value.rows,true);assert.equal(parsed.recognition,'image');assert.equal(parsed.people.length,2);assert.deepEqual(parsed.people[0].source,{type:'pension',employee:20000,employer:20000});assert.deepEqual(parsed.people[1].source,{type:'pension',employee:0,employer:0});
 assert.doesNotMatch(JSON.stringify(parsed),/PRIVATE_DOB|PRIVATE_INCOME/);assert.deepEqual(insuranceNameMapping(parsed.people,[{id:'employee-a',name:'직원A'},{id:'employee-b',name:'예시나'}],[{documentName:'예시가',employeeId:'employee-a'}]),{'row-1':'employee-a','row-2':'employee-b'});
 const plan=buildRedactionPlan(parsed.pages,parsed.people.flatMap(p=>p.fragments.map(f=>({...f,employeeId:p.key}))),['row-1']);assert.equal(plan[0].masks.length,1);assert.equal(plan[0].masks[0].y,170);
});
test('missing/ambiguous amounts and inconsistent totals require correction, with no missing-to-zero conversion',async()=>{
 for(const options of [{missingAmount:true},{wrongTotal:true}]){const value=await draft(options);if(options.missingAmount)assert.equal(value.rows[0].employee,null);assert.throws(()=>confirmImagePension(value,value.rows,true));const corrected=value.rows.map((row,i)=>i?row:{...row,total:40000,employee:20000,employer:20000});assert.equal(confirmImagePension(value,corrected,true).people.length,2);}
});
test('confirmation cannot omit, duplicate or relocate source rows and duplicate names are rejected',async()=>{
 const value=await draft();assert.throws(()=>confirmImagePension(value,value.rows.slice(1),true));assert.throws(()=>confirmImagePension(value,[value.rows[0],value.rows[0]],true));assert.throws(()=>confirmImagePension(value,value.rows.map(row=>({...row,name:'같은이름'})),true));
 const tampered=value.rows.map(row=>({...row,page:99,top:0,bottom:1})),parsed=confirmImagePension(value,tampered,true);assert.equal(parsed.people[0].fragments[0].page,0);assert.equal(parsed.people[0].fragments[0].top,145);
});
test('multi-page image rows retain original pages and a changed month/grid cannot be silently combined',async()=>{
 const first=await readPensionImage(fixture()),second=await readPensionImage({...fixture(1),previous:first.context});assert.equal(second.rows[0].key,'row-3');
 const value={month:first.context.month,pages:[first.page,second.page],columns:[first.context.columns,second.context.columns],rows:[...first.rows.map(r=>({...r,page:0})),...second.rows.map(r=>({...r,page:1}))]};assert.deepEqual(confirmImagePension(value,value.rows,true).people.map(p=>p.fragments[0].page),[0,0,1,1]);
 await assert.rejects(readPensionImage({...fixture(1,{title:'2024년04월 국민연금보험료결정내역서'}),previous:first.context}));await assert.rejects(readPensionImage(fixture(0,{broken:true})));await assert.rejects(readPensionImage(fixture(0,{title:'문서가 다른 자료'})));
});
