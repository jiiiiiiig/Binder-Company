import type { InsuranceType,NoticeAmounts } from './insurance.ts';
import type { EvidenceTable } from './pdf-evidence-table.ts';
import { readHealthPairs } from './pdf-health-pairs.ts';

export type PdfText = { text: string; x: number; y: number; width: number; height: number; confidence?: number };
export type PdfLine = { x1: number; y1: number; x2: number; y2: number };
export type PdfLayoutPage = {
  width: number; height: number; text: PdfText[]; lines: PdfLine[];
  /** Image recognition requires an explicit name/amount review before a new registration. */
  recognition?:'image';
  /** Set explicitly by the extractor. Missing metadata must never be treated as a blank scanned page. */
  hasNonTextPaint?: boolean;
  /** Trusted renderer checked every body pixel, including Type3 glyphs; never inferred from missing text. */
  bodyVerifiedEmpty?: boolean;
  /** Trusted full-page render was completely white; independent of any document template. */
  pageVerifiedEmpty?: boolean;
  /** Original PDF positions, supplied by the extractor rather than recognized text. */
  pageNumber?:number;
  pageCount?:number;
};
export type ParsedPerson = { key: string; name: string; source: NoticeAmounts; fragments: { page: number; top: number; bottom: number }[]; uncertainFields?:('name'|'healthBilledTotal'|'careBilledTotal')[] };
export type PendingHealthRow={name:string;health:number|null;care:number|null;fragments:ParsedPerson['fragments']};
export type ParsedInsurance = {
  type: InsuranceType; month: string; people: ParsedPerson[]; pages: PdfLayoutPage[]; recognition?: 'image';
  skippedRows?: number; redactionVerified?: false; evidenceTables?: EvidenceTable[];
  pendingHealthRows?:PendingHealthRow[];
  healthPairDiagnostics?:{paired:number;incomplete:number;ignoredBlankPages:number;positionedCareRows?:number};
};
const normalize = (s: string) => s.replace(/\s/g, '');
const centerX = (t: PdfText) => t.x + t.width / 2;
const centerY = (t: PdfText) => t.y + t.height / 2;
const signatures:Record<InsuranceType,string>={health:'개인별건강보험고지산출내역',pension:'국민연금보험료결정내역',employment:'(고용)근로자내역',accident:'(산재)근로자내역'};

/** A printer can append an empty page containing only the same browser header/footer.
 * Do not skip unknown text, scanned images or painted vector content just because a column is absent.
 */
export function isBlankInsurancePage(page:PdfLayoutPage,reference:PdfLayoutPage):boolean {
  if(!validPageSize(page))return false;
  if(page.pageVerifiedEmpty===true&&!page.text.length)return true;
  if(page.bodyVerifiedEmpty===true)return hasOnlyInsurancePrintMarginText(page,reference);
  return page.hasNonTextPaint===false&&hasOnlyInsurancePrintMargins(page,reference);
}
const validPageSize=(page:PdfLayoutPage)=>Number.isFinite(page.width)&&Number.isFinite(page.height)&&page.width>0&&page.height>0;
const marginText=(page:PdfLayoutPage,token:PdfText)=>{
  const band=Math.min(36,page.height*.05);
  return [token.x,token.y,token.width,token.height].every(Number.isFinite)&&(token.y+token.height<=band||token.y>=page.height-band);
};
/** Browser print headers do not turn a scanned staff table into a mixed-content document. */
export const isImageInsurancePage=(page:PdfLayoutPage)=>validPageSize(page)&&page.hasNonTextPaint===true&&page.text.every(token=>marginText(page,token));
/** Preserve original objects/indexes; this view is only for routing and document headings. */
export function insuranceContentPages(pages:PdfLayoutPage[]):PdfLayoutPage[]{
  if(!pages.length)return [];
  const reference=pages.find(page=>!isBlankInsurancePage(page,pages[0]))||pages[0];
  return pages.filter(page=>!isBlankInsurancePage(page,reference));
}
export function hasOnlyInsurancePrintMargins(page:PdfLayoutPage,reference:PdfLayoutPage):boolean {
  if(!validPageSize(page))return false;
  const band=Math.min(36,page.height*.05);
  if(page.lines.some(line=>Math.max(line.y1,line.y2)>band&&Math.min(line.y1,line.y2)<page.height-band))return false;
  return hasOnlyInsurancePrintMarginText(page,reference);
}
/** Candidate for visual verification; white background rectangles are allowed only after rendering. */
export function hasOnlyInsurancePrintMarginText(page:PdfLayoutPage,reference:PdfLayoutPage):boolean {
  if(!validPageSize(page)||!validPageSize(reference))return false;
  if(page.text.some(t=>!marginText(page,t)))return false;
  const marginSignature=(p:PdfLayoutPage,top:boolean)=>{
    const edge=Math.min(36,p.height*.05);
    const tokens=p.text.filter(t=>top?t.y+t.height<=edge:t.y>=p.height-edge)
      .sort((a,b)=>Math.abs(centerY(a)-centerY(b))<2?a.x-b.x:centerY(a)-centerY(b));
    return normalize(tokens.map(t=>{
      const value=normalize(t.text);
      // A bare number is a page counter only when it matches the actual PDF page position.
      const current=p.pageNumber,total=p.pageCount;
      if(!top&&typeof current==='number'&&typeof total==='number'&&Number.isInteger(current)&&Number.isInteger(total)&&current>0&&current<=total&&
        [String(current),`${current}쪽`,`${current}페이지`,`Page${current}`].some(counter=>value.toLowerCase()===counter.toLowerCase()))return '<page>';
      return value;
    }).join('')).replace(/(?:page)?\d+\/\d+|page\d+of\d+|\d+of\d+|\d+쪽\/\d+쪽/gi,'<page>');
  };
  return [true,false].every(top=>{
    const actual=marginSignature(page,top);
    return !actual||actual===marginSignature(reference,top);
  });
}
/** Identify by document contents, never filenames. Ambiguous combined exports are rejected. */
export function detectInsuranceType(pages:PdfLayoutPage[]):InsuranceType {
 const content=insuranceContentPages(pages).map(p=>p.text.map(t=>normalize(t.text)).join('')).join('');
 const matches=(Object.keys(signatures) as InsuranceType[]).filter(type=>content.includes(signatures[type]));
 if(matches.length!==1)throw new Error(matches.length?'여러 보험 종류가 섞인 PDF입니다. 보험 종류별 PDF로 선택해주세요.':'PDF 내용에서 보험 종류를 확인하지 못했습니다.');
 return matches[0];
}

function group(values: number[], tolerance = .7): number[] {
  const out: number[] = [];
  for (const value of values.sort((a,b)=>a-b)) if (!out.length || value - out[out.length-1] > tolerance) out.push(value);
  return out;
}
function headerMatches(page:PdfLayoutPage,label:string):PdfText[]{
  const matches = page.text.filter(t=>normalize(t.text) === label);
  if(!matches.length&&label==='성명'){
    for(const a of page.text.filter(t=>t.text==='성'))for(const b of page.text.filter(t=>t.text==='명')){
      if(Math.abs(a.y-b.y)<2&&b.x>a.x&&b.x-a.x<90)matches.push({text:label,x:a.x,y:a.y,width:b.x+b.width-a.x,height:a.height});
    }
  }
  {
    const boxes=new Set<string>();
    for(const token of page.text.filter(t=>t.y<page.height*.4)){
      const y=centerY(token),x=centerX(token),rails=group(page.lines.filter(l=>Math.abs(l.x1-l.x2)<.7&&Math.min(l.y1,l.y2)<=y&&Math.max(l.y1,l.y2)>=y).map(l=>l.x1));
      const left=rails.filter(v=>v<x).at(-1),right=rails.find(v=>v>x);if(left===undefined||right===undefined)continue;
      const rules=group(page.lines.filter(l=>Math.abs(l.y1-l.y2)<.7&&Math.min(l.x1,l.x2)<=x&&Math.max(l.x1,l.x2)>=x).map(l=>l.y1));
      const top=rules.filter(v=>v<y).at(-1),bottom=rules.find(v=>v>y);if(top===undefined||bottom===undefined||bottom-top>65)continue;
      const key=[left,right,top,bottom].join(':');if(boxes.has(key))continue;boxes.add(key);
      const words=cellTokens(page,{left,right},top,bottom);
      if(normalize(words.map(t=>t.text).join(''))===label&&!matches.some(t=>centerX(t)>left&&centerX(t)<right&&centerY(t)>top&&centerY(t)<bottom))matches.push({text:label,x:left+1,y:(top+bottom)/2-4,width:right-left-2,height:8});
    }
  }
  return matches;
}
function header(page: PdfLayoutPage, label: string) {
  const matches=headerMatches(page,label);
  if(matches.length!==1)throw new Error(`PDF에서 '${label}' 열을 정확히 확인하지 못했습니다. 원본 양식을 확인해주세요.`);
  return matches[0];
}
function column(page: PdfLayoutPage, token: PdfText) {
  const x = centerX(token), y = centerY(token);
  const lines = group(page.lines.filter(l=>Math.abs(l.x1-l.x2)<.7 && Math.min(l.y1,l.y2)-1<=y && y<=Math.max(l.y1,l.y2)+1).map(l=>l.x1));
  const left = lines.filter(v=>v<x).at(-1);
  // The government employment/accident export leaves the outer right edge open.
  // Use the actual enclosing top/bottom horizontal rules, never a guessed width.
  const ends=page.lines.filter(l=>Math.abs(l.y1-l.y2)<.7&&Math.abs(l.y1-y)<30&&Math.min(l.x1,l.x2)<x&&Math.max(l.x1,l.x2)>x).map(l=>Math.max(l.x1,l.x2));
  const right = lines.find(v=>v>x) ?? (ends.length?Math.min(...ends):undefined);
  if (left===undefined || right===undefined) throw new Error('PDF 열 경계 확인에 실패했습니다. 임의로 금액을 적용하지 않습니다.');
  return {left,right};
}
function cellTokens(page: PdfLayoutPage, col: {left:number;right:number}, top:number,bottom:number) {
  return page.text.filter(t=>centerX(t)>col.left+.1&&centerX(t)<col.right-.1&&centerY(t)>top+.1&&centerY(t)<bottom-.1)
    .sort((a,b)=>Math.abs(a.y-b.y)<2 ? a.x-b.x : a.y-b.y);
}
/** A rowspan can be clipped before its closing horizontal rule at a print break.
 * Accept only connected vertical borders enclosing both identity and money columns. */
function tableBorderBottom(page:PdfLayoutPage,x:number,headerY:number):number|undefined {
  const segments=page.lines.filter(line=>Math.abs(line.x1-line.x2)<.7&&Math.abs(line.x1-x)<1)
    .map(line=>({top:Math.min(line.y1,line.y2),bottom:Math.max(line.y1,line.y2)})).sort((a,b)=>a.top-b.top);
  let end:number|undefined;
  for(const segment of segments){
    if(end===undefined){if(segment.top<=headerY+1&&segment.bottom>=headerY-1)end=segment.bottom;}
    else if(segment.top<=end+1)end=Math.max(end,segment.bottom);
  }
  return end;
}

function numbers(tokens:PdfText[]): number[] {
  const rows: {y:number;text:string}[]=[];
  for(const t of tokens){const row=rows.find(r=>Math.abs(r.y-t.y)<2);if(row)row.text+=t.text;else rows.push({y:t.y,text:t.text});}
  return rows.map(r=>normalize(r.text).replace(/,/g,'')).filter(Boolean).map(s=>{
    if(!/^-?\d+$/.test(s))throw new Error('보험료 숫자 인식이 모호합니다. 자동 적용을 중단했습니다.');
    const n=Number(s);if(!Number.isSafeInteger(n))throw new Error('보험료 범위를 확인해주세요.');return n;
  });
}
function detectMonth(pages:PdfLayoutPage[],type:InsuranceType):string {
  const page=pages[0];
  if(type==='health'){
    const values=page.text.filter(t=>/^20\d{2}(0[1-9]|1[0-2])$/.test(normalize(t.text))&&t.y<page.height*.3);
    if(values.length===1){const value=normalize(values[0].text);return `${value.slice(0,4)}-${value.slice(4)}`;}
  }
  if(type==='pension'){
    const months=new Set<string>(),rows:{y:number;text:PdfText[]}[]=[];
    for(const token of page.text.filter(t=>t.y<page.height*.5)){
      const row=rows.find(r=>Math.abs(r.y-centerY(token))<3);if(row)row.text.push(token);else rows.push({y:centerY(token),text:[token]});
      const isolated=normalize(token.text).match(/^(20\d{2})년(0?[1-9]|1[0-2])월분$/);if(isolated)months.add(isolated[1]+'-'+isolated[2].padStart(2,'0'));
    }
    for(const row of rows){const text=normalize(row.text.sort((a,b)=>a.x-b.x).map(t=>t.text).join(''));if(!text.includes(signatures.pension))continue;const m=text.match(/(20\d{2})년(0?[1-9]|1[0-2])월(?:분)?/);if(m)months.add(m[1]+'-'+m[2].padStart(2,'0'));}
    if(months.size===1)return [...months][0];
  }
  if(type==='employment'||type==='accident'){
    const yr=header(page,'부과년도:'),mo=header(page,'부과월:');
    const year=page.text.find(t=>t.x>yr.x+yr.width&&t.x<mo.x&&Math.abs(t.y-yr.y)<3&&/^20\d{2}년$/.test(t.text));
    const month=page.text.find(t=>t.x>mo.x+mo.width&&t.x<mo.x+130&&Math.abs(t.y-mo.y)<3&&/^\d{1,2}월$/.test(t.text));
    if(year&&month)return `${year.text.slice(0,4)}-${month.text.replace('월','').padStart(2,'0')}`;
  }
  throw new Error('PDF의 부과 연월을 확인하지 못했습니다. 파일 이름으로 추측하지 않습니다.');
}

/** Only known tabular originals are accepted; unsupported scans/formats fail closed. */
export function parseInsuranceLayout(pages:PdfLayoutPage[],type:InsuranceType,skipBlankRows=false,options:{reviewIncompleteHealth?:boolean}={}):ParsedInsurance {
  if(!pages.length||pages.length>60)throw new Error('PDF는 1~60페이지까지 처리할 수 있습니다.');
  const contentPages=insuranceContentPages(pages),reference=contentPages[0];
  if(!reference)throw new Error('PDF에 읽을 내용이 없습니다. 빈 페이지뿐인지 확인해주세요.');
  const allText=contentPages.map(p=>p.text.map(t=>normalize(t.text)).join('')).join('');
  const signature=signatures[type];
  if(!allText.includes(signature))throw new Error('선택한 보험 종류와 PDF 양식이 다르거나, 글자를 읽을 수 없는 PDF입니다.');
  const monthPages=type==='health'?contentPages.filter(page=>headerMatches(page,'성명').length):contentPages;
  if(!monthPages.length)throw new Error('PDF에 성명 열이 있는 직원 페이지가 없습니다.');
  const month=detectMonth(monthPages,type),people:ParsedPerson[]=[],healthValues:number[][]=[];
  if(type==='health'){
    const cache=new Map<PdfLayoutPage,Map<string,PdfText[]>>();
    const headers=(page:PdfLayoutPage,label:string)=>{let table=cache.get(page);if(!table){table=new Map();cache.set(page,table);}let found=table.get(label);if(!found){found=headerMatches(page,label);table.set(label,found);}return found;};
    const paired=readHealthPairs(pages,month,{headers,column,bottom:tableBorderBottom,blank:page=>isBlankInsurancePage(page,reference)},skipBlankRows,!!options.reviewIncompleteHealth);
    if(paired)return paired;
  }
  let skippedRows=0;
  const pendingHealthRows:PendingHealthRow[]=[];
  // Local parse-only identity evidence. Never include certificate/resident IDs in parsed output or DB entries.
  const healthIdentity:{certificate:string;resident:string;reason:string}[]=[],healthStarts:boolean[]=[],healthKinds:string[]=[];
  pages.forEach((page,pageIndex)=>{
    // Keep the original page array/index: redaction fragments must still point at the original PDF.
    // Requested health-PDF policy: a page without a recognized 성명 heading is not an employee page.
    if(type==='health'&&!headerMatches(page,'성명').length)return;
    if(isBlankInsurancePage(page,reference))return;
    let nameHead:PdfText;
    try{nameHead=header(page,type==='employment'||type==='accident'?'근로자명':'성명');}
    catch(error){throw new Error(`${pageIndex+1}페이지: ${error instanceof Error?error.message:'직원 이름 열을 확인하지 못했습니다.'}`);}
    const nameCol=column(page,nameHead),nameX=centerX(nameHead);
    const edges=group(page.lines.filter(l=>Math.abs(l.y1-l.y2)<.7&&Math.min(l.x1,l.x2)<=nameX&&nameX<=Math.max(l.x1,l.x2)&&l.y1>centerY(nameHead)).map(l=>l.y1));
    const pensionColumn=(labels:string[],required=true)=>{const matches=page.text.filter(t=>labels.includes(normalize(t.text).replace(/[()（）]/g,'').replace(/원$/,''))&&Math.abs(centerY(t)-centerY(nameHead))<20);if(matches.length>1||(required&&matches.length!==1))throw new Error('연금 부담금 열을 정확히 확인하지 못했습니다.');return matches.length?column(page,matches[0]):null;};
    const pensionTotal=type==='pension'?pensionColumn(['연금보험료'],allText.includes('국민연금보험료결정내역서')):null;
    const moneyCols=type==='pension'?[pensionColumn(['본인기여금','근로자기여금','가입자기여금'])!,pensionColumn(['사용자부담금'])!]
      :[column(page,header(page,type==='health'?'고지보험료':'보험료합계'))];
    const optionalColumn=(label:string)=>{const matches=page.text.filter(t=>normalize(t.text)===label);return matches.length===1?column(page,matches[0]):null;};
    const certificateCol=type==='health'?optionalColumn('증번호'):null,residentCol=type==='health'?optionalColumn('주민번호'):null;
    const kindCol=type==='health'?optionalColumn('구분'):null;
    const reasonHeads=type==='health'?page.text.filter(t=>['정산','정산사유'].includes(normalize(t.text))&&Math.abs(centerY(t)-centerY(nameHead))<20):[];
    const reasonCol=reasonHeads.length===1?column(page,reasonHeads[0]):null;
    if(kindCol&&edges.length){
      const top=edges.at(-1)!;
      const bottoms=[nameCol.left,nameCol.right,moneyCols[0].left,moneyCols[0].right].map(x=>tableBorderBottom(page,x,centerY(nameHead)));
      if(bottoms.every((value):value is number=>value!==undefined)){
        const bottom=Math.min(...bottoms),name=cellTokens(page,nameCol,top,bottom),kind=normalize(cellTokens(page,kindCol,top,bottom).map(t=>t.text).join(''));
        if(bottom>top+1&&name.length&&kind==='건강'&&numbers(cellTokens(page,moneyCols[0],top,bottom)).length===1)edges.push(bottom);
      }
    }
    if(edges.length<2)throw new Error('직원 행의 시작과 끝을 확인하지 못했습니다.');
    let priorBodyRow=false;
    for(let i=0;i<edges.length-1;i++){
      const top=edges[i],bottom=edges[i+1];
      const middle=(top+bottom)/2;
      if(![nameCol.left,nameCol.right].every(x=>page.lines.some(l=>Math.abs(l.x1-l.x2)<.7&&Math.abs(l.x1-x)<1&&Math.min(l.y1,l.y2)<=middle&&middle<=Math.max(l.y1,l.y2))))continue;
      const rawName=normalize(cellTokens(page,nameCol,top,bottom).map(t=>t.text).join(''));
      const name=skipBlankRows&&/^[-—–]$/.test(rawName)?'':rawName;
      if(/^(합계|총계|계|가입자합계|대상인원)$/.test(name))continue;
      const values=moneyCols.map(c=>{
        const tokens=cellTokens(page,c,top,bottom);
        if(skipBlankRows&&/^[-—–]$/.test(normalize(tokens.map(token=>token.text).join(''))))return [];
        return numbers(tokens);
      });
      const firstBodyRow=!priorBodyRow;
      if(name||values.some(value=>value.length))priorBodyRow=true;
      const healthKind=kindCol?normalize(cellTokens(page,kindCol,top,bottom).map(t=>t.text).join('')):'';
      // Browsers can repeat a rowspan's identity on the next printed page.
      // A matching name alone is insufficient when identifier columns exist.
      if(type==='health'&&name&&healthKind==='요양'&&values[0].length===1){
        const previous=people.at(-1),amounts=healthValues.at(-1),fragment=previous?.fragments.at(-1),identity=healthIdentity.at(-1);
        const adjacent=fragment&&(firstBodyRow&&fragment.page===pageIndex-1||fragment.page===pageIndex&&Math.abs(fragment.bottom-top)<1);
        const identityValue=(col:typeof certificateCol)=>col?normalize(cellTokens(page,col,top,bottom).map(t=>t.text).join('')):'';
        const identityMatches=!!(certificateCol||residentCol)&&(!certificateCol||!!identity?.certificate&&identity.certificate===identityValue(certificateCol))
          &&(!residentCol||!!identity?.resident&&identity.resident===identityValue(residentCol));
        if(previous?.name===name&&healthStarts.at(-1)&&amounts?.length===1&&adjacent&&identityMatches){
          amounts.push(values[0][0]);previous.fragments.push({page:pageIndex,top,bottom});
          previous.source={type:'health',healthBilledTotal:amounts[0],careBilledTotal:amounts[1]};continue;
        }
      }
      if(!name){
        if(type==='health'&&values[0].length){
          const previous=people.at(-1),amounts=healthValues.at(-1);
          const fragment=previous?.fragments.at(-1);
          const acrossPage=firstBodyRow&&fragment?.page===pageIndex-1;
          const samePage=healthStarts.at(-1)&&fragment?.page===pageIndex&&Math.abs(fragment.bottom-top)<1;
          const isContinuation=kindCol?healthStarts.at(-1)&&healthKind==='요양'&&(acrossPage||samePage):!skipBlankRows||acrossPage;
          if(!previous||!amounts||amounts.length!==1||values[0].length!==1||!isContinuation){
            if(skipBlankRows){
              skippedRows++;
              if(options.reviewIncompleteHealth&&values[0].length===1)pendingHealthRows.push({name:'',health:healthKind==='건강'?values[0][0]:null,care:healthKind==='요양'?values[0][0]:null,fragments:[{page:pageIndex,top,bottom}]});
              continue;
            }
            throw new Error('페이지에 걸친 건강·요양 행을 확인하지 못했습니다.');
          }
          amounts.push(...values[0]);previous.fragments.push({page:pageIndex,top,bottom});
          previous.source={type:'health',healthBilledTotal:amounts[0],careBilledTotal:amounts[1]};
        }else if(values.some(v=>v.length)){
          if(skipBlankRows){skippedRows++;continue;}
          throw new Error('이름 없는 보험료 행이 있습니다. 자동 적용과 마스킹을 중단했습니다.');
        }
        continue;
      }
      if(!/^[가-힣a-zA-Z·.()-]+$/.test(name))throw new Error(`직원 이름을 확인하지 못했습니다. ${pageIndex+1}페이지 ${Math.round(top)}~${Math.round(bottom)} 위치`);
      const missingAmount=type==='employment'?values[0].length<4:values.some(value=>!value.length);
      if(skipBlankRows&&missingAmount){skippedRows++;continue;}
      let source:NoticeAmounts;
      if(type==='health'){
        if(values[0].length<1||values[0].length>2)throw new Error(`${name}: 건강·요양 두 행을 확인해주세요.`);
        healthValues.push(values[0]);source={type,healthBilledTotal:values[0][0],careBilledTotal:values[0][1]??0};
        const value=(col:typeof certificateCol)=>col?normalize(cellTokens(page,col,top,bottom).map(t=>t.text).join('')):'';
        const reasonText=value(reasonCol),reason=['상실지연반환','퇴직정산보험료'].find(label=>reasonText===label||reasonText===label.repeat(2))||'';
        healthIdentity.push({certificate:value(certificateCol),resident:value(residentCol),reason});
        healthStarts.push(healthKind==='건강');
        healthKinds.push(healthKind);
      }else if(type==='pension'){
        if(values.some(v=>v.length!==1))throw new Error(`${name}: 연금 부담금 확인 필요`);
        if(pensionTotal){
          const tokens=cellTokens(page,pensionTotal,top,bottom);
          const blank=skipBlankRows&&(!tokens.length||/^[-—–]$/.test(normalize(tokens.map(token=>token.text).join(''))));
          const total=blank?[]:numbers(tokens);
          if(!blank&&(total.length!==1||!Number.isSafeInteger(values[0][0]+values[1][0])||total[0]!==values[0][0]+values[1][0]))throw new Error('연금 합계와 개인·회사 부담금이 맞지 않습니다.');
        }
        source={type,employee:values[0][0],employer:values[1][0]};
      }else if(type==='employment'){
        if(values[0].length!==4||values[0][0]+values[0][1]+values[0][2]!==values[0][3])throw new Error(`${name}: 고용보험 3개 항목과 소계가 맞지 않습니다.`);
        source={type,employeeUnemployment:values[0][0],employerUnemployment:values[0][1],employerSupport:values[0][2]};
      }else{
        if(values[0].length!==1)throw new Error(`${name}: 산재보험 합계 확인 필요`);
        source={type,billedEmployerTotal:values[0][0],wageClaimIncluded:0};
      }
      people.push({key:`row-${people.length+1}`,name,source,fragments:[{page:pageIndex,top,bottom}]});
    }
  });
  if(!skipBlankRows&&(!people.length||healthValues.some(v=>v.length!==2)))throw new Error('일부 직원의 건강·요양 행이 불완전합니다. 자동 적용할 수 없습니다.');
  const unique:ParsedPerson[]=[],names=new Map<string,{person:ParsedPerson;identity:typeof healthIdentity[number]|undefined;reasons:Set<string>}>();
  people.forEach((person,index)=>{
    if(type==='health'&&healthValues[index].length!==2){
      skippedRows++;
      if(options.reviewIncompleteHealth)pendingHealthRows.push({name:person.name,health:healthKinds[index]==='건강'?healthValues[index][0]:null,care:healthKinds[index]==='요양'?healthValues[index][0]:null,fragments:person.fragments});
      return;
    }
    const identity=healthIdentity[index],previous=names.get(person.name);
    if(previous){
      const sameIdentity=type==='health'&&identity&&previous.identity&&/^\d{11}$/.test(identity.certificate)&&/^\d{6}-\d\*{6}$/.test(identity.resident)
        &&identity.certificate===previous.identity.certificate&&identity.resident===previous.identity.resident;
      if(!sameIdentity||!identity.reason||!previous.identity?.reason||previous.reasons.has(identity.reason)||previous.person.source.type!=='health'||person.source.type!=='health')throw new Error('동명이인 또는 중복 직원 행이 있습니다. 별도 확인이 필요합니다.');
      const health=previous.person.source.healthBilledTotal+person.source.healthBilledTotal,care=previous.person.source.careBilledTotal+person.source.careBilledTotal;
      if(!Number.isSafeInteger(health)||!Number.isSafeInteger(care))throw new Error('정산 보험료 합계 범위를 확인해주세요.');
      previous.person.source={type:'health',healthBilledTotal:health,careBilledTotal:care};previous.person.fragments.push(...person.fragments);previous.reasons.add(identity.reason);
    }else{
      const copy={...person,fragments:[...person.fragments]};unique.push(copy);names.set(person.name,{person:copy,identity,reasons:new Set(identity?.reason?[identity.reason]:[])});
    }
  });
  return {type,month,people:unique,pages,...(pages.some(page=>page.recognition==='image')?{recognition:'image' as const}:{}),
    ...(pendingHealthRows.length?{pendingHealthRows}:{}),
    ...(skippedRows?{skippedRows,redactionVerified:false as const}:{})};
}
