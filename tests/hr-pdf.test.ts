import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readAllPdfPages} from '../app/hr/pdf-geometry.ts';
import {parseInsuranceLayout,type PdfLayoutPage} from '../app/hr/pdf-layout.ts';

test('PDF reader visits all pages including the last, and aborts instead of importing partial data',async()=>{
 const visited:number[]=[],cleaned:number[]=[];
 const doc={numPages:4,getPage:async(n:number)=>{visited.push(n);return {getViewport:()=>({width:600,height:800,transform:[1,0,0,1,0,0]}),getTextContent:async()=>({items:[{str:`page-${n}`,transform:[1,0,0,10,10,20],width:20}]}),getOperatorList:async()=>({fnArray:[],argsArray:[]}),cleanup:()=>cleaned.push(n)}}};
 const pages=await readAllPdfPages(doc,{});assert.deepEqual(visited,[1,2,3,4]);assert.deepEqual(cleaned,[1,2,3,4]);assert.equal(pages[3].text[0].text,'page-4');
 await assert.rejects(readAllPdfPages({...doc,getPage:async(n)=>{if(n===3)throw Error('page 3 unreadable');return doc.getPage(n);}},{}),/page 3/);
});

function employmentPage(name:string):PdfLayoutPage{
 const text=(text:string,x:number,y:number,width=45)=>({text,x,y,width,height:10});
 return {width:400,height:300,text:[text('(고용)근로자내역',10,0),text('부과년도:',10,20),text('2026년',65,20),text('부과월:',150,20),text('9월',205,20),text('근로자명',35,60),text('보험료합계',180,60),text(name,35,120),...['0','0','0','0'].map((v,i)=>text(v,190,105+i*16,10))],lines:[...[20,150,300].map(x=>({x1:x,y1:50,x2:x,y2:185})),...[50,100,185].map(y=>({x1:20,y1:y,x2:300,y2:y}))]};
}
test('all insurance pages contribute employees, preserving explicit zero premiums',()=>{
 const parsed=parseInsuranceLayout([employmentPage('가상가'),employmentPage('가상나'),employmentPage('가상다')],'employment');
 assert.equal(parsed.month,'2026-09');assert.deepEqual(parsed.people.map(p=>p.name),['가상가','가상나','가상다']);
 assert.deepEqual(parsed.people.map(p=>p.fragments[0].page),[0,1,2]);
 assert.deepEqual(parsed.people[2].source,{type:'employment',employeeUnemployment:0,employerUnemployment:0,employerSupport:0});
});
