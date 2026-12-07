import {unzipSync,zipSync,strFromU8,strToU8} from 'fflate';
import type {researcherData,ResearcherCell} from './researcher-data';
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const elements=(node:Node)=>Array.from(node.childNodes).filter(n=>n.nodeType===1) as Element[];
/** Uses the audited basic form; only cell content, status fills and repeated blocks change. */
export function researcherWorkbook(template:Uint8Array,data:ReturnType<typeof researcherData>):Uint8Array{
 const files=unzipSync(template),path='xl/worksheets/sheet1.xml',doc=new DOMParser().parseFromString(strFromU8(files[path]),'application/xml');
 if(doc.getElementsByTagName('parsererror').length)throw new Error('엑셀 양식을 읽지 못했습니다.');
 const sheetData=doc.getElementsByTagNameNS(ns,'sheetData')[0],merges=doc.getElementsByTagNameNS(ns,'mergeCells')[0];
 const rowMap=new Map(elements(sheetData).map(row=>[Number(row.getAttribute('r')),row]));
 const blockRows=Array.from({length:8},(_,i)=>rowMap.get(9+i)!.cloneNode(true) as Element);
 const originalFooter=Math.max(...rowMap.keys())-1,originalCount=(originalFooter-9)/8;
 if(!Number.isInteger(originalCount)||originalCount<1)throw new Error('엑셀 양식의 인원 블록을 확인하지 못했습니다.');
 const footerRows=[rowMap.get(originalFooter)!.cloneNode(true) as Element,rowMap.get(originalFooter+1)!.cloneNode(true) as Element];
 const originalMerges=elements(merges).map(e=>e.getAttribute('ref')!);
 function shiftRow(row:Element,offset:number){row.setAttribute('r',String(Number(row.getAttribute('r'))+offset));for(const cell of elements(row)){const ref=cell.getAttribute('r');if(ref)cell.setAttribute('r',ref.replace(/\d+$/,n=>String(Number(n)+offset)));}}
 const count=Math.max(originalCount,data.blocks.length),footer=9+count*8,delta=footer-originalFooter;
 // Keep the supplied layout and repeat its complete eight-row block for extra people.
 if(delta){
  for(const row of elements(sheetData))if(Number(row.getAttribute('r'))>=originalFooter)sheetData.removeChild(row);
  for(let i=originalCount;i<count;i++)for(const source of blockRows){const row=source.cloneNode(true) as Element;shiftRow(row,i*8);sheetData.appendChild(row);rowMap.set(Number(row.getAttribute('r')),row);}
  footerRows.forEach(row=>{shiftRow(row,delta);sheetData.appendChild(row);rowMap.set(Number(row.getAttribute('r')),row);});
  for(const child of elements(merges))merges.removeChild(child);
  const refs=originalMerges.map(ref=>Number(ref.match(/\d+/)?.[0])>=originalFooter?ref.replace(/\d+/g,n=>String(Number(n)+delta)):ref);
  for(let i=originalCount;i<count;i++)refs.push(`A${9+i*8}:A${16+i*8}`,`D${9+i*8}:D${16+i*8}`);
  for(const ref of refs){const el=doc.createElementNS(ns,'mergeCell');el.setAttribute('ref',ref);merges.appendChild(el);}merges.setAttribute('count',String(refs.length));
  doc.getElementsByTagNameNS(ns,'dimension')[0]?.setAttribute('ref',`A1:T${footer+1}`);
 }
 // Clone each base style rather than replacing it: number formats, borders,
 // alignment and fonts remain those of the supplied form.
 const styles=new DOMParser().parseFromString(strFromU8(files['xl/styles.xml']),'application/xml');
 const fills=styles.getElementsByTagNameNS(ns,'fills')[0],xfs=styles.getElementsByTagNameNS(ns,'cellXfs')[0],styleCache=new Map<string,number>();
 const fillIds=new Map<string,number>();
 for(const [state,color] of Object.entries({confirmed:'FFE2F0D9',forecast:'FFFFFFFF',missing:'FFFFFFFF',inactive:'FFE7E6E6'})){
  let id=fillIds.get(color);
  if(id===undefined){const fill=styles.createElementNS(ns,'fill'),pattern=styles.createElementNS(ns,'patternFill'),fg=styles.createElementNS(ns,'fgColor'),bg=styles.createElementNS(ns,'bgColor');
   pattern.setAttribute('patternType','solid');fg.setAttribute('rgb',color);bg.setAttribute('indexed','64');pattern.appendChild(fg);pattern.appendChild(bg);fill.appendChild(pattern);id=elements(fills).length;fills.appendChild(fill);fillIds.set(color,id);}
  fillIds.set(state,id);
 }
 fills.setAttribute('count',String(elements(fills).length));
 function statusStyle(cell:Element,state:ResearcherCell['state']){
  if(!state)return;
  const base=Number(cell.getAttribute('s')||0),key=`${base}:${state}`;
  let index=styleCache.get(key);
  if(index===undefined){const xf=elements(xfs)[base].cloneNode(true) as Element;xf.setAttribute('fillId',String(fillIds.get(state)));xf.setAttribute('applyFill','1');index=elements(xfs).length;xfs.appendChild(xf);styleCache.set(key,index);}
  cell.setAttribute('s',String(index));
 }
 function write(ref:string,value:ResearcherCell){
  const r=Number(ref.match(/\d+/)![0]),row=rowMap.get(r);if(!row)throw new Error(`양식 행 누락: ${r}`);
  let cell=elements(row).find(e=>e.getAttribute('r')===ref);
  if(!cell){cell=doc.createElementNS(ns,'c');cell.setAttribute('r',ref);row.appendChild(cell);}
  statusStyle(cell,value.state);
  for(const child of elements(cell))cell.removeChild(child);cell.removeAttribute('t');
  if(value.formula){const f=doc.createElementNS(ns,'f');f.textContent=value.formula;cell.appendChild(f);if(value.cached!==undefined){const v=doc.createElementNS(ns,'v');v.textContent=String(value.cached);cell.appendChild(v);}}
  else if(typeof value.value==='number'){const v=doc.createElementNS(ns,'v');v.textContent=String(value.value);cell.appendChild(v);}
  else if(value.value!==undefined){cell.setAttribute('t','inlineStr');const inline=doc.createElementNS(ns,'is'),t=doc.createElementNS(ns,'t');t.textContent=value.value;inline.appendChild(t);cell.appendChild(inline);}
 }
 write('F7',{value:data.title});for(let i=0;i<12;i++){
  const month=data.months[i];
  // The audited base uses yy년 m월 and a genuine sortable Excel date.
  write(`${String.fromCharCode(70+i)}8`,{value:month?Date.UTC(Number(month.slice(0,4)),Number(month.slice(5))-1,1)/86400000+25569:''});
 }
 const cashRows:number[]=[],inkindRows:number[]=[];
 data.blocks.forEach((block,i)=>{
  const start=9+i*8;write(`A${start}`,{value:block.name});write(`B${start}`,{value:block.classification});
  write(`C${start+3}`,{formula:`R${start+6}`});write(`C${start+5}`,{formula:`R${start+7}`});
  // Preserve the supplied limit caption for every mode; payment has its own formula.
  for(let m=0;m<12;m++){const values=block.cells[m]??Array.from({length:8},()=>({state:'inactive'} as ResearcherCell));const col=String.fromCharCode(70+m),refs={gross:`${col}${start}`,insurance:`${col}${start+2}`,retirement:`${col}${start+3}`,rate:`${col}${start+4}`,amount:`${col}${start+5}`};
   values.forEach((cell,j)=>write(`${col}${start+j}`,{...cell,formula:cell.formula?.replace(/\{(gross|insurance|retirement|rate|amount)\}/g,(_,key:keyof typeof refs)=>refs[key])}));
  }
  for(let j=0;j<8;j++)if(j!==4)write(`R${start+j}`,{formula:`IF(COUNTIF(F${start+j}:Q${start+j},"확인 필요")>0,"확인 필요",SUM(F${start+j}:Q${start+j}))`});
  write(`S${start+3}`,{formula:`MAX(-MIN(C${start+3},R${start+5}-R${start+7})+R${start+6},0)`});
  write(`S${start+5}`,{formula:`MAX(C${start+5}-R${start+7},0)`});
  cashRows.push(start+6);inkindRows.push(start+7);
 });
 for(const [offset,rows] of [[0,cashRows],[1,inkindRows]] as const){
  for(let i=0;i<12;i++){const col=String.fromCharCode(70+i),refs=rows.map(r=>`${col}${r}`);write(`${col}${footer+offset}`,{formula:`IF(OR(${refs.map(ref=>`${ref}="확인 필요"`).join(',')}),"확인 필요",SUM(${refs.join(',')}))`});}
  write(`R${footer+offset}`,{formula:`IF(COUNTIF(F${footer+offset}:Q${footer+offset},"확인 필요")>0,"확인 필요",SUM(F${footer+offset}:Q${footer+offset}))`});write(`C${footer+offset}`,{formula:`R${footer+offset}`});
 }
 let view=doc.getElementsByTagNameNS(ns,'sheetView')[0];
 if(!view){const views=doc.createElementNS(ns,'sheetViews');view=doc.createElementNS(ns,'sheetView');view.setAttribute('workbookViewId','0');views.appendChild(view);doc.documentElement.insertBefore(views,sheetData);}
 let pane=doc.getElementsByTagNameNS(ns,'pane')[0];if(!pane){pane=doc.createElementNS(ns,'pane');view.insertBefore(pane,view.firstChild);}
 pane.setAttribute('xSplit','5');pane.setAttribute('ySplit','8');pane.setAttribute('topLeftCell','F9');pane.setAttribute('state','frozen');pane.setAttribute('activePane','bottomRight');
 // Excel enforces CT_Worksheet sequence even when permissive XML readers load
 // it. In particular sheetPr must precede dimension, and views precede cols.
 const prelude=['sheetPr','dimension','sheetViews','sheetFormatPr','cols','sheetData'];
 const firstBody=elements(doc.documentElement).find(el=>!prelude.includes(el.localName));
 for(const name of prelude){const el=elements(doc.documentElement).find(el=>el.localName===name);if(el)doc.documentElement.insertBefore(el,firstBody??null);}
 files[path]=strToU8(new XMLSerializer().serializeToString(doc));
 xfs.setAttribute('count',String(elements(xfs).length));
 files['xl/styles.xml']=strToU8(new XMLSerializer().serializeToString(styles));
 const workbook=new DOMParser().parseFromString(strFromU8(files['xl/workbook.xml']),'application/xml');
 for(const name of Array.from(workbook.getElementsByTagNameNS(ns,'definedName')))if(name.getAttribute('name')==='_xlnm.Print_Area'&&name.getAttribute('localSheetId')==='0')name.textContent=`'참여연구원현황표_사업자부담분포함'!$A$1:$S$${footer+1}`;
 let calc=workbook.getElementsByTagNameNS(ns,'calcPr')[0];if(!calc){calc=workbook.createElementNS(ns,'calcPr');workbook.documentElement.appendChild(calc);}calc.setAttribute('fullCalcOnLoad','1');calc.setAttribute('forceFullCalc','1');calc.setAttribute('calcMode','auto');
 files['xl/workbook.xml']=strToU8(new XMLSerializer().serializeToString(workbook));
 // A removed dependency chain must not leave an orphaned OPC relationship/content type.
 delete files['xl/calcChain.xml'];
 for(const name of ['xl/_rels/workbook.xml.rels','[Content_Types].xml']){
  const xml=new DOMParser().parseFromString(strFromU8(files[name]),'application/xml');
  for(const el of elements(xml.documentElement))if((el.getAttribute('Target')||el.getAttribute('PartName')||'').endsWith('calcChain.xml'))xml.documentElement.removeChild(el);
  files[name]=strToU8(new XMLSerializer().serializeToString(xml));
 }
 return zipSync(files,{level:6});
}
