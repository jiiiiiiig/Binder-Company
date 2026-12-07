/** Minimal PDF.js surfaces used by geometry, blank-page checks and local scans. */
export type PdfViewport={width:number;height:number;transform?:number[]};
export type PdfTextItem={str:string;transform:number[];width:number};
export type PdfMarkedContent={type:string;id?:string};
export type PdfOperators={fnArray:number[];argsArray:unknown[][]};
export interface PdfGeometryPage {
 getViewport(options:{scale:number}):PdfViewport&{transform:number[]};
 getTextContent():Promise<{items:(PdfTextItem|PdfMarkedContent)[]}>;
 getOperatorList():Promise<PdfOperators>;
 getAnnotations?(options:{intent:string}):Promise<unknown[]>;
 cleanup():unknown;
}
export interface PdfRenderPage<Viewport extends PdfViewport=PdfViewport> {
 getViewport(options:{scale:number} ):Viewport;
 getAnnotations?(options:{intent:string}):Promise<unknown[]>;
 render(options:{canvas:HTMLCanvasElement;canvasContext:CanvasRenderingContext2D;viewport:Viewport;annotationMode?:number;background?:string}):{promise:Promise<unknown>};
}
