import assert from 'node:assert/strict';
import test from 'node:test';
import { collectFlexibleInsurance, confirmFlexibleInsurance, needsFlexibleReview, readFlexibleInsurance, readFlexiblePage } from '../app/hr/pdf-flexible.ts';
import { ocrWordPositions } from '../app/hr/pdf-flexible-browser.ts';
import { parseInsuranceLayout, type PdfLayoutPage, type PdfText } from '../app/hr/pdf-layout.ts';
import type { InsuranceType, NoticeAmounts } from '../app/hr/insurance.ts';

const width = 740, height = 840;
const token = (text: string, x: number, y: number, confidence?: number): PdfText => ({
  text, x, y, width: Math.min(125, text.length * 6), height: 10, confidence,
});
const blank: PdfLayoutPage = { width, height, text: [], lines: [], hasNonTextPaint: false };
function table(title: string, headers: string[], rows: string[][], month = '고지 연월 2025년 2월') {
  const xs = Array.from({ length: headers.length + 1 }, (_, i) => 35 + i * 134);
  const ys = Array.from({ length: rows.length + 2 }, (_, i) => 123 + i * 35);
  const text = [token(title, 40, 46), token(month, 40, 82)];
  [headers, ...rows].forEach((row, y) => row.forEach((value, x) => {
    if (value) text.push(token(value, xs[x] + 4, ys[y] + 9));
  }));
  // Independently drawn grid segments share their physical edges.
  const lines = ys.flatMap(y => xs.slice(0, -1).map((x, i) => ({ x1: x, x2: xs[i + 1], y1: y, y2: y })));
  lines.push(...xs.flatMap(x => ys.slice(0, -1).map((y, i) => ({ x1: x, x2: x, y1: y, y2: ys[i + 1] }))));
  return { width, height, text, lines, hasNonTextPaint: true };
}

const forms: [InsuranceType, string, string[], string[], NoticeAmounts][] = [
  ['health', '건강보험 개인별 부과내역', ['장기요양 본인 부담금(원)', '가입자명', '건강보험 개인 부담금'],
    ['0', '예시가', '17,200원'], { type: 'health', healthBilledTotal: 17200, careBilledTotal: 0 }],
  ['pension', '국민연금 개인별 고지서', ['사업주 부담금', '가입자 성명', '보험료 합계', '개인 부담금'],
    ['52,100', '예시가', '103,500', '51,400'], { type: 'pension', employee: 51400, employer: 52100 }],
  ['employment', '고용보험 월별 고지 내역', ['고용보험료 합계', '근로자 실업급여', '고안직능 보험료', '피보험자명', '실업급여 회사 부담금'],
    ['18,000', '6,000', '2,000', '예시가', '10,000'],
    { type: 'employment', employeeUnemployment: 6000, employerUnemployment: 10000, employerSupport: 2000 }],
  ['accident', '산업재해보상보험 월별 고지 내역', ['임금채권보장부담금', '산재보험료', '직원명'],
    ['350', '12,250', '예시가'], { type: 'accident', billedEmployerTotal: 12600, wageClaimIncluded: 350 }],
];

for (const [type, title, headers, values, expected] of forms) {
  test(`reads ${type} by labels with reordered columns, keeps zero, ignores empty rows and blank last page`, () => {
    const page = table(title, headers, [values, [], headers.map(() => '')]);
    const draft = readFlexibleInsurance([blank, page, blank], 'auto');
    assert.equal(draft.type, type);
    assert.equal(draft.month, '2025-02');
    assert.equal(draft.rows.some(needsFlexibleReview), false);
    const parsed = confirmFlexibleInsurance(draft);
    assert.equal(parsed.people.length, 1);
    assert.deepEqual(parsed.people[0].source, expected);
    assert.equal(parsed.people[0].fragments[0].page, 1);
    assert.equal(parsed.evidenceTables?.[0].page, 1);
  });
}

test('empty or dash amounts skip the affected row without turning blanks into zero', () => {
  const [, title, headers, values] = forms[0];
  const page = table(title, headers, [['', '예시나', '21,500'], ['—', '예시다', '20,100'], values]);
  const parsed = confirmFlexibleInsurance(readFlexibleInsurance([page], 'auto'));
  assert.equal(parsed.skippedRows, 2);
  assert.deepEqual(parsed.people.map(row => row.name), ['예시가']);
  assert.equal(confirmFlexibleInsurance(readFlexibleInsurance([table(title, headers, [[]])], 'auto')).people.length, 0);
});

test('a blurred or malformed amount is reviewed independently and can be left blank to skip', () => {
  const [, title, headers, values] = forms[0];
  const page = table(title, headers, [values, ['1,000', '예시나', '12 34']]);
  const draft = readFlexibleInsurance([page], 'auto');
  assert.deepEqual(draft.rows.filter(needsFlexibleReview).map(row => row.key), ['row-2']);
  assert.throws(() => confirmFlexibleInsurance(draft));
  const fixed = confirmFlexibleInsurance(draft, { 'row-2': { healthBilledTotal: '1,234' } });
  assert.deepEqual(fixed.people[1].source, { type: 'health', healthBilledTotal: 1234, careBilledTotal: 1000 });
  const skipped = confirmFlexibleInsurance(draft, { 'row-2': { healthBilledTotal: '' } });
  assert.equal(skipped.skippedRows, 1);
  assert.equal(skipped.people.length, 1);
});

test('a readable but inconsistent total cannot apply until the components and total agree', () => {
  const [, title, headers, values] = forms[1];
  const page = table(title, headers, [[values[0], values[1], '100', values[3]]]);
  const draft = readFlexibleInsurance([page], 'pension');
  assert.deepEqual(Object.entries(draft.rows[0].fields).filter(([, field]) => field.uncertain).map(([key]) => key).sort(), ['employee', 'employer', 'total']);
  assert.throws(() => confirmFlexibleInsurance(draft, { 'row-1': { employee: '51400', employer: '52100', total: '100' } }));
  assert.equal(confirmFlexibleInsurance(draft, { 'row-1': { employee: '51400', employer: '52100', total: '103500' } }).people.length, 1);
});

test('alternate parser rejects missing table, conflicting period and indistinguishable headings', () => {
  const [, title, headers, values] = forms[0];
  const page = table(title, headers, [values]);
  assert.throws(() => readFlexibleInsurance([page], 'pension'));
  assert.throws(() => readFlexibleInsurance([page, { ...page, lines: [] }], 'auto'));
  assert.throws(() => readFlexibleInsurance([page, table(title, headers, [values], '고지 연월 2025년 3월')], 'auto'));
  assert.throws(() => readFlexibleInsurance([table(title, [headers[2], headers[1], headers[2]], [values])], 'auto'));
});

test('a recognized employment scan with an unread month requires an explicit month and keeps its evidence coordinates', () => {
  const [, title, headers, values, source] = forms[2];
  const page = table(title, headers, [values], '고지 연월');
  const scan = { ink: () => false };
  const result = readFlexiblePage(page, 0, 'auto', scan);
  const draft = collectFlexibleInsurance([page, blank], [result]);
  assert.equal(draft.month, null);
  assert.throws(() => confirmFlexibleInsurance(draft), /고지 월/);
  assert.throws(() => confirmFlexibleInsurance(draft, {}, '2025-13'), /고지 월/);
  const parsed = confirmFlexibleInsurance(draft, {}, '2025-02');
  assert.equal(parsed.month, '2025-02');
  assert.deepEqual(parsed.people[0].source, source);
  assert.equal(parsed.people[0].fragments[0].page, 0);
  assert.equal(parsed.evidenceTables?.length, 1);
  assert.throws(() => readFlexibleInsurance([page], 'auto'));
  assert.throws(() => collectFlexibleInsurance([page], [readFlexiblePage(page, 0, 'auto')]));
  const known = readFlexiblePage(table(title, headers, [values]), 0, 'auto', scan);
  const knownDraft = collectFlexibleInsurance([page], [known]);
  assert.throws(() => confirmFlexibleInsurance(knownDraft, {}, '2025-03'), /고지 월/);
  assert.throws(() => collectFlexibleInsurance([page, page], [known, { ...result, months: ['2025-03'] }]));
  const [, accidentTitle, accidentHeaders, accidentValues] = forms[3];
  const accident = table(accidentTitle, accidentHeaders, [accidentValues], '고지 연월');
  assert.throws(() => collectFlexibleInsurance([accident], [readFlexiblePage(accident, 0, 'auto', scan)]));
});

test('scan confidence preserves uncertain characters and separates missing ink from a real blank', () => {
  const [, title, headers, values] = forms[0];
  const page = table(title, headers, [values, ['1,000', '예시나', '']]);
  page.text = page.text.map(item => item.text === '예시가' ? { ...item, confidence: 70 } : item);
  const read = readFlexiblePage(page, 1, 'health', { ink: box => box.left > 250 && box.top > 180 });
  const draft = collectFlexibleInsurance([blank, page], [read]);
  assert.deepEqual(draft.rows.filter(needsFlexibleReview).map(row => row.key), ['row-1', 'row-2']);
  assert.equal(draft.rows[1].fields.healthBilledTotal?.value, '');
  assert.equal(draft.skippedRows, 0);
  const row = '5\t1\t1\t1\t1\t1\t20\t40\t60\t20\t91.5\t예시';
  assert.deepEqual(ocrWordPositions(row + '\n' + row.replace('\t20\t40', '\t-20\t40'), 2, 200, 200),
    [{ text: '예시', x: 10, y: 20, width: 30, height: 10, confidence: 91.5 }]);
});

test('recognized older pension table skips an absent required amount and preserves literal zero', () => {
  const page = table('2025년 2월 국민연금보험료결정내역서', ['성명', '본인기여금', '사용자부담금', '연금보험료'],
    [['예시가', '0', '8,000', '8,000'], ['예시나', '', '10,000', '10,000']]);
  const parsed = parseInsuranceLayout([page], 'pension', true);
  assert.deepEqual(parsed.people.map(person => person.source), [{ type: 'pension', employee: 0, employer: 8000 }]);
  assert.equal(parsed.skippedRows, 1);
});
