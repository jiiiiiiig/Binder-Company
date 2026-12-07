import type { PdfLayoutPage } from './pdf-layout.ts';
import type { PdfRenderPage,PdfViewport } from './pdf-port';

/** Used only for a possible print-margin-only page. White means strictly RGB 255, not a faint scan. */
async function verifyEmptyRegion<Viewport extends PdfViewport>(page:PdfRenderPage<Viewport>,layout:PdfLayoutPage,createCanvas:()=>HTMLCanvasElement,annotationMode:number,wholePage:boolean):Promise<boolean>{
 if(!page.getAnnotations)return false;
 const annotations=await page.getAnnotations({intent:'any'});
 if(!Array.isArray(annotations))return false;
 if(annotations.length){
  const base=page.getViewport({scale:1}),band=Math.min(36,layout.height*.05);
  // A pure browser-header/footer hyperlink is only a hit box. Widgets, visible appearances,
  // unknown annotations and anything crossing the page body must remain reviewable content.
  for(const item of annotations){
   const annotation=item as {subtype?:unknown;hasAppearance?:unknown;rect?:unknown}|null|undefined;
   const matrix=base.transform;
   if(annotation?.subtype!=='Link'||annotation.hasAppearance!==false||!Array.isArray(annotation.rect)||annotation.rect.length!==4||!annotation.rect.every(Number.isFinite)||!Array.isArray(matrix)||matrix.length!==6||!matrix.every(Number.isFinite))return false;
   const [x1,y1,x2,y2]=annotation.rect,corners=[[x1,y1],[x1,y2],[x2,y1],[x2,y2]].map(([x,y])=>[matrix[0]*x+matrix[2]*y+matrix[4],matrix[1]*x+matrix[3]*y+matrix[5]]);
   const left=Math.min(...corners.map(p=>p[0])),right=Math.max(...corners.map(p=>p[0])),top=Math.min(...corners.map(p=>p[1])),bottom=Math.max(...corners.map(p=>p[1]));
   if(![left,right,top,bottom].every(Number.isFinite)||left<0||right>layout.width||top<0||bottom>layout.height||!(bottom<=band||top>=layout.height-band))return false;
  }
 }
 const scale=2,viewport=page.getViewport({scale});
 const width=Math.ceil(viewport.width),height=Math.ceil(viewport.height);
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0||width*height>4_000_000)return false;
 const canvas=createCanvas();canvas.width=width;canvas.height=height;
 try{
  const context=canvas.getContext('2d',{alpha:false,willReadFrequently:true});if(!context)return false;
  await page.render({canvas,canvasContext:context,viewport,annotationMode,background:'#ffffff'}).promise;
  const band=wholePage?0:Math.min(36,layout.height*.05)*scale;
  const top=Math.floor(band),bottom=Math.min(height,Math.ceil(viewport.height-band));
  if(bottom<=top)return false;
  const pixels=context.getImageData(0,top,width,bottom-top).data;
  if(pixels.length!==width*(bottom-top)*4)return false;
  for(let i=0;i<pixels.length;i+=4)if(pixels[i]!==255||pixels[i+1]!==255||pixels[i+2]!==255||pixels[i+3]!==255)return false;
  return true;
 }finally{canvas.width=canvas.height=0;}
}
export const verifyEmptyPdfBody=<Viewport extends PdfViewport>(page:PdfRenderPage<Viewport>,layout:PdfLayoutPage,createCanvas:()=>HTMLCanvasElement,annotationMode:number)=>verifyEmptyRegion(page,layout,createCanvas,annotationMode,false);
/** Scan the complete page, including margins. Unmapped glyphs and faint ink must not disappear. */
export const verifyEmptyPdfPage=<Viewport extends PdfViewport>(page:PdfRenderPage<Viewport>,layout:PdfLayoutPage,createCanvas:()=>HTMLCanvasElement,annotationMode:number)=>verifyEmptyRegion(page,layout,createCanvas,annotationMode,true);
