import type {PdfLayoutPage, PdfLine, PdfText} from './pdf-layout.ts';

export type EvidenceBand={page:number;top:number;bottom:number;left:number;right:number};
export type EvidencePerson={key:string;name:string;fragments:EvidenceBand[]};
export type IdentityTable={left:number;right:number;top:number;bottom:number;nameLeft:number;nameRight:number;edges:number[];columns:number[];clippedBottom:boolean};
export type IdentityLayout={pages:{width:number;height:number}[];people:EvidencePerson[];tables:(IdentityTable|null)[];unidentifiedRows:number};
const norm=(s:string)=>s.replace(/\s/g,'');
const names=new Set(['성명','이름','가입자명','가입자성명','근로자명','근로자성명','피보험자명','피보험자성명','직원명']);
const cx=(t:PdfText)=>t.x+t.width/2,cy=(t:PdfText)=>t.y+t.height/2;
const unique=(v:number[])=>v.sort((a,b)=>a-b).filter((x,i,a)=>!i||x-a[i-1]>1.3);
export const evidenceNameHeader=(value:string)=>names.has(norm(value));

/** HTML print borders can be one path per cell. Join touching segments, never a genuine gap. */
export function joinTableRules(lines:PdfLine[]):PdfLine[]{
 const output:PdfLine[]=[];
 for(const horizontal of [true,false]){
  const rules=lines.filter(l=>horizontal?Math.abs(l.y1-l.y2)<.8:Math.abs(l.x1-l.x2)<.8)
   .map(l=>({fixed:horizontal?(l.y1+l.y2)/2:(l.x1+l.x2)/2,start:Math.min(horizontal?l.x1:l.y1,horizontal?l.x2:l.y2),end:Math.max(horizontal?l.x1:l.y1,horizontal?l.x2:l.y2)}))
   .sort((a,b)=>a.fixed-b.fixed||a.start-b.start);
  const groups:{fixed:number;segments:{start:number;end:number}[]}[]=[];
  for(const rule of rules){let group=groups.at(-1);if(!group||Math.abs(group.fixed-rule.fixed)>1.2){group={fixed:rule.fixed,segments:[]};groups.push(group);}group.segments.push(rule);}
  for(const group of groups){const segments=group.segments.sort((a,b)=>a.start-b.start),merged:{start:number;end:number}[]=[];
   for(const segment of segments){const last=merged.at(-1);if(last&&segment.start<=last.end+1.4)last.end=Math.max(last.end,segment.end);else merged.push({...segment});}
   for(const r of merged)output.push(horizontal?{x1:r.start,x2:r.end,y1:group.fixed,y2:group.fixed}:{x1:group.fixed,x2:group.fixed,y1:r.start,y2:r.end});
  }
 }
 return output;
}
function rails(lines:PdfLine[],y:number){return unique(lines.filter(l=>Math.abs(l.x1-l.x2)<.8&&Math.min(l.y1,l.y2)<=y+1&&Math.max(l.y1,l.y2)>=y-1).map(l=>l.x1));}
function rulesAt(lines:PdfLine[],x:number){return lines.filter(l=>Math.abs(l.y1-l.y2)<.8&&Math.min(l.x1,l.x2)<=x+1&&Math.max(l.x1,l.x2)>=x-1);}
function words(page:PdfLayoutPage,left:number,right:number,top:number,bottom:number){return page.text.filter(t=>cx(t)>left+.5&&cx(t)<right-.5&&cy(t)>top+.5&&cy(t)<bottom-.5).sort((a,b)=>Math.abs(a.y-b.y)<2?a.x-b.x:a.y-b.y);}

/** Only names, printed cell boundaries and identity-column emptiness are inspected. No monetary field is parsed. */
export function findIdentityTable(page:PdfLayoutPage):IdentityTable|null{
 const lines=joinTableRules(page.lines),seen=new Set<string>(),candidates:IdentityTable[]=[];
 for(const token of page.text.filter(t=>t.y<page.height*.65)){
  const x=cx(token),y=cy(token),columns=rails(lines,y),left=columns.filter(v=>v<x).at(-1),right=columns.find(v=>v>x);
  if(left===undefined||right===undefined)continue;
  const rules=rulesAt(lines,x),edges=unique(rules.map(l=>l.y1)),top=edges.filter(v=>v<y).at(-1),headerEnd=edges.find(v=>v>y);
  if(top===undefined||headerEnd===undefined||headerEnd-top>90)continue;
  const key=[left,right,top,headerEnd].join(':');if(seen.has(key))continue;seen.add(key);
  if(!evidenceNameHeader(words(page,left,right,top,headerEnd).map(t=>t.text).join('')))continue;
  const headerRules=rules.filter(l=>Math.abs(l.y1-top)<1.5||Math.abs(l.y1-headerEnd)<1.5);
  const tableLeft=Math.min(...headerRules.map(l=>Math.min(l.x1,l.x2))),tableRight=Math.max(...headerRules.map(l=>Math.max(l.x1,l.x2)));
  if(!Number.isFinite(tableLeft)||tableRight-tableLeft<page.width*.3||tableLeft<0||tableRight>page.width+1)continue;
  // The actual continuous name-cell rails define the clipped bottom, including an open print break.
  const ends=[left,right].map(boundary=>Math.max(...lines.filter(l=>Math.abs(l.x1-l.x2)<.8&&Math.abs(l.x1-boundary)<1.4&&Math.min(l.y1,l.y2)<=y+1&&Math.max(l.y1,l.y2)>=y-1).map(l=>Math.max(l.y1,l.y2))));
  const bottom=Math.min(...ends,page.height),bodyEdges=unique([...edges.filter(v=>v>=headerEnd-1&&v<=bottom+1),bottom]);
  if(!Number.isFinite(bottom)||bottom-headerEnd<4||bodyEdges.length<2)continue;
  candidates.push({left:Math.max(0,tableLeft),right:Math.min(page.width,tableRight),top,bottom,nameLeft:left,nameRight:right,edges:bodyEdges,columns:columns.filter(v=>v>=tableLeft-1&&v<=tableRight+1),clippedBottom:!rules.some(l=>Math.abs(l.y1-bottom)<1.5)});
 }
 return candidates.length===1?candidates[0]:null;
}
function compatible(a:IdentityTable,b:IdentityTable){
 const aw=a.right-a.left,bw=b.right-b.left;
 return a.columns.length===b.columns.length&&a.columns.every((v,i)=>Math.abs((v-a.left)/aw-(b.columns[i]-b.left)/bw)<.012)
  &&Math.abs((a.nameLeft-a.left)/aw-(b.nameLeft-b.left)/bw)<.012;
}
export function parseIdentityLayout(layouts:PdfLayoutPage[]):IdentityLayout{
 if(!layouts.length||layouts.length>60)throw new Error('PDF는 1~60페이지까지 선택해주세요.');
 const people:EvidencePerson[]=[],tables:(IdentityTable|null)[]=[],pages=layouts.map(p=>({width:p.width,height:p.height}));let unidentifiedRows=0;
 let last:{person:EvidencePerson;table:IdentityTable;page:number;bottom:number}|undefined;
 for(const [pageIndex,page] of layouts.entries()){
  if(!Number.isFinite(page.width)||!Number.isFinite(page.height)||page.width<=0||page.height<=0)throw new Error('PDF 페이지 크기를 확인해주세요.');
  const table=findIdentityTable(page);tables.push(table);
  if(!table){last=undefined;continue;} // Entire unclassified page is omitted from the export.
  const previous=last;last=undefined;
  for(let i=0;i<table.edges.length-1;i++){
   const top=table.edges[i],bottom=table.edges[i+1];if(bottom-top<3)continue;
   const tokens=words(page,table.nameLeft,table.nameRight,top,bottom),name=norm(tokens.map(t=>t.text).join(''));
   const fragment={page:pageIndex,top,bottom,left:table.left,right:table.right};
   if(name&&/^[\p{L}·.()\-]+$/u.test(name)&&!/^(합계|총계|소계|안내|계)$/.test(name)&&!evidenceNameHeader(name)&&tokens.every(t=>t.confidence===undefined||t.confidence>=95)){
    const person={key:'row-'+(people.length+1),name,fragments:[fragment]};people.push(person);last={person,table,page:pageIndex,bottom};
   }else{
    // Health and care share one employee name cell. A clipped cell at the next
    // page has no name/identity text and belongs to the immediately preceding row.
    const identityEmpty=!words(page,table.left,table.nameRight,top,bottom).length;
    if(i===0&&!name&&identityEmpty&&previous&&previous.table.clippedBottom&&previous.page===pageIndex-1&&Math.abs(previous.bottom-previous.table.bottom)<2&&compatible(previous.table,table)){
     previous.person.fragments.push(fragment);last={person:previous.person,table,page:pageIndex,bottom};
    }else {unidentifiedRows++;last=undefined;}
   }
  }
 }
 if(!people.length)throw new Error('직원 이름 열과 표 경계를 찾지 못했습니다. 금액은 읽거나 등록하지 않았습니다.');
 return {pages,people,tables,unidentifiedRows};
}

/** Start white; only mapped participant bands can contribute pixels. Unknown rows and margins stay white. */
export function selectedEvidenceBands(layout:IdentityLayout,mapping:Record<string,string>,ids:string[]):EvidenceBand[]{
 const selected=new Set(ids),bands=layout.people.flatMap(person=>selected.has(mapping[person.key])?person.fragments:[]);
 const all=layout.people.flatMap(p=>p.fragments.map(f=>({...f,key:p.key})));
 for(const [index,band] of all.entries()){
  const page=layout.pages[band.page];if(!page||![band.top,band.bottom,band.left,band.right].every(Number.isFinite)||band.top<0||band.bottom>page.height||band.top>=band.bottom||band.left<0||band.right>page.width||band.left>=band.right)throw new Error('직원 행 경계를 확인해주세요.');
  if(all.slice(index+1).some(other=>other.page===band.page&&other.top<band.bottom&&band.top<other.bottom))throw new Error('직원 행이 겹쳐 마스킹을 중단했습니다.');
 }
 // Duplicated names cannot silently expose two different employees.
 for(const id of selected){const matches=layout.people.filter(p=>mapping[p.key]===id);if(matches.length>1)throw new Error('같은 직원으로 연결된 PDF 행이 여러 개입니다. 문서 이름 연결을 확인해주세요.');}
 return bands;
}

export function paintIdentityEvidence(source:HTMLCanvasElement,target:HTMLCanvasElement,bands:EvidenceBand[],scale:number){
 if(source===target||!Number.isFinite(scale)||scale<1.8)throw new Error('마스킹 이미지 설정을 확인해주세요.');
 target.width=source.width;target.height=source.height;const ctx=target.getContext('2d',{alpha:false});if(!ctx)throw new Error('마스킹 이미지를 만들 수 없습니다.');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,target.width,target.height);
 for(const band of bands){const inset=1.5,x=Math.ceil((band.left+inset)*scale),y=Math.ceil((band.top+inset)*scale),right=Math.floor((band.right-inset)*scale),bottom=Math.floor((band.bottom-inset)*scale);
  if(right<=x||bottom<=y||x<0||y<0||right>source.width||bottom>source.height)throw new Error('마스킹 행 경계를 확인해주세요.');
  ctx.drawImage(source,x,y,right-x,bottom-y,x,y,right-x,bottom-y);
 }
}
