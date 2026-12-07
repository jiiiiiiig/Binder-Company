export const PDF_TOOL_UNAVAILABLE='PDF 읽기 도구를 불러오지 못했습니다. 작성 중인 내용을 먼저 저장한 뒤 BINDER를 새로 열고 PDF를 다시 선택해주세요.';
/** No document bytes, filenames or raw import failures are included in the error. */
export async function loadPdfTool<T>(load:()=>Promise<T>):Promise<T>{try{return await load();}catch{throw new Error(PDF_TOOL_UNAVAILABLE);}}
