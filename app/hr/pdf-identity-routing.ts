import {isBlankInsurancePage,isImageInsurancePage,type PdfLayoutPage} from './pdf-layout.ts';
import {findIdentityTable,parseIdentityLayout} from './pdf-identity-layout.ts';

/** A native print postamble is not a scan because its text happens to be near
 * the page edge. Only genuinely image-only body pages reach name-column OCR.
 * Preserve page indexes so split rows and blank-page interruptions stay exact.
 */
export async function prepareIdentityLayout(pages:PdfLayoutPage[],scan:(index:number,page:PdfLayoutPage)=>Promise<PdfLayoutPage>,signal?:AbortSignal){
 const reference=pages.find(page=>!isBlankInsurancePage(page,pages[0]))||pages[0];
 for(let index=0;index<pages.length;index++){
  if(signal?.aborted)throw new Error('PDF 마스킹 준비를 중단했습니다.');
  const page=pages[index];
  if(!findIdentityTable(page)&&!isBlankInsurancePage(page,reference)&&isImageInsurancePage(page))pages[index]=await scan(index,page);
 }
 if(signal?.aborted)throw new Error('PDF 마스킹 준비를 중단했습니다.');
 return parseIdentityLayout(pages);
}
