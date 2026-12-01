import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createReviewService} from '../experimental/review-v1-service.js';
import {createReviewDiscovery} from '../experimental/review-v1-discovery.js';
import {createReviewResolution} from '../experimental/review-v1-resolution.js';
import {guardId,taskVersionId} from '../experimental/guarded-transition-receiver.js';

const board='b';
const guard=(user,generation,role)=>({kind:'review-guard-v1',board,user,generation,state:'active',role});
const makeStore=()=>{
 const rows=new Map([
  [guardId(board,'alice',0),guard('alice',0,'worker')],
  [guardId(board,'bob',0),guard('bob',0,'reviewer')]
 ]);
 return {
  rows,
  account:async session=>({$id:session,status:true}),
  get:async id=>rows.get(id)??null,
  listPage:async({limit})=>[...rows].sort(([a],[b])=>a<b?-1:a>b?1:0).slice(0,limit).map(([id,data])=>({id,data})),
  transaction:async entries=>{
   if(entries.some(entry=>rows.has(entry.id)))throw Error('conflict');
   for(const entry of entries)rows.set(entry.id,entry.data);
  }
 };
};

test('reviewer hold prevents claiming until release restores ready state',async()=>{
 const store=makeStore(),service=createReviewService({store,board});
 const genesis={board,expectedActor:'alice',guardGeneration:0,operation:'create',task:'t',taskGeneration:0,action:'genesis',title:'Task'};
 assert.equal((await service('genesis',genesis,'alice')).status,'recorded');
 const hold={board,expectedActor:'bob',guardGeneration:0,operation:'hold1',task:'t',taskGeneration:0,action:'hold'};
 assert.equal((await service('transition',hold,'bob')).status,'recorded');
 assert.deepEqual(store.rows.get(taskVersionId(board,'t',1)),{kind:'review-task-v1',board,task:'t',generation:1,state:'held',claimant:null});
 const claimWhileHeld={board,expectedActor:'alice',guardGeneration:1,operation:'claim-held',task:'t',taskGeneration:1,action:'claim'};
 assert.equal((await service('transition',claimWhileHeld,'alice')).status,'denied');
 assert.equal(store.rows.has(taskVersionId(board,'t',2)),false);
 const release={...hold,guardGeneration:1,operation:'release1',taskGeneration:1,action:'release'};
 assert.equal((await service('transition',release,'bob')).status,'recorded');
 assert.deepEqual(store.rows.get(taskVersionId(board,'t',2)),{kind:'review-task-v1',board,task:'t',generation:2,state:'ready',claimant:null});
 const claim={...claimWhileHeld,guardGeneration:1,operation:'claim-ready',taskGeneration:2};
 assert.equal((await service('transition',claim,'alice')).status,'recorded');
 assert.deepEqual(store.rows.get(taskVersionId(board,'t',3)),{kind:'review-task-v1',board,task:'t',generation:3,state:'claimed',claimant:'alice'});
});

test('only a reviewer can hold or release a ready task',async()=>{
 const store=makeStore(),service=createReviewService({store,board});
 const genesis={board,expectedActor:'alice',guardGeneration:0,operation:'create',task:'t',taskGeneration:0,action:'genesis',title:'Task'};
 assert.equal((await service('genesis',genesis,'alice')).status,'recorded');
 const workerHold={board,expectedActor:'alice',guardGeneration:1,operation:'hold',task:'t',taskGeneration:0,action:'hold'};
 assert.equal((await service('transition',workerHold,'alice')).status,'denied');
 assert.equal(store.rows.has(taskVersionId(board,'t',1)),false);
 const reviewerRelease={...workerHold,expectedActor:'bob',guardGeneration:0,operation:'release',action:'release'};
 assert.equal((await service('transition',reviewerRelease,'bob')).status,'denied');
 assert.equal(store.rows.has(taskVersionId(board,'t',1)),false);
 const hold={...reviewerRelease,operation:'hold-ready',taskGeneration:0,action:'hold'};
 assert.equal((await service('transition',hold,'bob')).status,'recorded');
 const workerRelease={...workerHold,operation:'worker-release',taskGeneration:1,action:'release'};
 assert.equal((await service('transition',workerRelease,'alice')).status,'denied');
 assert.equal(store.rows.has(taskVersionId(board,'t',2)),false);
});

test('discovery and resolution preserve held state as a valid observation',async()=>{
 const store=makeStore(),service=createReviewService({store,board});
 const genesis={board,expectedActor:'alice',guardGeneration:0,operation:'create',task:'t',taskGeneration:0,action:'genesis',title:'Task'};
 assert.equal((await service('genesis',genesis,'alice')).status,'recorded');
 const hold={board,expectedActor:'bob',guardGeneration:0,operation:'hold1',task:'t',taskGeneration:0,action:'hold'};
 assert.equal((await service('transition',hold,'bob')).status,'recorded');
 const discovery=createReviewDiscovery({store,board});
 const found=await discovery({board,expectedActor:'bob',guardGeneration:1},'bob');
 assert.equal(found.status,'partial');
 assert.deepEqual(found.tasks.find(task=>task.task==='t').observed,{state:'held',claimant:null,generation:1});
 const resolution=createReviewResolution({store,board});
 const inspected=await resolution({board,expectedActor:'bob',guardGeneration:1,task:'t'},'bob');
 assert.equal(inspected.status,'partial');
 assert.deepEqual(inspected.observed,{state:'held',claimant:null,generation:1});
});
