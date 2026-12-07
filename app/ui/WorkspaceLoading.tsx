/** Visual loading state only; the caller owns data readiness and error handling. */
export default function WorkspaceLoading({busy}:{busy:boolean}){
 return busy?<div className="workspace-loading" role="status"><span aria-hidden="true"/>자료를 안전하게 불러오고 있습니다.</div>:null;
}
