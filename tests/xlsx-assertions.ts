import assert from 'node:assert/strict';
import {DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {unzipSync,strFromU8} from 'fflate';
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
/** Status fills may append styles, but the supplied native style records stay intact. */
export function assertTemplateStylesPreserved(template:Uint8Array,output:Uint8Array){
 const parse=(bytes:Uint8Array)=>new DOMParser().parseFromString(strFromU8(unzipSync(bytes)['xl/styles.xml']),'application/xml');
 const original=parse(template),actual=parse(output),serializer=new XMLSerializer();
 for(const section of ['numFmts','fonts','fills','borders','cellStyleXfs','cellXfs','cellStyles']){
  const before=original.getElementsByTagNameNS(ns,section)[0],after=actual.getElementsByTagNameNS(ns,section)[0];
  if(!before){assert.equal(after,undefined);continue;}
  assert.ok(after,section);
  const records=Array.from(before.childNodes).filter(node=>node.nodeType===1),got=Array.from(after.childNodes).filter(node=>node.nodeType===1);
  assert.ok(got.length>=records.length,section);
  records.forEach((node,index)=>assert.equal(serializer.serializeToString(got[index]),serializer.serializeToString(node),`${section} base ${index}`));
  if(!['fills','cellXfs'].includes(section))assert.equal(got.length,records.length,section);
 }
}
