import type { InsuranceType, NoticeAmounts } from './insurance.ts';
import { detectInsuranceType,parseInsuranceLayout,insuranceContentPages, type ParsedInsurance, type PdfLayoutPage, type PdfText } from './pdf-layout.ts';
import type { EvidenceTable } from './pdf-evidence-table.ts';

type Field = 'name' | 'total' | 'healthBilledTotal' | 'careBilledTotal' | 'employee' | 'employer'
  | 'employeeUnemployment' | 'employerUnemployment' | 'employerSupport' | 'billedEmployerTotal' | 'wageClaimIncluded';
type Box = { left: number; right: number; top: number; bottom: number };
type Reading = { value: string; uncertain: boolean };
export type FlexibleRow = { key: string; page: number; top: number; bottom: number; fields: Partial<Record<Field, Reading>>; preview?: string;previews?:{page:number;src:string}[];fragments?:ParsedInsurance['people'][number]['fragments'] };
export type FlexibleDraft = {
  type: InsuranceType; month: string | null; pages: PdfLayoutPage[]; rows: FlexibleRow[]; skippedRows: number; evidenceTables: EvidenceTable[];
  monthPreview?: string;
  healthLayoutReview?:boolean;
  healthGeometryVerified?:boolean;
  healthPairDiagnostics?:ParsedInsurance['healthPairDiagnostics'];
};
export type FlexibleCorrections = Record<string, Partial<Record<Field, string>>>;
export type ScannedLayout = { ink: (box: Box) => boolean; preview?: (box: Box) => string };

const nameLabels = ['성명', '이름', '가입자성명', '가입자명', '가입자이름', '근로자성명', '근로자명', '근로자이름', '직원명', '피보험자성명', '피보험자명'];
const namePattern = /^[\p{L}\p{M}·.'()\-]{2,100}$/u;
const headings: Record<InsuranceType, Partial<Record<Field, string[]>>> = {
  health: {
    healthBilledTotal: ['건강보험개인부담금', '건강보험본인부담금', '건강보험근로자부담금', '건강보험가입자부담금', '건강보험고지보험료'],
    careBilledTotal: ['장기요양개인부담금', '장기요양본인부담금', '장기요양근로자부담금', '장기요양보험개인부담금', '장기요양보험료본인부담금', '장기요양고지보험료'],
  },
  pension: {
    employee: ['개인부담금', '본인부담금', '가입자부담금', '근로자부담금', '본인기여금', '근로자기여금', '가입자기여금', '국민연금개인부담금'],
    employer: ['회사부담금', '사업주부담금', '사업장부담금', '사용자부담금', '국민연금회사부담금'],
    total: ['연금보험료', '연금보험료합계', '국민연금합계', '보험료합계', '부담금합계'],
  },
  employment: {
    employeeUnemployment: ['실업급여근로자부담금', '실업급여개인부담금', '실업급여본인부담금', '근로자실업급여', '근로자부담실업급여'],
    employerUnemployment: ['실업급여사업주부담금', '실업급여사업장부담금', '실업급여회사부담금', '사업주실업급여', '사업주부담실업급여'],
    employerSupport: ['고용안정직업능력개발', '고용안정직업능력개발보험료', '고용안정직업능력개발사업보험료', '고용안정직업능력개발사업', '고안직능보험료', '고안직능'],
    total: ['고용보험료합계', '보험료합계', '고용보험합계', '부담금합계'],
  },
  accident: {
    billedEmployerTotal: ['산재보험료', '산재보험고지보험료', '산재보험사업주부담금'],
    wageClaimIncluded: ['임금채권부담금', '임금채권보장부담금'],
    total: ['산재보험료및임금채권부담금합계', '산재임금채권합계'],
  },
};
const required: Record<InsuranceType, Field[]> = {
  health: ['name', 'healthBilledTotal', 'careBilledTotal'],
  pension: ['name', 'employee', 'employer'],
  employment: ['name', 'employeeUnemployment', 'employerUnemployment', 'employerSupport'],
  accident: ['name', 'billedEmployerTotal'],
};
export const flexibleFieldLabels: Record<Field, string> = {
  name: '문서 이름', total: '고지 합계', healthBilledTotal: '건강보험 개인 부담금', careBilledTotal: '장기요양 개인 부담금',
  employee: '연금 개인 부담금', employer: '연금 회사 부담금', employeeUnemployment: '실업급여 개인 부담금',
  employerUnemployment: '실업급여 회사 부담금', employerSupport: '고용안정·직업능력개발 부담금',
  billedEmployerTotal: '산재보험료', wageClaimIncluded: '임금채권부담금',
};

const compact = (text: string) => text.normalize('NFKC').replace(/\s/g, '');
const label = (text: string) => compact(text).replace(/\(원\)$|\[원\]$/u, '').replace(/[·.()/:\-]/gu, '');
const xMid = (token: PdfText) => token.x + token.width / 2;
const yMid = (token: PdfText) => token.y + token.height / 2;
const close = (left: number, right: number) => Math.abs(left - right) <= 1.6;
const validText = (token: PdfText) => [token.x, token.y, token.width, token.height].every(Number.isFinite);
const unsupported = () => new Error('보험 종류·고지 월 또는 직원 표의 열과 행을 확인하지 못했습니다. 보험별로 분리된 선명한 원본 PDF를 선택해주세요.');

export function insuranceWon(text: string): number | null {
  const value = text.normalize('NFKC').trim().replace(/^[−–]/u, '-').replace(/\s*원$/u, '');
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)$/u.test(value)) return null;
  const number = Number(value.replace(/,/gu, ''));
  return Number.isSafeInteger(number) ? number : null;
}

function textRows(tokens: PdfText[]): PdfText[][] {
  const rows: PdfText[][] = [];
  for (const token of [...tokens].sort((a, b) => yMid(a) - yMid(b) || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && Math.abs(yMid(row[0]) - yMid(token)) <= Math.max(2, Math.min(row[0].height, token.height) * .38)) row.push(token);
    else rows.push([token]);
  }
  return rows.map(row => row.sort((a, b) => a.x - b.x));
}

function metadata(tokens: PdfText[]) {
  const types = new Set<InsuranceType>(), months = new Set<string>();
  const identifiers: [InsuranceType, RegExp][] = [
    ['health', /건강보험|건강장기요양|건강요양/u], ['pension', /국민연금/u],
    ['employment', /고용보험|\(고용\)근로자/u], ['accident', /산재보험|산업재해보상보험|\(산재\)근로자/u],
  ];
  for (const row of textRows(tokens)) {
    if (row.some(token => (token.confidence ?? 100) < 82)) continue;
    const text = compact(row.map(token => token.text).join(''));
    const title = /고지|결정|산출|근로자내역|부과내역|납부내역/u.test(text);
    if (title) for (const [type, pattern] of identifiers) if (pattern.test(text)) types.add(type);
    if (!title && !/^(부과|고지|보험료)(연월|년월|년도|월|귀속)|^귀속(연월|년월)/u.test(text)) continue;
    for (const match of text.matchAll(/(20\d{2})(?:년(?:도)?(?:부과월|고지월)?[:：]?|[.\/-])([01]?\d)(?=월|[^\d]|$)/gu)) {
      const month = Number(match[2]);
      if (month >= 1 && month <= 12) months.add(match[1] + '-' + String(month).padStart(2, '0'));
    }
    const compactMonth = text.match(/^(?:부과|고지|귀속)(?:연월|년월)[:：]?(20\d{2})(0[1-9]|1[0-2])$/u);
    if (compactMonth) months.add(compactMonth[1] + '-' + compactMonth[2]);
  }
  return { types, months };
}

function cells(page: PdfLayoutPage, box: Box) {
  return page.text.filter(token => validText(token) && xMid(token) > box.left && xMid(token) < box.right
    && yMid(token) > box.top && yMid(token) < box.bottom);
}

/** Merge contiguous printed rules without inventing lines through gaps in the table. */
function rules(page: PdfLayoutPage, vertical: boolean) {
  const values = page.lines.flatMap(line => {
    const [a, b, c, d] = vertical ? [line.x1, line.y1, line.x2, line.y2] : [line.y1, line.x1, line.y2, line.x2];
    return [a, b, c, d].every(Number.isFinite) && close(a, c) && Math.abs(b - d) >= 4
      ? [{ at: (a + c) / 2, start: Math.min(b, d), end: Math.max(b, d) }] : [];
  }).sort((a, b) => a.at - b.at || a.start - b.start);
  const groups: typeof values[] = [];
  for (const value of values) {
    const group = groups.at(-1);
    if (group && close(group[0].at, value.at)) group.push(value);
    else groups.push([value]);
  }
  return groups.flatMap(group => {
    const merged: typeof values = [];
    for (const rule of group.sort((a, b) => a.start - b.start)) {
      const last = merged.at(-1);
      if (last && rule.start <= last.end + 1.6) last.end = Math.max(last.end, rule.end);
      else merged.push({ ...rule });
    }
    return merged;
  }).sort((a, b) => a.at - b.at);
}

function tableBands(page: PdfLayoutPage) {
  const horizontal = rules(page, false).filter(rule => rule.end - rule.start >= page.width * .25);
  const vertical = rules(page, true);
  return horizontal.flatMap(top => {
    const edges = horizontal.filter(rule => close(rule.start, top.start) && close(rule.end, top.end) && rule.at > top.at + 4);
    const headerBottom = edges[0]?.at;
    if (headerBottom === undefined || headerBottom - top.at > 65) return [];
    const rails = vertical.filter(rule => rule.at >= top.start - 1.6 && rule.at <= top.end + 1.6
      && rule.start <= top.at + 1.6 && rule.end >= headerBottom - 1.6);
    if (rails.length < 3 || rails.length > 40 || !close(rails[0].at, top.start) || !close(rails.at(-1)!.at, top.end)) return [];
    return [{ top, headerBottom, rails, edges }];
  });
}

export function flexibleHeaderBoxes(page: PdfLayoutPage): Box[] {
  // Crop the first band of a printed grid, not the employee rows below it.
  return tableBands(page).filter(({ top, rails }) => rails.some(rail => close(rail.start, top.at)))
    .slice(0, 3).flatMap(({ top, headerBottom, rails }) => rails.slice(0, -1).map((rail, index) => ({
      left: rail.at, right: rails[index + 1].at, top: top.at, bottom: headerBottom,
    })));
}

function findTable(page: PdfLayoutPage, type: InsuranceType) {
  const labels = { name: nameLabels, ...headings[type] };
  const tables = [];
  for (const { top, headerBottom, rails, edges } of tableBands(page)) {
    if (rails.length < required[type].length + 1) continue;
    const fields = new Map<Field, [number, number]>();
    let duplicate = false, unknownCharge = false;
    for (const [index, rail] of rails.slice(0, -1).entries()) {
      const right = rails[index + 1].at;
      const tokens = cells(page, { left: rail.at, right, top: top.at, bottom: headerBottom });
      const heading = label(textRows(tokens).flat().map(token => token.text).join(''));
      const field = (Object.keys(labels) as Field[]).find(key => labels[key]?.includes(heading));
      const lowConfidence = tokens.some(token => (token.confidence ?? 100) < 82);
      if (!field) {
        if (/부담금|기여금|보험료|실업급여|임금채|고안직능/u.test(heading)
          && !/^(기준|산정|정산|환급|당월|납부기한)/u.test(heading)) unknownCharge = true;
        continue;
      }
      if (lowConfidence || fields.has(field)) duplicate = true;
      fields.set(field, [rail.at, right]);
    }
    if (duplicate || unknownCharge || !required[type].every(field => fields.has(field))) continue;
    const end = Math.min(...rails.map(rail => rail.end));
    if (!rails.every(rail => close(rail.end, end))) throw unsupported();
    const bodyEdges = edges.filter(rule => rule.at <= end + 1.6).map(rule => rule.at);
    if (!bodyEdges.length || !close(bodyEdges.at(-1)!, end)) throw unsupported();
    tables.push({ top: top.at, left: top.start, right: top.end, edges: bodyEdges, fields });
  }
  if (tables.length !== 1) throw unsupported();
  return tables[0];
}

function readCell(page: PdfLayoutPage, box: Box, field: Field, scan?: ScannedLayout) {
  const tokens = cells(page, box);
  const lines = textRows(tokens);
  const raw = lines.flat().map(token => token.text.trim()).join('');
  const text = compact(raw);
  const blank = !text ? !scan?.ink(box) : /^[-—–]$/u.test(text) && tokens.every(token => (token.confidence ?? 100) >= 98);
  const fragments = lines[0] || [];
  const separated = fragments.some((token, index) => index > 0 && token.x - fragments[index - 1].x - fragments[index - 1].width
    > Math.max(2, Math.min(token.height, fragments[index - 1].height) * .45));
  const number = field === 'name' || separated ? null : insuranceWon(raw);
  const valid = lines.length === 1 && (field === 'name' ? namePattern.test(text) : number !== null);
  const uncertain = !blank && (!valid || tokens.some(token => (token.confidence ?? 100) < (field === 'name' ? 96 : 98)));
  const value = valid ? (field === 'name' ? text : String(number)) : '';
  return { value, uncertain, blank, summary: field === 'name' && /^(합계|총계|소계|계|대상인원|가입자합계)$/u.test(text)
    && tokens.every(token => (token.confidence ?? 100) >= 98) };
}

function sumFields(type: InsuranceType): Field[] {
  if (type === 'pension') return ['employee', 'employer'];
  if (type === 'employment') return ['employeeUnemployment', 'employerUnemployment', 'employerSupport'];
  if (type === 'accident') return ['billedEmployerTotal', 'wageClaimIncluded'];
  return [];
}

function checkTotal(type: InsuranceType, fields: FlexibleRow['fields']) {
  if (!fields.total) return true;
  const total = insuranceWon(fields.total.value);
  const parts = sumFields(type).filter(field => fields[field]).map(field => insuranceWon(fields[field]!.value));
  if (!parts.length || parts.some(part => part === null)) return false;
  const sum = parts.reduce<number>((result, part) => result + part!, 0);
  return Number.isSafeInteger(sum) && total === sum;
}

export function readFlexiblePage(page: PdfLayoutPage, index: number, expected: InsuranceType | 'auto', scan?: ScannedLayout) {
  const candidates = metadata(page.text.filter(token => token.y < page.height * .38)).types;
  if (candidates.size > 1 || (expected === 'auto' && candidates.size !== 1)) throw unsupported();
  const type = expected === 'auto' ? [...candidates][0] : expected;
  if (candidates.size && !candidates.has(type)) throw unsupported();
  const table = findTable(page, type);
  const { months, types } = metadata(page.text.filter(token => yMid(token) < table.top));
  if (types.size > 1 || (types.size && !types.has(type))) throw unsupported();
  const rows: FlexibleRow[] = [];
  let skippedRows = 0;
  for (const [rowIndex, top] of table.edges.slice(0, -1).entries()) {
    const bottom = table.edges[rowIndex + 1];
    const fields: FlexibleRow['fields'] = {};
    let missingRequired = false, summary = false;
    for (const [field, [left, right]] of table.fields) {
      const reading = readCell(page, { left, right, top, bottom }, field, scan);
      if (reading.summary) { summary = true; break; }
      if (!reading.blank) fields[field] = { value: reading.value, uncertain: reading.uncertain };
      else if (required[type].includes(field)) missingRequired = true;
    }
    if (summary || !Object.keys(fields).length) continue;
    if (missingRequired) { skippedRows++; continue; }
    if (!checkTotal(type, fields)) for (const field of ['total', ...sumFields(type)] as Field[]) {
      if (fields[field]) fields[field].uncertain = true;
    }
    const row = { key: '', page: index, top, bottom, fields };
    const preview = needsFlexibleReview(row) ? scan?.preview?.({ left: table.left, right: table.right, top, bottom }) : undefined;
    rows.push({ ...row, preview });
  }
  const evidenceTable: EvidenceTable = {
    page: index, headerTop: table.top, rowEdges: table.edges,
    columns: [...table.fields].map(([field, [left, right]]) => ({ left, right, label: flexibleFieldLabels[field] })),
  };
  return { type, months: [...months], identifiedType: types.size === 1, rows, skippedRows, evidenceTable, scanned: !!scan };
}

export function collectFlexibleInsurance(pages: PdfLayoutPage[], results: ReturnType<typeof readFlexiblePage>[]): FlexibleDraft {
  const types = new Set(results.map(result => result.type));
  const months = new Set(results.flatMap(result => result.months));
  if (types.size !== 1 || months.size > 1 || !results.some(result => result.identifiedType)) throw unsupported();
  const type = [...types][0];
  const rows = results.flatMap(result => result.rows).map((row, index) => ({ ...row, key: 'row-' + (index + 1) }));
  const month = [...months][0] ?? null;
  // A missing month can be confirmed only after the employment scan's type
  // and staff table have both been identified.
  if (!month && !(type === 'employment' && rows.length && results.some(result => result.scanned))) throw unsupported();
  const names = new Map<string, FlexibleRow[]>();
  for (const row of rows) {
    const key = row.fields.name!.value.toLowerCase();
    names.set(key, [...(names.get(key) || []), row]);
  }
  for (const group of names.values()) if (group.length > 1) for (const row of group) row.fields.name!.uncertain = true;
  return {
    type, month, pages, rows,
    skippedRows: results.reduce((sum, result) => sum + result.skippedRows, 0),
    evidenceTables: results.map(result => result.evidenceTable),
  };
}

/** Every nonblank page has to contain an identifiable employee table. */
export function readFlexibleInsurance(pages: PdfLayoutPage[], expected: InsuranceType | 'auto'): FlexibleDraft {
  const content = insuranceContentPages(pages);
  const types = new Set(content.flatMap(page => [...metadata(page.text.filter(token => token.y < page.height * .38)).types]));
  if (types.size !== 1) throw unsupported();
  const type = [...types][0];
  if (expected !== 'auto' && expected !== type) throw unsupported();
  return collectFlexibleInsurance(pages, content.map(page => readFlexiblePage(page, pages.indexOf(page), type)));
}

export const needsFlexibleReview = (row: FlexibleRow) => Object.values(row.fields).some(field => field.uncertain);
export const isFlexibleBillingMonth = (month: string) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(month);

/** Text and local OCR must share the same cross-page health/care queue. */
export function readJoinedHealthDraft(pages:PdfLayoutPage[],expected:InsuranceType|'auto'):FlexibleDraft|null{
 try{
  if((expected==='auto'?detectInsuranceType(pages):expected)!=='health')return null;
  const parsed=parseInsuranceLayout(pages,'health',true,{reviewIncompleteHealth:true});
  const fragments=[...parsed.people.flatMap(person=>person.fragments),...(parsed.pendingHealthRows||[]).flatMap(row=>row.fragments)];
  if(insuranceContentPages(pages).some(page=>!fragments.some(fragment=>pages[fragment.page]===page)))return null;
  return healthLayoutDraft(parsed);
 }catch{return null;}
}

/** Keep incomplete health rows visible for confirmation instead of labelling them blank. */
export function healthLayoutDraft(parsed:ParsedInsurance):FlexibleDraft{
 if(parsed.type!=='health'||!parsed.people.length&&!parsed.pendingHealthRows?.length)throw new Error('확인할 건강보험 행이 없습니다.');
 const values:{name:string;health:number|null;care:number|null;fragments:ParsedInsurance['people'][number]['fragments'];uncertainFields?:ParsedInsurance['people'][number]['uncertainFields']}[]=[...parsed.people.map(person=>({name:person.name,health:person.source.type==='health'?person.source.healthBilledTotal:null,care:person.source.type==='health'?person.source.careBilledTotal:null,fragments:person.fragments,uncertainFields:person.uncertainFields})),...(parsed.pendingHealthRows||[])];
 const rows:FlexibleRow[]=values.map((row,index)=>({key:'row-'+(index+1),page:row.fragments[0].page,top:row.fragments[0].top,bottom:row.fragments[0].bottom,fragments:row.fragments,
  fields:{name:{value:row.name,uncertain:!namePattern.test(row.name)||!!row.uncertainFields?.includes('name')},healthBilledTotal:{value:row.health===null?'':String(row.health),uncertain:row.health===null||!!row.uncertainFields?.includes('healthBilledTotal')},careBilledTotal:{value:row.care===null?'':String(row.care),uncertain:row.care===null||!!row.uncertainFields?.includes('careBilledTotal')}}}));
 return {type:'health',month:parsed.month,pages:parsed.pages,rows,skippedRows:Math.max(0,(parsed.skippedRows||0)-(parsed.pendingHealthRows?.length||0)),evidenceTables:[],healthLayoutReview:true,healthGeometryVerified:parsed.redactionVerified!==false&&!parsed.pendingHealthRows?.length,healthPairDiagnostics:parsed.healthPairDiagnostics};
}

export function confirmFlexibleInsurance(draft: FlexibleDraft, corrections: FlexibleCorrections = {}, confirmedMonth?: string): ParsedInsurance {
  const month = draft.month ?? confirmedMonth;
  if (!month || !isFlexibleBillingMonth(month)) throw new Error('원본에서 확인한 고지 월을 입력해주세요.');
  if (draft.month && confirmedMonth && confirmedMonth !== draft.month) throw new Error('PDF에서 확인된 고지 월과 다릅니다.');
  const names = new Set<string>();
  let skippedRows = draft.skippedRows;
  const people = draft.rows.flatMap(row => {
    const fields = { ...row.fields };
    for (const [key, field] of Object.entries(fields) as [Field, Reading][]) {
      if (!field.uncertain) continue;
      const value = corrections[row.key]?.[key];
      if (value === undefined) throw new Error('표시된 이름과 금액을 원본에서 확인해주세요.');
      if (!value.trim()) { skippedRows++; return []; }
      fields[key] = { value, uncertain: false };
    }
    const name = compact(fields.name!.value);
    const number = (field: Field) => {
      const value = insuranceWon(fields[field]?.value ?? '');
      if (value === null) throw new Error('표시된 금액을 원 단위로 확인해주세요.');
      return value;
    };
    if (!namePattern.test(name) || names.has(name.toLowerCase())) throw new Error('이름이 비어 있거나 중복됩니다. 원본과 확인해주세요.');
    names.add(name.toLowerCase());
    if (!checkTotal(draft.type, fields)) throw new Error('개별 금액과 고지 합계가 맞는지 확인해주세요.');
    let source: NoticeAmounts;
    switch (draft.type) {
      case 'health': source = { type: 'health', healthBilledTotal: number('healthBilledTotal'), careBilledTotal: number('careBilledTotal') }; break;
      case 'pension': source = { type: 'pension', employee: number('employee'), employer: number('employer') }; break;
      case 'employment': source = { type: 'employment', employeeUnemployment: number('employeeUnemployment'), employerUnemployment: number('employerUnemployment'), employerSupport: number('employerSupport') }; break;
      case 'accident': {
        const wageClaimIncluded = fields.wageClaimIncluded ? number('wageClaimIncluded') : 0;
        const billedEmployerTotal = number('billedEmployerTotal') + wageClaimIncluded;
        if (!Number.isSafeInteger(billedEmployerTotal)) throw new Error('산재보험료 합계를 확인해주세요.');
        source = { type: 'accident', billedEmployerTotal, wageClaimIncluded };
        break;
      }
    }
    return [{ key: row.key, name, source, fragments: row.fragments??[{ page: row.page, top: row.top, bottom: row.bottom }] }];
  });
  return { type: draft.type, month, pages: draft.pages, people, skippedRows,...(draft.healthPairDiagnostics?{healthPairDiagnostics:draft.healthPairDiagnostics}:{}),...(draft.healthLayoutReview?(!draft.healthGeometryVerified||skippedRows?{redactionVerified:false as const}:{}):{evidenceTables:draft.evidenceTables}) };
}
