import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {unzipSync,strFromU8} from 'fflate';
import {DOMParser,type Node,type Element} from '@xmldom/xmldom';
const parse=(bytes:Uint8Array)=>new DOMParser().parseFromString(strFromU8(bytes),'application/xml');
function geometry(node:Node):unknown{
 if(node.nodeType!==1)return null;const el=node as Element;
 const attributes=Array.from(el.attributes).filter(a=>a.namespaceURI!=='http://www.w3.org/2000/xmlns/'&&!(el.localName==='c'&&a.localName==='t')).map(a=>[`${a.namespaceURI||''}:${a.localName}`,a.value]).sort((a,b)=>a[0].localeCompare(b[0]));
 return [el.localName,attributes,el.localName==='c'?[]:Array.from(el.childNodes).filter(n=>n.nodeType===1).map(geometry)];
}
test('the common blank form retains repository-reference geometry and native style records',()=>{
 const blank=unzipSync(readFileSync('public/templates/researcher-clean.xlsx'));
 const sha=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
 assert.equal(sha(blank['xl/styles.xml']),'3f1b486d35261a19686a2b64c5a6346eb179badb131f07aada0645c5f01bcfa5');assert.equal(sha(blank['xl/theme/theme1.xml']),'5320362b67cfd0fb4460149cbf00e97624944f5f4cb9571d03b0b2769042e537');
 assert.equal(sha(JSON.stringify(geometry(parse(blank['xl/worksheets/sheet1.xml']).documentElement!))),'569e482888213dfc5c68524332cef8e02dad9b1736990ec2d300e6154cb7650f');
 const policy=JSON.parse(readFileSync('config/public-assets.json','utf8'));
 assert.equal(createHash('sha256').update(readFileSync('public/templates/researcher-clean.xlsx')).digest('hex'),policy.reviewedSha256['templates/researcher-clean.xlsx']);
});
test('the shared form contains no original data values, formulas, shared strings, hidden payload or project header',()=>{
 const blank=unzipSync(readFileSync('public/templates/researcher-clean.xlsx')),sheet=parse(blank['xl/worksheets/sheet1.xml']);
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 assert.equal(sheet.getElementsByTagNameNS(ns,'v').length,0);assert.equal(sheet.getElementsByTagNameNS(ns,'f').length,0);
 assert.equal(parse(blank['xl/sharedStrings.xml']).getElementsByTagNameNS(ns,'si').length,0);
 const inputs=new Set(['A4','A9','A17','A25','A33','B9','B17','B25','B33','C12','C14']);
 for(const cell of Array.from(sheet.getElementsByTagNameNS(ns,'c')))if(inputs.has(cell.getAttribute('r')!))assert.equal(cell.textContent,'');
 assert.ok(!Object.keys(blank).some(name=>/media\/|externalLinks|customXml|comments|vbaProject|calcChain|docProps/i.test(name)));
});
