import type { PDFPageProxy } from "pdfjs-dist";
import type { InsuranceType } from './insurance.ts';
import { createOcrWorker } from './ocr-worker.ts';
import { collectFlexibleInsurance,flexibleHeaderBoxes,needsFlexibleReview,readFlexiblePage,readJoinedHealthDraft,type FlexibleDraft } from './pdf-flexible.ts';
import { detectInsuranceType,insuranceContentPages,isImageInsurancePage,type PdfLayoutPage,type PdfText } from './pdf-layout.ts';
import { rasterTableLines } from './pdf-raster-grid.ts';

export function ocrWordPositions(tsv: string, scale: number, width: number, height: number): PdfText[] {
  return tsv.split(/\r?\n/).flatMap(line => {
    const fields = line.split('\t');
    if (fields[0] !== '5' || fields.length !== 12 || !fields[11].trim()) return [];
    const [x, y, w, h, confidence] = fields.slice(6, 11).map(Number);
    if (![x, y, w, h, confidence].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0
      || x + w > width || y + h > height || confidence < 0 || confidence > 100) return [];
    return [{ text: fields[11], x: x / scale, y: y / scale, width: w / scale, height: h / scale, confidence }];
  });
}

type Pdf = { getPage: (n: number) => Promise<PDFPageProxy> };
type Region = { left: number; right: number; top: number; bottom: number };

async function withRenderedPage<T>(pdf: Pdf, index: number, annotationMode: number, action: (canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, scale: number) => Promise<T>) {
  const page = await pdf.getPage(index + 1), base = page.getViewport({ scale: 1 });
  const scale = Math.min(2.5, Math.sqrt(15_000_000 / (base.width * base.height)));
  if (scale < 1.8) throw new Error('PDF 페이지가 너무 커서 안전하게 읽을 수 없습니다.');
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!context) throw new Error('이 브라우저에서 PDF를 읽을 수 없습니다.');
    await page.render({ canvas, canvasContext: context, viewport, annotationMode, background: '#ffffff' }).promise;
    return await action(canvas, context, scale);
  } finally {
    canvas.width = canvas.height = 0;
    page.cleanup();
  }
}

function preview(canvas: HTMLCanvasElement, scale: number, box: Region) {
  const crop = document.createElement('canvas');
  crop.width = Math.ceil((box.right - box.left) * scale);
  crop.height = Math.ceil((box.bottom - box.top) * scale);
  try {
    crop.getContext('2d')?.drawImage(canvas, box.left * scale, box.top * scale, crop.width, crop.height, 0, 0, crop.width, crop.height);
    return crop.toDataURL('image/png');
  } finally {
    crop.width = crop.height = 0;
  }
}

function hasInk(image: ImageData, scale: number, box: Region) {
  const inset = 1.7;
  const left = Math.max(0, Math.ceil((box.left + inset) * scale));
  const right = Math.min(image.width, Math.floor((box.right - inset) * scale));
  const top = Math.max(0, Math.ceil((box.top + inset) * scale));
  const bottom = Math.min(image.height, Math.floor((box.bottom - inset) * scale));
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    const i = (y * image.width + x) * 4;
    if (image.data[i] * .299 + image.data[i + 1] * .587 + image.data[i + 2] * .114 < 230) return true;
  }
  return false;
}

export async function refineFlexibleHeaders(page: PdfLayoutPage, read: (box: Region) => Promise<{text: string; confidence: number}>) {
  const words = [...page.text];
  for (const box of flexibleHeaderBoxes(page)) {
    const result = await read(box);
    if (!result.text.trim() || result.confidence < 82) continue;
    const inside = (word: PdfText) => word.x + word.width / 2 > box.left && word.x + word.width / 2 < box.right
      && word.y + word.height / 2 > box.top && word.y + word.height / 2 < box.bottom;
    for (let i = words.length - 1; i >= 0; i--) if (inside(words[i])) words.splice(i, 1);
    words.push({
      text: result.text, x: box.left + 2, y: (box.top + box.bottom) / 2 - 4,
      width: box.right - box.left - 4, height: 8, confidence: result.confidence,
    });
  }
  return { ...page, text: words };
}


/** The worker receives pixels in memory. Only the app's pinned OCR assets are fetched. */
export async function readFlexibleImages(pdf: Pdf, pages: PdfLayoutPage[], expected: InsuranceType | 'auto', annotationMode: number, signal?: AbortSignal) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 180_000);
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  let worker: ReturnType<typeof createOcrWorker> | undefined;
  try {
    const results:(ReturnType<typeof readFlexiblePage>|undefined)[] = [],layouts=[...pages];
    let type = expected;
    let joinedHealth=expected==='health';
    if(expected==='auto')try{joinedHealth=detectInsuranceType(pages)==='health';}catch{/* OCR will identify the title. */}
    for (const page of insuranceContentPages(pages)) {
      if (controller.signal.aborted) throw new Error('PDF 읽기를 중단했습니다.');
      const index = pages.indexOf(page);
      let result: ReturnType<typeof readFlexiblePage> | undefined;
      if (!isImageInsurancePage(page)) {
        try { result = readFlexiblePage(page, index, type); }
        catch (failure) { if (!joinedHealth&&!page.hasNonTextPaint) throw failure; }
      }
      if (!result&&(!joinedHealth||isImageInsurancePage(page))) {
        if (!worker) {
          worker = createOcrWorker(location.origin, controller.signal);
          await worker.initialize('kor+eng');
        }
        const activeWorker = worker;
        result = await withRenderedPage(pdf, index, annotationMode, async (canvas, context, scale) => {
          const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
            value => value ? resolve(value) : reject(new Error('PDF 이미지를 읽지 못했습니다.')), 'image/png'));
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const image = context.getImageData(0, 0, canvas.width, canvas.height);
          try {
            const tsv = await activeWorker.readPage(bytes);
            const text = ocrWordPositions(tsv, scale, canvas.width, canvas.height);
            const lines = rasterTableLines(image, scale);
            const layout = await refineFlexibleHeaders({ ...page, text, lines, recognition: 'image' }, box => activeWorker.read(bytes, {
              left: Math.ceil((box.left + 2) * scale), top: Math.ceil((box.top + 2) * scale),
              width: Math.floor((box.right - box.left - 4) * scale), height: Math.floor((box.bottom - box.top - 4) * scale),
            }, 'text'));
            layouts[index]=layout;
            try{return readFlexiblePage(layout, index, type, {
              ink: box => hasInk(image, scale, box), preview: box => preview(canvas, scale, box),
            });}catch(failure){
              // A vertical 건강/요양 form is read after all pages are available.
              if(type!=='auto'&&type!=='health')throw failure;
              return undefined;
            }
          } finally {
            bytes.fill(0);
            image.data.fill(0);
          }
        });
      }
      if(result)type = result.type;
      results.push(result);
    }
    const joined=readJoinedHealthDraft(layouts,type);
    if(joined)return joined;
    if(results.some(result=>!result))throw new Error('건강·요양 표의 이어진 행을 확인하지 못했습니다. 선명한 원본 PDF를 선택해주세요.');
    return collectFlexibleInsurance(pages, results as ReturnType<typeof readFlexiblePage>[]);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
    worker?.close();
  }
}

export async function addFlexiblePreviews(pdf: Pdf, draft: FlexibleDraft, annotationMode: number, signal?: AbortSignal) {
  const rows = draft.rows.filter(row => needsFlexibleReview(row) && !row.preview&&!row.previews?.length);
  const monthTable = draft.month === null ? draft.evidenceTables[0] : undefined;
  const fragments=(row:FlexibleDraft['rows'][number])=>row.fragments??[{page:row.page,top:row.top,bottom:row.bottom}];
  const pages = new Set(rows.flatMap(row=>fragments(row).map(part=>part.page)));
  if (monthTable) pages.add(monthTable.page);
  for (const page of pages) {
    if (signal?.aborted) throw new Error('PDF 읽기를 중단했습니다.');
    await withRenderedPage(pdf, page, annotationMode, async (canvas, _context, scale) => {
      if (monthTable?.page === page && monthTable.headerTop > 0) {
        draft.monthPreview = preview(canvas, scale, { left: 0, right: draft.pages[page].width, top: 0, bottom: monthTable.headerTop });
      }
      for (const row of rows) {
        const parts=fragments(row).filter(part=>part.page===page);if(!parts.length)continue;
        const src=preview(canvas,scale,{left:0,right:draft.pages[page].width,top:Math.min(...parts.map(part=>part.top)),bottom:Math.max(...parts.map(part=>part.bottom))});
        if(new Set(fragments(row).map(part=>part.page)).size>1)(row.previews??=[]).push({page,src});
        else row.preview=src;
      }
    });
  }
}
