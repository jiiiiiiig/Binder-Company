import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {DOMParser,XMLSerializer,type Element as XmlElement} from '@xmldom/xmldom';
import {unzipSync,strFromU8,zipSync,strToU8} from 'fflate';
import {researcherWorkbook} from '../app/hr/researcher-xlsx.ts';
import type {researcherData} from '../app/hr/researcher-data.ts';
Object.assign(globalThis,{DOMParser,XMLSerializer});
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
// CT_Worksheet particle sequence. A well-formed XML parser alone does not check it.
const order=['sheetPr','dimension','sheetViews','sheetFormatPr','cols','sheetData','sheetCalcPr','sheetProtection','protectedRanges','scenarios','autoFilter','sortState','dataConsolidate','customSheetViews','mergeCells','phoneticPr','conditionalFormatting','dataValidations','hyperlinks','printOptions','pageMargins','pageSetup','headerFooter','rowBreaks','colBreaks','customProperties','cellWatches','ignoredErrors','smartTags','drawing','legacyDrawing','legacyDrawingHF','picture','oleObjects','controls','webPublishItems','tableParts','extLst'];
function validate(bytes:Uint8Array){
 const files=unzipSync(bytes),xml=new DOMParser().parseFromString(strFromU8(files['xl/worksheets/sheet1.xml']),'application/xml');
 const children=Array.from(xml.documentElement!.childNodes).filter(node=>node.nodeType===1) as XmlElement[];
 const names=children.map(el=>el.localName!),ranks=names.map(name=>order.indexOf(name));
 assert.ok(ranks.every(rank=>rank>=0),names.join(','));
 assert.deepEqual(ranks,[...ranks].sort((a,b)=>a-b),'Excel requires sheetPr before dimension and views before columns/data');
 for(const name of order.filter(name=>name!=='cols'&&name!=='conditionalFormatting'))assert.ok(names.filter(value=>value===name).length<=1,`Duplicate ${name}`);
 assert.ok(xml.getElementsByTagNameNS(ns,'sheetData').length===1);
}
const template=readFileSync(new URL('../public/templates/researcher-clean.xlsx',import.meta.url));
function data(count:number):ReturnType<typeof researcherData>{return {title:'규격검증',months:['2026-01'],blocks:Array.from({length:count},(_,i)=>({employeeId:String(i),name:`검증${i}`,classification:'',cells:[Array.from({length:8},()=>({value:0,state:'confirmed' as const}))]})),issues:[],warnings:[],legacy:false,multiplier:false};}

test('배포 양식과 실제 내보내기는 Excel worksheet 요소 순서를 준수한다',()=>{
 validate(template);validate(researcherWorkbook(template,data(1)));validate(researcherWorkbook(template,data(16)));
});

test('예전 순서가 잘못된 양식과 sheetViews 없는 양식도 출력 시 올바른 순서로 정규화한다',()=>{
 const files=unzipSync(template),xml=new DOMParser().parseFromString(strFromU8(files['xl/worksheets/sheet1.xml']),'application/xml');
 const dimension=xml.getElementsByTagNameNS(ns,'dimension')[0];xml.documentElement!.insertBefore(dimension,xml.documentElement!.firstChild);
 const views=xml.getElementsByTagNameNS(ns,'sheetViews')[0];if(views)views.parentNode!.removeChild(views);
 // Keep all base style and cell records, including the original geometry.
 files['xl/worksheets/sheet1.xml']=strToU8(new XMLSerializer().serializeToString(xml));
 const output=researcherWorkbook(zipSync(files),data(1));validate(output);
 const actual=new DOMParser().parseFromString(strFromU8(unzipSync(output)['xl/worksheets/sheet1.xml']),'application/xml');
 assert.equal(actual.getElementsByTagNameNS(ns,'pane')[0].getAttribute('topLeftCell'),'F9');
});

