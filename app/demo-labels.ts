/** Presentation only. Never changes stored records, identities, permissions or audit evidence. */
export function visibleDemoLabel(text:string,target:string):string{
 return target==='demo'?text.replace(/합성데이터/g,'예시 자료').replace(/합성/g,'예시').replace(/synthetic/gi,'example'):text;
}
