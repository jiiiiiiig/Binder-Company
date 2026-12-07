import type { PdfLayoutPage,PdfLine,PdfText } from './pdf-layout.ts';
import { hasOnlyInsurancePrintMarginText,isBlankInsurancePage } from './pdf-layout.ts';
import type { PdfGeometryPage,PdfMarkedContent,PdfOperators,PdfTextItem } from './pdf-port';
type Matrix = number[];
const identity=[1,0,0,1,0,0];
/** Read every page, sequentially to bound memory. A failed page aborts the entire import. */
export async function readAllPdfPages<Page extends PdfGeometryPage>(pdf:{numPages:number;getPage:(n:number)=>Promise<Page>},codes:Record<string,number>,verifyEmptyBody?:(page:Page,layout:PdfLayoutPage)=>Promise<boolean>,verifyEmptyPage?:(page:Page,layout:PdfLayoutPage)=>Promise<boolean>):Promise<PdfLayoutPage[]>{
 if(!Number.isInteger(pdf.numPages)||pdf.numPages<1||pdf.numPages>60)throw new Error('PDF는 1~60페이지까지 처리할 수 있습니다.');
 const pages:PdfLayoutPage[]=[];
 for(let index=1;index<=pdf.numPages;index++){
  const page=await pdf.getPage(index);
  try{const viewport=page.getViewport({scale:1}),[content,ops,annotations]=await Promise.all([page.getTextContent(),page.getOperatorList(),page.getAnnotations?page.getAnnotations({intent:'any'}):Promise.resolve(null)]);
   const layout=geometryFromPdfJs({width:viewport.width,height:viewport.height,transform:viewport.transform,items:content.items,ops,codes});
   layout.pageNumber=index;layout.pageCount=pdf.numPages;
   // A form/annotation-only page is not empty, even when it has no ordinary page operators.
   if(annotations===null||annotations.length)layout.hasNonTextPaint=true;
   // An image or white-painted page can be genuinely empty, whatever its document format.
   if(!layout.text.length&&layout.hasNonTextPaint&&verifyEmptyPage)layout.pageVerifiedEmpty=await verifyEmptyPage(page,layout);
   // Printed Korean headers can be Type3 vector glyphs. Unknown textless painted margins are not assumed harmless.
   const reference=pages.find(previous=>!isBlankInsurancePage(previous,pages[0]))||pages[0];
   if(reference&&!layout.pageVerifiedEmpty&&layout.text.length&&layout.hasNonTextPaint&&verifyEmptyBody&&hasOnlyInsurancePrintMarginText(layout,reference)){
    layout.bodyVerifiedEmpty=await verifyEmptyBody(page,layout);
   }
   pages.push(layout);
  }finally{page.cleanup();}
 }
 return pages;
}
function multiply(a:Matrix,b:Matrix):Matrix{return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];}
function point(m:Matrix,x:number,y:number):[number,number]{return [m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];}

/** PDF.js 6 DrawOPS paths. Coordinates come from the actual PDF, never the browser viewport. */
export function geometryFromPdfJs(input:{width:number;height:number;transform:number[];items:(PdfTextItem|PdfMarkedContent)[];ops:PdfOperators;codes:Record<string,number>}):PdfLayoutPage {
  const {transform,codes}=input,lines:PdfLine[]=[],text:PdfText[]=[];
  let hasNonTextPaint=false;
  const paintCodes=new Set(Object.entries(codes).filter(([name])=>(name.startsWith('paint')&&!['paintFormXObjectBegin','paintFormXObjectEnd'].includes(name))||['shadingFill','rawFillPath','setCharWidth','setCharWidthAndBounds'].includes(name)).map(([,code])=>code));
  const textCodes=new Set(['showText','showSpacedText','nextLineShowText','nextLineSetSpacingShowText'].map(name=>codes[name]).filter(code=>typeof code==='number'));
  const nonPaintPaths=new Set(['clip','eoClip','endPath'].map(name=>codes[name]).filter(code=>typeof code==='number'));
  for(const item of input.items){if(!('str'in item)||!item.str.trim())continue;
    const m=multiply(transform,item.transform),height=Math.hypot(m[2],m[3]);
    text.push({text:item.str,x:m[4],y:m[5]-height,width:item.width,height});
  }
  // A missing ToUnicode map can leave visible ordinary glyphs without extracted text.
  if(!text.length&&input.ops.fnArray.some(fn=>textCodes.has(fn)))hasNonTextPaint=true;
  let matrix:Matrix=[...identity];const stack:Matrix[]=[];
  function line(x1:number,y1:number,x2:number,y2:number){const m=multiply(transform,matrix),a=point(m,x1,y1),b=point(m,x2,y2);
    if(Math.abs(a[0]-b[0])<.7||Math.abs(a[1]-b[1])<.7)lines.push({x1:a[0],y1:a[1],x2:b[0],y2:b[1]});}
  input.ops.fnArray.forEach((fn,index)=>{
    const args=input.ops.argsArray[index];
    if(paintCodes.has(fn))hasNonTextPaint=true;
    // Type3 glyphs can draw arbitrary shapes without corresponding extracted text.
    if(textCodes.has(fn)&&args?.some((glyphs:unknown)=>Array.isArray(glyphs)&&glyphs.some(g=>g&&typeof g==='object'&&g.operatorListId!=null)))hasNonTextPaint=true;
    if(fn===codes.save){stack.push([...matrix]);return;}if(fn===codes.restore){matrix=stack.pop()||[...identity];return;}
    if(fn===codes.transform){matrix=multiply(matrix,args as number[]);return;}
    if(fn!==codes.constructPath)return;
    const [paint,paths]=args as [number,ArrayLike<number>[]];if(paint===codes.clip||paint===codes.eoClip)return;
    if(!nonPaintPaths.has(paint))hasNonTextPaint=true;
    // Preserve legacy endPath edges used by existing row/column geometry; they are not visible paint.
    const path=paths?.[0];if(!path||typeof path.length!=='number')return;
    let x=0,y=0,sx=0,sy=0;
    for(let i=0;i<path.length;){const op=path[i++];
      if(op===0){sx=x=path[i++];sy=y=path[i++];}
      else if(op===1){const nx=path[i++],ny=path[i++];line(x,y,nx,ny);x=nx;y=ny;}
      else if(op===2){i+=4;x=path[i++];y=path[i++];}
      else if(op===3){i+=2;x=path[i++];y=path[i++];}
      else if(op===4){line(x,y,sx,sy);x=sx;y=sy;}
      else throw new Error('지원하지 않는 PDF 도형 형식입니다.');
    }
  });
  return {width:input.width,height:input.height,text,lines,hasNonTextPaint};
}
