export type UploadOutcome='saved'|'linked'|'kept'|'stopped'|'skipped';
export type UploadResult={name:string;outcome:UploadOutcome|'failed';error?:string};
/** One file at a time. Awaiting a review must pause the queue; failures never erase other files. */
export async function runUploadQueue<T extends {name:string}>(files:readonly T[],process:(file:T,index:number)=>Promise<UploadOutcome>,stopped:()=>boolean,onProgress:(index:number)=>void){
 const results:UploadResult[]=[];
 for(let index=0;index<files.length;index++){
  if(stopped())break;
  onProgress(index);
  try{const outcome=await process(files[index],index);results.push({name:files[index].name,outcome});if(outcome==='stopped')break;}
  catch(error){results.push({name:files[index].name,outcome:'failed',error:error instanceof Error?error.message:'파일 처리 실패'});}
 }
 return results;
}
