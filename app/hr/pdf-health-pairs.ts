import type { ParsedInsurance,ParsedPerson,PdfLayoutPage,PdfText,PendingHealthRow } from './pdf-layout.ts';
type Column={left:number;right:number};
type Identity={name:string;certificate:string;resident:string;reason:string;conflict:boolean};
type Fragment=ParsedPerson['fragments'][number];
type Grid={name:Column;kind:Column;money:Column;certificate:Column|null;resident:Column|null;reason:Column|null;headerY:number};
type Part={kind:'health'|'care';amount:number|null;ink:boolean;fragment:Fragment;grid:Grid};
type Reader={headers:(p:PdfLayoutPage,label:string)=>PdfText[];column:(p:PdfLayoutPage,t:PdfText)=>Column;bottom:(p:PdfLayoutPage,x:number,y:number)=>number|undefined;blank:(p:PdfLayoutPage)=>boolean};
const compact=(s:string)=>s.normalize('NFKC').replace(/\s/g,'');
const chargeLabel=(s:string)=>compact(s).replace(/(?:장기)?요양(?:보험료|보험)?/g,'요양').replace(/건강보험료?/g,'건강');
const cy=(t:PdfText)=>t.y+t.height/2,cx=(t:PdfText)=>t.x+t.width/2;
const group=(values:number[])=>[...values].sort((a,b)=>a-b).filter((value,index,all)=>!index||value-all[index-1]>.7);
const tokens=(page:PdfLayoutPage,col:Column,top:number,bottom:number,inclusive=false)=>page.text.filter(t=>cx(t)>col.left+.1&&cx(t)<col.right-.1&&cy(t)>top+(inclusive?-.1:.1)&&cy(t)<bottom+(inclusive?.1:-.1))
 .sort((a,b)=>Math.abs(cy(a)-cy(b))<2?a.x-b.x:cy(a)-cy(b));
function oneAmount(words:PdfText[]):number|null{
 const rows:{y:number;text:string;height:number}[]=[];
 for(const t of words){const row=rows.find(r=>Math.abs(r.y-cy(t))<2);if(row)row.text+=t.text;else rows.push({y:cy(t),text:t.text,height:t.height});}
 if(!rows.length)return null;
 const raw=rows.map(r=>compact(r.text).replace(/^[−–]/,'-'));
 // Join a wrapped, correctly grouped number only inside one explicitly labelled field.
 if(raw.length>1&&(!raw.some(s=>s.includes(','))||rows.some((r,i)=>i>0&&r.y-rows[i-1].y>Math.max(r.height,rows[i-1].height)*1.8)))return null;
 const text=raw.join('');if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text))return null;
 const value=Number(text.replaceAll(',',''));return Number.isSafeInteger(value)?value:null;
}
function identity(parts:Part[],pages:PdfLayoutPage[]):Identity{
 const read=(key:'name'|'certificate'|'resident'|'reason')=>{
  const regions:{part:Part;top:number;bottom:number}[]=[];
  for(const part of parts){
   const col=part.grid[key];if(!col)continue;
   const prior=regions.at(-1),p=pages[part.fragment.page];
   const divider=prior&&p.lines.some(l=>Math.abs(l.y1-l.y2)<.7&&Math.abs(l.y1-part.fragment.top)<1&&Math.min(l.x1,l.x2)<(col.left+col.right)/2&&Math.max(l.x1,l.x2)>(col.left+col.right)/2);
   if(prior&&prior.part.fragment.page===part.fragment.page&&Math.abs(prior.bottom-part.fragment.top)<1&&!divider)prior.bottom=part.fragment.bottom;
   else regions.push({part,top:part.fragment.top,bottom:part.fragment.bottom});
  }
  return [...new Set(regions.map(r=>compact(tokens(pages[r.part.fragment.page],r.part.grid[key]!,r.top,r.bottom,true).map(t=>t.text).join(''))).filter(Boolean))];
 };
 const names=read('name'),certs=read('certificate'),residents=read('resident'),reasons=read('reason');
 // A clipped rowspan can leave a suffix character/identifier on the next page.
 // That fragment is not positive evidence of a different employee.
 const longest=[...names].sort((a,b)=>b.length-a.length)[0]||'';
 const nameConflict=names.some(name=>name!==longest&&!(name.length===1&&(longest.startsWith(name)||longest.endsWith(name))));
 const identifier=(values:string[],pattern:RegExp)=>{
  const full=[...new Set(values.filter(value=>pattern.test(value)))];
  if(full.length>1)return {value:'',conflict:true};
  if(full.length===1)return {value:full[0],conflict:values.some(value=>/^[\d*-]+$/.test(value)&&!full[0].includes(value))};
  const joined=values.join('');return {value:pattern.test(joined)?joined:'',conflict:false};
 };
 const cert=identifier(certs,/^\d{11}$/),resident=identifier(residents,/^\d{6}-\d(?:\d{6}|\*{6})$/);
 const rawReason=reasons.join(''),reason=['상실지연반환','퇴직정산보험료'].find(s=>rawReason===s||rawReason===s.repeat(2))||'';
 return {name:longest,certificate:cert.value,resident:resident.value,reason,conflict:nameConflict||cert.conflict||resident.conflict};
}

function contextualGrid(p:PdfLayoutPage,reader:Reader):Grid|null{
 const candidates=new Map<string,Grid>();
 for(const name of reader.headers(p,'성명'))for(const kind of reader.headers(p,'구분'))for(const money of reader.headers(p,'고지보험료')){
  if(Math.abs(cy(name)-cy(kind))>30||Math.abs(cy(name)-cy(money))>30||cx(name)>=cx(kind)||cx(kind)>=cx(money))continue;
  try{
   const n=reader.column(p,name),k=reader.column(p,kind),m=reader.column(p,money);if(n.right>k.left+1||k.right>m.left+1)continue;
   const optional=(label:string)=>{const matches=reader.headers(p,label).filter(t=>Math.abs(cy(t)-cy(name))<30);return matches.length===1?reader.column(p,matches[0]):null;};
   const grid={name:n,kind:k,money:m,certificate:optional('증번호'),resident:optional('주민번호'),reason:optional('정산사유')??optional('정산'),headerY:cy(kind)};
   candidates.set([n.left,n.right,k.left,k.right,m.left,m.right,grid.headerY].join(':'),grid);
  }catch{ /* An unrelated form label outside the staff grid is not a header. */ }
 }
 if(candidates.size>1)throw new Error('직원 표가 여러 개라 건강·요양 연결을 확인해야 합니다.');
 return [...candidates.values()][0]??null;
}

/** In the established NHIS grid, care is the second band of the same employee.
 * The label is corroboration only. Identity conflicts are still checked by emit. */
function careByPosition(kind:string,waiting:Part|null,index:number,pages:PdfLayoutPage[],grid:Grid,firstCharge:boolean,top:number):boolean{
 if(!waiting||['건강','건강요양','건강양'].includes(kind))return false;
 // Each grid is verified from its own headers or a unique printed-column match.
 // Equal absolute x coordinates across printed pages are not required.
 if(waiting.fragment.page<index)return firstCharge;
 if(Math.abs(pages[index].width-pages[waiting.fragment.page].width)>1)return false;
 if(!(['name','kind','money'] as const).every(key=>Math.abs(grid[key].left-waiting.grid[key].left)<1&&Math.abs(grid[key].right-waiting.grid[key].right)<1))return false;
 if(waiting.fragment.page<index)return firstCharge;
 if(waiting.fragment.page!==index||Math.abs(waiting.fragment.bottom-top)>1)return false;
 // A rule through the name cell starts another employee rather than a rowspan.
 const nameX=(grid.name.left+grid.name.right)/2;
 return !pages[index].lines.some(line=>Math.abs(line.y1-line.y2)<.7&&Math.abs(line.y1-top)<1&&Math.min(line.x1,line.x2)<nameX&&Math.max(line.x1,line.x2)>nameX);
}

/** Match the inherited printed column pattern once. Never assume identical
 * page margins, and reject multiple possible grids rather than picking one. */
function alignedContinuationGrid(page:PdfLayoutPage,prior:Grid):Grid|null{
 const rails=group(page.lines.filter(line=>Math.abs(line.x1-line.x2)<.7).map(line=>line.x1));
 const columns=[prior.name,prior.kind,prior.money,prior.certificate,prior.resident,prior.reason].filter((col):col is Column=>!!col),expected=group(columns.flatMap(col=>[col.left,col.right]));
 const shifts=rails.map(x=>x-prior.name.left).filter(shift=>Math.abs(shift)<=page.width*.12&&expected.every(x=>rails.some(actual=>Math.abs(actual-(x+shift))<1)));
 if(shifts.length!==1)return null;
 const shift=shifts[0],move=(col:Column)=>({left:col.left+shift,right:col.right+shift});
 return {...prior,name:move(prior.name),kind:move(prior.kind),money:move(prior.money),certificate:prior.certificate?move(prior.certificate):null,resident:prior.resident?move(prior.resident):null,reason:prior.reason?move(prior.reason):null};
}

/** Borrow columns only while a preceding health charge is unfinished and the
 * first actual charge band occupies the continued care position. */
function continuationGrid(p:PdfLayoutPage,waiting:Part,pages:PdfLayoutPage[],reader:Reader):Grid|null{
 if(Math.abs(p.width-pages[waiting.fragment.page].width)>1)return null;
 const grid=alignedContinuationGrid(p,waiting.grid);if(!grid)return null;
 const kx=(grid.kind.left+grid.kind.right)/2,mx=(grid.money.left+grid.money.right)/2;
 const rails=[grid.name.left,grid.name.right,grid.kind.left,grid.kind.right,grid.money.left,grid.money.right];
 const starts=rails.map(x=>p.lines.filter(l=>Math.abs(l.x1-l.x2)<.7&&Math.abs(l.x1-x)<1).map(l=>Math.min(l.y1,l.y2)));
 if(starts.some(values=>!values.length))return null;
 const top=Math.max(...starts.map(values=>Math.min(...values)));
 const ends=rails.map(x=>reader.bottom(p,x,top));if(!ends.every((n):n is number=>n!==undefined))return null;
 const end=Math.min(...ends),edges=group(p.lines.filter(l=>Math.abs(l.y1-l.y2)<.7&&l.y1>=top-.7&&l.y1<=end+.7&&Math.min(l.x1,l.x2)<=kx&&Math.max(l.x1,l.x2)>=mx).map(l=>l.y1));
 if(edges.length&&end>edges.at(-1)!+1)edges.push(end);
 for(let i=0;i<edges.length-1;i++){
  const start=edges[i],bottom=edges[i+1],kind=chargeLabel(tokens(p,grid.kind,start,bottom).map(t=>t.text).join('')),words=tokens(p,grid.money,start,bottom);
  if(kind==='구분')continue;
  if(!kind&&!words.length){
   if([grid.name,grid.certificate,grid.resident].some(col=>col&&tokens(p,col,start,bottom).length))return null;
   continue;
  }
  return !['건강','건강요양','건강양'].includes(kind)&&words.length?{...grid,headerY:start-.5}:null;
 }
 return null;
}

/** Pair labelled charge fields before assigning a name. The name can be in
 * either half, on their divider, or in the continuation page's rowspan. */
export function readHealthPairs(pages:PdfLayoutPage[],month:string,reader:Reader,skip:boolean,reviewIncomplete:boolean):ParsedInsurance|null{
 const grids=new Map<number,Grid>();let ignoredBlankPages=0;
 for(const [index,p] of pages.entries()){
  if(reader.blank(p)){ignoredBlankPages++;continue;}
  const grid=contextualGrid(p,reader);if(grid)grids.set(index,grid);
 }
 if(!grids.size)return null;
 const complete:{person:ParsedPerson;identity:Identity}[]=[],pending:PendingHealthRow[]=[];
 let skippedRows=0,pairCount=0,positionedCareRows=0,waiting:Part|null=null;
 const unresolved=(parts:Part[])=>{
  const person=identity(parts,pages),health=parts.find(p=>p.kind==='health')?.amount??null,care=parts.find(p=>p.kind==='care')?.amount??null;
  skippedRows++;
  if(parts.some(p=>p.ink))pending.push({name:person.conflict?'':person.name,health,care,fragments:parts.map(p=>p.fragment)});
 };
 const emit=(parts:Part[])=>{
  const who=identity(parts,pages),health=parts.find(p=>p.kind==='health')?.amount??null,care=parts.find(p=>p.kind==='care')?.amount??null;
  const repeatedNameWithoutId=parts.length===2&&parts[0].fragment.page!==parts[1].fragment.page
   &&parts.every(part=>identity([part],pages).name.length>=2)&&!who.certificate&&!who.resident;
  if(who.conflict||repeatedNameWithoutId){for(const part of parts)unresolved([part]);return;}
  if(!parts.some(p=>p.ink)){skippedRows++;return;}
  const unclearName=!who.name||!/^[\p{L}\p{M}·.'()-]{2,100}$/u.test(who.name);
  // OCR can overlap characters in a name while both printed charge bands and
  // page boundaries are proven. Review that name without breaking the pair.
  const reviewImageName=unclearName&&parts.some(part=>pages[part.fragment.page].recognition==='image');
  if(unclearName&&!reviewImageName||health===null||care===null){unresolved(parts);return;}
  // Duplicate fragments in a combined rowspan belong to one original band.
  const fragments=parts.map(p=>p.fragment).filter((f,i,all)=>all.findIndex(x=>x.page===f.page&&x.top===f.top&&x.bottom===f.bottom)===i);
  const uncertain=new Set<'name'|'healthBilledTotal'|'careBilledTotal'>();
  if(reviewImageName)uncertain.add('name');
  for(const part of parts){const p=pages[part.fragment.page],f=part.fragment;
   if(tokens(p,part.grid.name,f.top,f.bottom,true).some(t=>(t.confidence??100)<96))uncertain.add('name');
   if(tokens(p,part.grid.money,f.top,f.bottom).some(t=>(t.confidence??100)<98))uncertain.add(part.kind==='health'?'healthBilledTotal':'careBilledTotal');
  }
  complete.push({person:{key:'',name:who.name,source:{type:'health',healthBilledTotal:health,careBilledTotal:care},fragments,...(uncertain.size?{uncertainFields:[...uncertain]}:{})},identity:who});pairCount++;
 };
 const accept=(part:Part)=>{
  if(part.kind==='health'){if(waiting)unresolved([waiting]);waiting=part;}
  else if(waiting){emit([waiting,part]);waiting=null;}
  else unresolved([part]);
 };
 for(const [index,p] of pages.entries()){
  if(reader.blank(p))continue;
  const grid=grids.get(index)??(waiting?continuationGrid(p,waiting,pages,reader):null);
  // Unknown nonblank pages are never jumped over to attach an unnamed amount.
  if(!grid){if(reader.headers(p,'성명').length)return null;if(waiting){unresolved([waiting]);waiting=null;}continue;}
  const headerY=grid.headerY,kx=(grid.kind.left+grid.kind.right)/2,mx=(grid.money.left+grid.money.right)/2;
  const ends=[grid.kind.left,grid.kind.right,grid.money.left,grid.money.right].map(x=>reader.bottom(p,x,headerY));
  if(!ends.every((end):end is number=>end!==undefined))return null;
  const end=Math.min(...ends);
  const edges=group(p.lines.filter(l=>Math.abs(l.y1-l.y2)<.7&&l.y1>headerY&&l.y1<=end+.7&&Math.min(l.x1,l.x2)<=kx&&Math.max(l.x1,l.x2)>=mx).map(l=>l.y1));
  if(edges.length&&end>edges.at(-1)!+1)edges.push(end);
  if(edges.length<2)return null;
  let firstCharge=true;
  for(let i=0;i<edges.length-1;i++){
   const top=edges[i],bottom=edges[i+1],fragment={page:index,top,bottom};
   const labels=tokens(p,grid.kind,top,bottom),rawKind=chargeLabel(labels.map(t=>t.text).join('')),words=tokens(p,grid.money,top,bottom);
   const positioned=!!(rawKind||words.length)&&careByPosition(rawKind,waiting,index,pages,grid,firstCharge,top),kind=positioned?'요양':rawKind;
   if(!kind&&!words.length){
    const identityInk=[grid.name,grid.certificate,grid.resident].some(col=>col&&tokens(p,col,top,bottom).length);
    if(identityInk){if(waiting){unresolved([waiting]);waiting=null;}skippedRows++;firstCharge=false;}
    continue;
   }
   firstCharge=false;if(positioned&&rawKind!=='요양')positionedCareRows++;
   if(kind==='건강'||kind==='요양'){accept({kind:kind==='건강'?'health':'care',amount:oneAmount(words),ink:words.length>0,fragment,grid});continue;}
   if(kind==='건강요양'||kind==='건강양'){
    if(kind==='건강양')positionedCareRows++;
    if(waiting){unresolved([waiting]);waiting=null;}
    const healthLabels=labels.filter(t=>['건','강','건강'].includes(chargeLabel(t.text))),careLabels=labels.filter(t=>['요','양','요양'].includes(chargeLabel(t.text)));
    if(healthLabels.length&&careLabels.length){
     const division=(Math.max(...healthLabels.map(cy))+Math.min(...careLabels.map(cy)))/2;
     emit([{kind:'health',amount:oneAmount(words.filter(t=>cy(t)<division)),ink:words.some(t=>cy(t)<division),fragment,grid},{kind:'care',amount:oneAmount(words.filter(t=>cy(t)>division)),ink:words.some(t=>cy(t)>division),fragment,grid}]);
    }else{
     // A single extracted label may contain both words; only two distinct printed numbers qualify.
     const ys=group(words.map(cy)),values=ys.map(y=>oneAmount(words.filter(t=>Math.abs(cy(t)-y)<.7)));
     emit([{kind:'health',amount:values.length===2?values[0]:null,ink:words.length>0,fragment,grid},{kind:'care',amount:values.length===2?values[1]:null,ink:words.length>0,fragment,grid}]);
    }
    continue;
   }
   if(waiting){unresolved([waiting]);waiting=null;}
   if(words.length)unresolved([{kind:'health',amount:null,ink:true,fragment,grid}]);
  }
 }
 if(waiting)unresolved([waiting]);
 if(!skip&&(skippedRows||!complete.length))throw new Error('건강·요양 한 쌍의 이름과 금액을 확인하지 못했습니다.');
 const people:ParsedPerson[]=[],seen=new Map<string,{person:ParsedPerson;identity:Identity;reasons:Set<string>}>();
 for(const item of complete){
  const prior=seen.get(item.person.name);
  if(prior){
   const a=prior.identity,b=item.identity,same=/^\d{11}$/.test(a.certificate)&&/^\d{6}-\d\*{6}$/.test(a.resident)&&a.certificate===b.certificate&&a.resident===b.resident;
   if(!same||!a.reason||!b.reason||prior.reasons.has(b.reason)||prior.person.source.type!=='health'||item.person.source.type!=='health')throw new Error('동명이인 또는 중복 직원 행이 있습니다. 별도 확인이 필요합니다.');
   prior.person.source={type:'health',healthBilledTotal:prior.person.source.healthBilledTotal+item.person.source.healthBilledTotal,careBilledTotal:prior.person.source.careBilledTotal+item.person.source.careBilledTotal};
   if(!Number.isSafeInteger(prior.person.source.healthBilledTotal)||!Number.isSafeInteger(prior.person.source.careBilledTotal))throw new Error('정산 보험료 합계 범위를 확인해주세요.');
   prior.person.fragments.push(...item.person.fragments);prior.reasons.add(b.reason);
  }else{item.person.key='row-'+(people.length+1);people.push(item.person);seen.set(item.person.name,{...item,reasons:new Set(item.identity.reason?[item.identity.reason]:[])});}
 }
 return {type:'health',month,pages,people,healthPairDiagnostics:{paired:pairCount,incomplete:pending.length,ignoredBlankPages,...(positionedCareRows?{positionedCareRows}:{})},...(reviewIncomplete&&pending.length?{pendingHealthRows:pending}:{}),...(skippedRows?{skippedRows,redactionVerified:false as const}:{})};
}
