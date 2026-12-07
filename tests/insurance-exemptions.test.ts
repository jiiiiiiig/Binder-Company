import test from 'node:test';
import assert from 'node:assert/strict';
import {isInsuranceExempt} from '../app/hr/insurance.ts';
test('insurance exemptions follow explicit employee data independently of identity labels',()=>{
 const employee={id:'SYNTHETIC_ARBITRARY',name:'SYNTHETIC_OTHER',insuranceExemptions:['employment']};
 assert.equal(isInsuranceExempt(employee,'employment'),true);
 assert.equal(isInsuranceExempt(employee,'accident'),false);
 assert.equal(isInsuranceExempt({...employee,name:'SYNTHETIC_RENAMED'},'employment'),true);
 assert.equal(isInsuranceExempt({...employee,insuranceExemptions:[]},'employment'),false);
 assert.equal(isInsuranceExempt({id:'SYNTHETIC_ARBITRARY',name:'SYNTHETIC_OTHER'},'employment'),false);
});
