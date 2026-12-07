/** Public code metadata only. Never send an auth token, PDF name, hash or contents. */
export async function requireCurrentInsuranceReader(config:{target:string;origin:string;sourceCommit:string;sourceTree:string},transport:typeof fetch=globalThis.fetch,signal?:AbortSignal){
 if(config.target!=='demo'&&config.target!=='production')return;
 const url=new URL('/__binder/release',config.origin);url.searchParams.set('reader-version',String(Date.now()));
 let live:{environment?:string;sourceCommit?:string;sourceTree?:string};
 try{const response=await transport(url,{redirect:'error',cache:'no-store',credentials:'omit',signal:signal??AbortSignal.timeout(10000)});if(!response.ok)throw Error();live=await response.json();}
 catch{throw new Error('최신 보험 읽기 기능을 확인하지 못했습니다. 연결을 확인한 뒤 다시 선택해주세요. 선택한 PDF는 전송하지 않았습니다.');}
 if(live.environment!==config.target||live.sourceCommit!==config.sourceCommit||live.sourceTree!==config.sourceTree)
  throw new Error('이 창은 이전 보험 읽기 기능을 사용 중입니다. 저장하지 않은 내용은 유지한 채 ‘최신 화면 새 탭 열기’로 새 화면을 열어 PDF를 선택해주세요.');
}
