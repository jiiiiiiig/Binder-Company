import { parseInsuranceLayout,type ParsedInsurance,type PdfLayoutPage,type PdfLine,type PdfText } from './pdf-layout.ts';
import { rasterTableLines } from './pdf-raster-grid.ts';

export type OcrCell={text:string;confidence:number};
export type OcrRectangle={left:number;top:number;right:number;bottom:number};
export type ReadOcrCell=(rectangle:OcrRectangle,mode:'text'|'number')=>Promise<OcrCell>;
export type PensionImageContext={month:string;columns:number[];nextSequence:number};
export type ImagePensionRow={key:string;page:number;top:number;bottom:number;name:string;total:number|null;employee:number|null;employer:number|null;uncertain:boolean;preview?:string};
export type ImagePensionDraft={month:string;pages:PdfLayoutPage[];columns:number[][];rows:ImagePensionRow[];blankPages?:number[]};
const norm=(s:string)=>s.replace(/\s/g,'');
const fail=(code='STRUCTURE'):never=>{throw Object.assign(new Error('이미지 연금 문서의 표·이름·금액을 정확히 확인하지 못했습니다. 더 선명한 원본을 선택해주세요.'),{code:'PENSION_IMAGE_'+code});};
const title='국민연금보험료결정내역서';
const headerLabels=[['순번','일련번호','연번','번호'],['성명'],['생년월일'],['기준소득월액'],['연금보험료'],['근로자기여금','본인기여금','가입자기여금'],['사용자부담금']];
function groups(values:number[],tolerance=1.5){const out:number[]=[];for(const n of values.sort((a,b)=>a-b)){if(!out.length||n-out[out.length-1]>tolerance)out.push(n);else out[out.length-1]=(out[out.length-1]+n)/2;}return out;}
function columnsAt(lines:PdfLine[],top:number,bottom:number){const middle=(top+bottom)/2;return groups(lines.filter(l=>Math.abs(l.x1-l.x2)<.1&&Math.min(l.y1,l.y2)<=middle&&Math.max(l.y1,l.y2)>=middle).map(l=>l.x1));}
function compatible(a:number[],b:number[]){return a.length===b.length&&a.every((v,i)=>Math.abs(v-b[i])<.008);}
function integer(value:OcrCell):number|null{
 const text=norm(value.text);if(! /^-?(?:\d{1,3}(?:,\d{3})+|\d+)$/.test(text))return null;
 const number=Number(text.replace(/,/g,''));return Number.isSafeInteger(number)?number:null;
}
function hasInk(image:{data:Uint8ClampedArray;width:number;height:number},rectangle:OcrRectangle,scale:number){
 const left=Math.max(0,Math.ceil((rectangle.left+1.5)*scale)),right=Math.min(image.width,Math.floor((rectangle.right-1.5)*scale)),top=Math.max(0,Math.ceil((rectangle.top+1.5)*scale)),bottom=Math.min(image.height,Math.floor((rectangle.bottom-1.5)*scale));
 for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){const i=(y*image.width+x)*4;if(image.data[i+3]>128&&image.data[i]*.299+image.data[i+1]*.587+image.data[i+2]*.114<160)return true;}return false;
}

/** Known seven-column NPS archived notice only. No filename inference, guessed values or skipped painted rows. */
export async function readPensionImage(input:{image:{data:Uint8ClampedArray;width:number;height:number};scale:number;read:ReadOcrCell;previous?:PensionImageContext}):Promise<{page:PdfLayoutPage;context:PensionImageContext;rows:Omit<ImagePensionRow,'page'>[]}>{
 const {image,scale,read,previous}=input,width=image.width/scale,height=image.height/scale,lines=rasterTableLines(image,scale);
 const edges=groups(lines.filter(l=>Math.abs(l.y1-l.y2)<.1&&Math.abs(l.x2-l.x1)>width*.7).map(l=>l.y1));
 const cell=(columns:number[],index:number,top:number,bottom:number):OcrRectangle=>({left:columns[index]+1,top:top+1,right:columns[index+1]-1,bottom:bottom-1});
 let table:{top:number;bottom:number;columns:number[];edgeIndex:number}|undefined;
 for(let i=0;i<edges.length-1;i++){
  const top=edges[i],bottom=edges[i+1];if(bottom-top<12||bottom-top>40)continue;
  const columns=columnsAt(lines,top,bottom);if(columns.length!==8||columns.some((x,n)=>n>0&&x-columns[n-1]<10))continue;
  const name=await read(cell(columns,1,top,bottom),'text');if(norm(name.text)!=='성명')continue;
  let valid=true;
  for(const index of [0,2,3,4,5,6]){const heading=await read(cell(columns,index,top,bottom),'text');if(!headerLabels[index].includes(norm(heading.text).replace(/[()（）원]/g,''))){valid=false;break;}}
  if(valid){table={top,bottom,columns,edgeIndex:i};break;}
 }
 if(!table)return fail('HEADER');
 const ends=table.columns.map(x=>Math.max(...lines.filter(l=>Math.abs(l.x1-l.x2)<.1&&Math.abs(l.x1-x)<1.6&&Math.min(l.y1,l.y2)<=(table!.top+table!.bottom)/2&&Math.max(l.y1,l.y2)>=(table!.top+table!.bottom)/2).map(l=>Math.max(l.y1,l.y2))));
 const tableEnd=Math.min(...ends);if(!Number.isFinite(tableEnd)||Math.max(...ends)-tableEnd>2.5)fail('GRID_END');
 const ratios=table.columns.map(x=>x/width);if(previous&&!compatible(ratios,previous.columns))fail();
 let month=previous?.month;
 {
  const months=new Set<string>();
  for(let i=0;i<table.edgeIndex;i++){
   const top=edges[i],bottom=edges[i+1];if(bottom-top<20||bottom-top>65)continue;
   const value=norm((await read({left:table.columns[0]+1,right:table.columns.at(-1)!-1,top:top+1,bottom:bottom-1},'text')).text);
   if(!value.includes(title))continue;
   const match=value.match(/^(20\d{2})년(0?[1-9]|1[0-2])월(?:분)?국민연금보험료결정내역서$/);if(!match)return fail('MONTH_SYNTAX');months.add(match[1]+'-'+match[2].padStart(2,'0'));
  }
  if(months.size>1||(!previous&&months.size!==1))fail('MONTH_MISSING');
  if(months.size){const found=[...months][0];if(previous&&found!==previous.month)fail('MONTH_CONFLICT');month=found;}
 }
 const text:PdfText[]=[],token=(value:string,index:number,top:number,bottom:number)=>{const r=cell(table!.columns,index,top,bottom);text.push({text:value,x:r.left,y:(r.top+r.bottom)/2-4,width:r.right-r.left,height:8});};
 text.push({text:month!.replace('-','년')+'월 '+title,x:table.columns[0],y:Math.max(0,table.top-20),width:width*.75,height:10});
 token('성명',1,table.top,table.bottom);token('연금보험료',4,table.top,table.bottom);token('본인기여금(원)',5,table.top,table.bottom);token('사용자부담금(원)',6,table.top,table.bottom);
 let nextSequence=previous?.nextSequence??1,tableBottom=table.bottom;const rows:Omit<ImagePensionRow,'page'>[]=[];
 for(let i=table.edgeIndex+1;i<edges.length-1;i++){
  const top=edges[i],bottom=edges[i+1],columns=columnsAt(lines,top,bottom);
  if(top>=tableEnd-2.5)break;
  if(bottom>tableEnd+2.5||bottom-top>40||!compatible(columns.map(x=>x/width),ratios))fail('ROW_GRID');
  if(bottom-top<12)fail();tableBottom=bottom;
  if(!Array.from({length:7},(_,n)=>cell(columns,n,top,bottom)).some(r=>hasInk(image,r,scale)))continue;
  const sequence=integer(await read(cell(columns,0,top,bottom),'number'));
  const nameResult=await read(cell(columns,1,top,bottom),'text'),name=norm(nameResult.text);
  const readings=[];for(const index of [4,5,6])readings.push(await read(cell(columns,index,top,bottom),'number'));
  if(!name&&!hasInk(image,cell(columns,1,top,bottom),scale)
    ||readings.some((reading,index)=>!norm(reading.text)&&!hasInk(image,cell(columns,index+4,top,bottom),scale)))fail('BLANK');
  const [total,employee,employer]=readings.map(integer);
  rows.push({key:'row-'+nextSequence,name:/^[가-힣a-zA-Z·.()-]+$/.test(name)?name:'',total,employee,employer,top,bottom,uncertain:sequence!==nextSequence||! /^[가-힣a-zA-Z·.()-]+$/.test(name)||nameResult.confidence<96||readings.some(value=>value.confidence<98)||total===null||employee===null||employer===null||total!==employee+employer});nextSequence++;
 }
 if(!rows.length||Math.abs(tableBottom-tableEnd)>2.5)fail();
 // Only the validated staff table survives as text. Birth dates, income and company identifiers are discarded.
 const tableLines=lines.filter(l=>Math.max(l.y1,l.y2)>=table!.top-1&&Math.min(l.y1,l.y2)<=tableBottom+1);
 return {page:{width,height,text,lines:tableLines,hasNonTextPaint:true,recognition:'image'},context:{month:month!,columns:ratios,nextSequence},rows};
}

/** OCR candidates never become financial inputs until every original row has been reviewed. */
export function confirmImagePension(draft:ImagePensionDraft,corrections:ImagePensionRow[],acknowledged:boolean,omitRows:ReadonlySet<string>=new Set()):ParsedInsurance{
 if(!acknowledged||corrections.length!==draft.rows.length||new Set(corrections.map(row=>row.key)).size!==draft.rows.length)throw new Error('원본과 이름·금액을 확인한 뒤 등록해주세요.');
 const pages=draft.pages.map(page=>({...page,text:[...page.text]}));
 const blank=new Set(draft.blankPages||[]);
 if(pages.length!==draft.columns.length||blank.size!==(draft.blankPages||[]).length||[...blank].some(index=>!Number.isInteger(index)||index<0||index>=pages.length||draft.columns[index]?.length!==0||draft.rows.some(row=>row.page===index)))fail();
 const contentIndexes=pages.flatMap((page,index)=>blank.has(index)?[]:[index]);
 if(!contentIndexes.length||contentIndexes.some(index=>pages[index].recognition!=='image'||draft.columns[index]?.length!==8))fail();
 if([...omitRows].some(key=>!draft.rows.some(row=>row.key===key&&row.uncertain)))fail();
 for(const original of draft.rows){
  if(omitRows.has(original.key))continue;
  const row=corrections.find(value=>value.key===original.key);if(!row||! /^[가-힣a-zA-Z·.()-]+$/.test(norm(row.name))||![row.total,row.employee,row.employer].every(Number.isSafeInteger)||!Number.isSafeInteger(row.employee!+row.employer!)||row.total!==row.employee!+row.employer!)throw new Error('이름과 개인·회사 부담금, 합계를 확인해주세요. 빈칸을 0원으로 처리하지 않습니다.');
  const page=pages[original.page],columns=draft.columns[original.page];if(!page||columns?.length!==8)fail();
  for(const [index,value] of [[1,norm(row.name)],[4,row.total],[5,row.employee],[6,row.employer]] as const){const left=columns[index]*page.width,right=columns[index+1]*page.width;page.text.push({text:String(value),x:left+1,y:(original.top+original.bottom)/2-4,width:right-left-2,height:8});}
 }
 // OCR deliberately removes source margin identifiers. Parse only the fully recognized staff pages,
 // then restore original positions; independently verified blank pages still belong to the original PDF.
 const parsed=parseInsuranceLayout(contentIndexes.map(index=>pages[index]),'pension',omitRows.size>0);
 if(parsed.month!==draft.month)fail();
 return {...parsed,pages,people:parsed.people.map(person=>({...person,fragments:person.fragments.map(fragment=>({...fragment,page:contentIndexes[fragment.page]}))})),
  ...(omitRows.size?{skippedRows:omitRows.size,redactionVerified:false as const}:{})};
}
