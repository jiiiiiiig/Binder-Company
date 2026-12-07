import { buildRedactionPlan, type PdfEmployeeRow, type PdfPage } from './evidence.ts';

type Column = { left: number; right: number; label: string };
export type EvidenceTable = { page: number; headerTop: number; rowEdges: number[]; columns: Column[] };
export type TableEvidencePage = { page: number; table?: EvidenceTable; rows: { top: number; bottom: number }[] };

const invalid = () => new Error('직원 행과 항목의 경계를 확인하지 못해 증빙을 만들 수 없습니다.');
const cellInset = 1.8; // Larger than the PDF grid detector's coordinate tolerance.

/** Only exact staff bands and labeled columns can contribute pixels to a new-format export. */
export function buildTableEvidencePlan(pages: PdfPage[], rows: PdfEmployeeRow[], tables: EvidenceTable[], ids: string[], allowExemptOnly = false): TableEvidencePage[] {
  buildRedactionPlan(pages, rows, ids, allowExemptOnly);
  if (!ids.length && allowExemptOnly) return [{ page: 0, rows: [] }];
  const byPage = new Map<number, EvidenceTable>();
  for (const table of tables) {
    const page = pages[table.page];
    if (!Number.isInteger(table.page) || !page || byPage.has(table.page)
      || !Number.isFinite(table.headerTop) || table.headerTop < 0 || table.rowEdges.length < 1 || !table.columns.length) throw invalid();
    const bands = [table.headerTop, ...table.rowEdges];
    if (bands.some((edge, index) => !Number.isFinite(edge) || edge > page.height
      || index > 0 && edge - bands[index - 1] <= 2 * cellInset)) throw invalid();
    const columns = [...table.columns].sort((a, b) => a.left - b.left);
    if (columns.some((column, index) => ![column.left, column.right].every(Number.isFinite) || column.left < 0
      || column.right > page.width || column.right - column.left <= 2 * cellInset
      || index > 0 && column.left < columns[index - 1].right)) throw invalid();
    byPage.set(table.page, { ...table, columns });
  }
  const participants = new Set(ids);
  const selected = new Map<number, TableEvidencePage>();
  const claimedBands = new Set<string>();
  for (const row of rows) {
    const table = byPage.get(row.page);
    const edgeIndex = table?.rowEdges.indexOf(row.top) ?? -1;
    const key = `${row.page}:${row.top}`;
    if (!table || edgeIndex < 0 || table.rowEdges[edgeIndex + 1] !== row.bottom || claimedBands.has(key)) throw invalid();
    claimedBands.add(key);
    if (!participants.has(row.employeeId)) continue;
    const page = selected.get(row.page) ?? { page: row.page, table, rows: [] };
    page.rows.push({ top: row.top, bottom: row.bottom });
    selected.set(row.page, page);
  }
  return [...selected.values()].sort((a, b) => a.page - b.page);
}

/** Start from a white canvas. Copy selected cell interiors only; headings are generated from app labels. */
export function paintTableEvidence(source: HTMLCanvasElement, target: HTMLCanvasElement, plan: TableEvidencePage, scale: number, caption: string) {
  if (source === target || !Number.isFinite(scale) || scale < 2) throw invalid();
  const captionHeight = Math.ceil(34 * scale);
  target.width = source.width;
  target.height = source.height + captionHeight;
  const context = target.getContext('2d', { alpha: false });
  if (!context) throw invalid();
  context.fillStyle = '#fff';
  context.fillRect(0, 0, target.width, target.height);
  context.fillStyle = '#151515';
  context.font = `bold ${14 * scale}px sans-serif`;
  context.textBaseline = 'middle';
  context.fillText(caption, 14 * scale, captionHeight / 2, target.width - 28 * scale);
  if (!plan.table) return;

  const { columns, headerTop, rowEdges } = plan.table;
  context.font = `${10 * scale}px sans-serif`;
  for (const column of columns) {
    const headingWidth = (column.right - column.left - 2 * cellInset) * scale;
    context.fillText(column.label, (column.left + cellInset) * scale,
      captionHeight + (headerTop + rowEdges[0]) / 2 * scale, headingWidth);
    for (const row of plan.rows) {
      const x = Math.ceil((column.left + cellInset) * scale);
      const y = Math.ceil((row.top + cellInset) * scale);
      const width = Math.floor((column.right - cellInset) * scale) - x;
      const height = Math.floor((row.bottom - cellInset) * scale) - y;
      if (width <= 0 || height <= 0 || x + width > source.width || y + height > source.height) throw invalid();
      context.drawImage(source, x, y, width, height, x, y + captionHeight, width, height);
    }
  }
}
