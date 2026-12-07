import type {PdfLine} from './pdf-layout.ts';

/** Recover axis-aligned printed rules, never rows inferred from names or OCR values. */
export function rasterTableLines(image:{data:Uint8ClampedArray;width:number;height:number},scale:number):PdfLine[]{
 const {data,width,height}=image;
 if(!Number.isFinite(scale)||scale<=0||!Number.isInteger(width)||!Number.isInteger(height)||width<=0||height<=0||width*height>16_000_000||data.length!==width*height*4)throw new Error('이미지 페이지 크기를 확인하지 못했습니다.');
 const dark=new Uint8Array(width*height);
 for(let i=0;i<dark.length;i++){const p=i*4;dark[i]=data[p+3]>128&&data[p]*.299+data[p+1]*.587+data[p+2]*.114<180?1:0;}
 type Rule={fixed:number;start:number;end:number};
 const scan=(horizontal:boolean)=>{
  const outer=horizontal?height:width,inner=horizontal?width:height,minLength=Math.max(20*scale,horizontal?width*.18:height*.025),rules:Rule[]=[];
  for(let fixed=0;fixed<outer;fixed++){
   let start=-1,last=-1,count=0;
   const finish=()=>{if(start>=0&&last-start>=minLength&&count/(last-start+1)>=.9)rules.push({fixed,start,end:last});start=-1;last=-1;count=0;};
   for(let moving=0;moving<inner;moving++){
    if(dark[horizontal?fixed*width+moving:moving*width+fixed]){if(start<0)start=moving;last=moving;count++;}
    else if(start>=0&&moving-last>Math.max(1,Math.floor(scale*.6)))finish();
   }finish();
  }
  const grouped:Rule[]=[];
  for(const rule of rules){const previous=grouped.at(-1);if(previous&&rule.fixed-previous.fixed<=Math.max(2,scale)&&Math.abs(rule.start-previous.start)<3*scale&&Math.abs(rule.end-previous.end)<3*scale){previous.fixed=(previous.fixed+rule.fixed)/2;previous.start=Math.min(previous.start,rule.start);previous.end=Math.max(previous.end,rule.end);}else grouped.push({...rule});}
  return grouped.map(rule=>horizontal?{x1:rule.start/scale,y1:rule.fixed/scale,x2:rule.end/scale,y2:rule.fixed/scale}:{x1:rule.fixed/scale,y1:rule.start/scale,x2:rule.fixed/scale,y2:rule.end/scale});
 };
 try{return [...scan(true),...scan(false)];}finally{dark.fill(0);}
}
