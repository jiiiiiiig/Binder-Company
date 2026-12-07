import assert from 'node:assert/strict';import test from 'node:test';import {readFileSync} from 'node:fs';
import {parseVersion,nextVersion,assertReleaseCatalog,assertPublishedVersionIdentity} from '../build/version-policy.mjs';
import {APP_VERSION,releases} from '../app/updates/releases.ts';

test('SemVer increments the relevant component and resets lower components',()=>{
 assert.equal(nextVersion('1.1.1','patch'),'1.1.2');assert.equal(nextVersion('1.9.9','minor'),'1.10.0');assert.equal(nextVersion('1.9.9','major'),'2.0.0');assert.equal(nextVersion('0.0.9','patch'),'0.0.10');
 for(const value of ['1','v1.2.3','01.2.3','1.02.3','1.2.-1','1.2.3.4','1.2.3 '])assert.throws(()=>parseVersion(value));
 assert.throws(()=>nextVersion('1.1.1','feature'));
});
test('release catalog cannot drift from package version, change type or historical ordering',()=>{
 const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));assert.doesNotThrow(()=>assertReleaseCatalog(APP_VERSION,pkg.version,releases));
 assert.throws(()=>assertReleaseCatalog('2.0.0',pkg.version,releases));
 assert.throws(()=>assertReleaseCatalog(APP_VERSION,pkg.version,[{...releases[0],changeType:'minor'},...releases.slice(1)]));
 assert.throws(()=>assertReleaseCatalog(APP_VERSION,pkg.version,[...releases,releases[0]]));
});
test('published version is immutable across source content but permits rebuilding the same source',()=>{
 const published=[{version:'1.1.1',sourceTree:'a'.repeat(64)}];assert.doesNotThrow(()=>assertPublishedVersionIdentity('1.1.1','a'.repeat(64),published));
 assert.throws(()=>assertPublishedVersionIdentity('1.1.1','b'.repeat(64),published));assert.doesNotThrow(()=>assertPublishedVersionIdentity('1.1.2','b'.repeat(64),published));
});
