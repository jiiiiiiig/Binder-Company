export function downloadBytes(bytes:Uint8Array,name:string,mime:string){
 const url=URL.createObjectURL(new Blob([bytes.slice().buffer],{type:mime})),a=document.createElement('a');
 a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
