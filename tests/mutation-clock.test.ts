import assert from 'node:assert/strict';
import test from 'node:test';
import {createMutationClock} from '../app/mutation-clock.ts';

test('every save/edit/restore invalidation is observable and isolated to its workspace',()=>{
 const clock=createMutationClock(),other=createMutationClock(),seen:number[]=[];
 const unsubscribe=clock.subscribe(()=>seen.push(clock.getSnapshot()));
 clock.current++;clock.increment();const previous=clock.current;clock.current=previous;
 assert.deepEqual(seen,[1,2]);assert.equal(other.current,0);
 unsubscribe();clock.current++;assert.deepEqual(seen,[1,2]);assert.equal(clock.getSnapshot(),3);
});
