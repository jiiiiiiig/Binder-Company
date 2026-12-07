import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildTableEvidencePlan, paintTableEvidence, type EvidenceTable } from '../app/hr/pdf-evidence-table.ts';
import { matchSavedOriginal } from '../app/hr/original-match.ts';
import type { LocalOriginal } from '../app/hr/pdf-browser.ts';
import type { InsuranceNotice } from '../app/hr/insurance.ts';

const { createCanvas } = createRequire(import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs'))('@napi-rs/canvas');
const page = { width: 200, height: 180 };
const rows = [{ employeeId: 'participant', page: 1, top: 65, bottom: 90 }, { employeeId: 'other', page: 1, top: 90, bottom: 115 }];
const table: EvidenceTable = {
  page: 1, headerTop: 40, rowEdges: [65, 90, 115, 140],
  columns: [{ left: 25, right: 75, label: 'Name' }, { left: 125, right: 175, label: 'Premium' }],
};

test('exports only confirmed participant cells, dropping empty, excluded and unlabeled source areas', async () => {
  const plan = buildTableEvidencePlan([page, page, page], rows, [table], ['participant']);
  assert.deepEqual(plan.map(item => item.page), [1]);
  const scale = 2, source = createCanvas(page.width * scale, page.height * scale);
  const target = createCanvas(1, 1), input = source.getContext('2d');
  input.fillStyle = '#c01020';
  input.fillRect(0, 0, source.width, source.height);
  // Participant fields alone are green. Private columns and headers, the
  // nonparticipant, and the omitted blank-amount row all remain red in the input.
  input.fillStyle = '#103020';
  for (const column of table.columns) input.fillRect(column.left * scale, 65 * scale, (column.right - column.left) * scale, 25 * scale);
  paintTableEvidence(source, target, plan[0], scale, '2025-02 insurance notice');
  const result = target.getContext('2d');
  const read = (x: number, y: number) => Array.from(result.getImageData(x * scale, (y + 34) * scale, 1, 1).data);
  assert.deepEqual(read(35, 75), [16, 48, 32, 255]);
  assert.deepEqual(read(140, 75), [16, 48, 32, 255]);
  for (const [x, y] of [[15, 75], [100, 75], [35, 95], [140, 125], [30, 20], [180, 145], [35, 90]]) {
    assert.deepEqual(read(x, y), [255, 255, 255, 255]);
  }
  const pixels = result.getImageData(0, 0, target.width, target.height).data;
  for (let i = 0; i < pixels.length; i += 4) assert.notDeepEqual([pixels[i], pixels[i+1], pixels[i+2]], [192, 16, 32]);

  const output = await PDFDocument.create();
  const image = await output.embedPng(target.toBuffer('image/png'));
  output.addPage([page.width, page.height + 34]).drawImage(image, { x: 0, y: 0, width: page.width, height: page.height + 34 });
  const task = getDocument({ data: await output.save() });
  try {
    const doc = await task.promise;
    const exported = await doc.getPage(1);
    assert.equal(doc.numPages, 1);
    assert.equal((await exported.getTextContent()).items.length, 0);
    assert.equal((await exported.getAnnotations()).length, 0);
  } finally { await task.destroy(); }
});

test('exempt-only evidence copies no pixels and refuses disputed or shifted participant bands', () => {
  const exempt = buildTableEvidencePlan([page, page], rows, [table], [], true);
  assert.deepEqual(exempt, [{ page: 0, rows: [] }]);
  assert.throws(() => buildTableEvidencePlan([page, page], [{ ...rows[0], bottom: 91 }], [table], ['participant']));
  assert.throws(() => buildTableEvidencePlan([page, page], [...rows, rows[0]], [table], ['participant']));
  assert.throws(() => buildTableEvidencePlan([page, page], rows, [table], ['missing']));
  assert.throws(() => buildTableEvidencePlan([page, page], rows, [{ ...table, columns: [{ left: 30, right: 210, label: 'Out of bounds' }] }], ['participant']));
});

test('reattaching alternate forms verifies employee identity as well as saved amounts and row number', () => {
  const source = { type: 'pension' as const, employee: 15, employer: 15 };
  const original = {
    hash: 'same-file', bytes: new Uint8Array(), mapping: {},
    parsed: { type: 'pension', month: '2025-02', pages: [], evidenceTables: [table],
      people: [{ key: 'row-1', name: '예시별칭', source, fragments: [] }] },
  } satisfies LocalOriginal;
  const notice = {
    sourceHash: original.hash, id: 'notice', month: '2025-02', type: 'pension', version: 1, uploadedAt: '2025-02-10',
    entries: [{ employeeId: 'participant', employeeName: '예시이름', sourceRow: 'row-1', source }],
  } satisfies InsuranceNotice;
  assert.throws(() => matchSavedOriginal(original, notice), /저장된 직원 연결/);
  const linked = { ...original, mapping: { 'row-1': 'participant' } };
  matchSavedOriginal(linked, notice);
  assert.deepEqual(linked.mapping, { 'row-1': 'participant' });
});
