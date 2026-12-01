import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createReviewService} from '../experimental/review-v1-service.js';
import {createReviewDiscovery} from '../experimental/review-v1-discovery.js';
import {createReviewResolution} from '../experimental/review-v1-resolution.js';
import {deriveHandoffIds} from '../experimental/agent-mcp/handoff-id.js';
import {guardId,taskVersionId} from '../experimental/guarded-transition-receiver.js';

const board='b',namespace='backend-a';
const guard=(user,generation,role)=>({kind:'review-guard-v1',board,user,generation,state:'active',role});
function makeStore(){
 const rows=new Map([[guardId(board,'alice',0),guard('alice',0,'worker')],[guardId(board,'bob',0),guard('bob',0,'reviewer')]]);
 return {rows,account:async session=>({$id:session,status:true}),get:async id=>rows.get(id)??null,listPage:async({limit})=>[...rows].sort(([a],[b])=>a<b?-1:a>b?1:0).slice(0,limit).map(([id,data])=>({id,data})),transaction:async entries=>{if(entries.some(entry=>rows.has(entry.id)))throw Error('conflict');for(const entry of entries)rows.set(entry.id,entry.data);}};
}

test('task versions persist their instructions and claim-specific deliverable document links',async()=>{
 const store=makeStore(),service=createReviewService({store,board,handoffNamespace:namespace});
 const genesis={board,expectedActor:'alice',guardGeneration:0,operation:'create',task:'t',taskGeneration:0,action:'genesis',title:'Task'};
 assert.equal((await service('genesis',genesis,'alice')).status,'recorded');
 const instructions=deriveHandoffIds(namespace,board,'t',0).instructions;
 assert.equal(store.rows.get(taskVersionId(board,'t',0)).instructionsDocument,instructions);
 assert.equal(store.rows.get(taskVersionId(board,'t',0)).deliverableDocument,null);
 const claim={board,expectedActor:'alice',guardGeneration:1,operation:'claim',task:'t',taskGeneration:0,action:'claim'};
 assert.equal((await service('transition',claim,'alice')).status,'recorded');
 const deliverable=deriveHandoffIds(namespace,board,'t',1).deliverable;
 assert.equal(store.rows.get(taskVersionId(board,'t',1)).deliverableDocument,deliverable);
 const submit={...claim,guardGeneration:2,operation:'submit',taskGeneration:1,action:'submit'};
 assert.equal((await service('transition',submit,'alice')).status,'recorded');
 const expected={instructions:instructions,deliverable:deliverable};
 assert.deepEqual(Object.fromEntries(Object.entries(store.rows.get(taskVersionId(board,'t',2))).filter(([key])=>key.endsWith('Document'))),{instructionsDocument:instructions,deliverableDocument:deliverable});
 const discovery=createReviewDiscovery({store,board});
 const found=await discovery({board,expectedActor:'bob',guardGeneration:0},'bob');
 assert.deepEqual(found.tasks.find(task=>task.task==='t').observed.documents,expected);
 const resolution=createReviewResolution({store,board});
 const inspected=await resolution({board,expectedActor:'bob',guardGeneration:0,task:'t'},'bob');
 assert.deepEqual(inspected.observed.documents,expected);
});

test('mismatched persisted document links invalidate service, discovery and resolution observations',async()=>{
 const store=makeStore(),service=createReviewService({store,board,handoffNamespace:namespace});
 const genesis={board,expectedActor:'alice',guardGeneration:0,operation:'create',task:'t',taskGeneration:0,action:'genesis',title:'Task'};
 await service('genesis',genesis,'alice');
 const claim={board,expectedActor:'alice',guardGeneration:1,operation:'claim',task:'t',taskGeneration:0,action:'claim'};
 await service('transition',claim,'alice');
 const versionId=taskVersionId(board,'t',1),version=store.rows.get(versionId);
 store.rows.set(versionId,{...version,deliverableDocument:'wrong-document-id'});
 const submit={...claim,guardGeneration:2,operation:'submit',taskGeneration:1,action:'submit'};
 assert.equal((await service('transition',submit,'alice')).status,'denied');
 const discovery=createReviewDiscovery({store,board});
 const found=await discovery({board,expectedActor:'bob',guardGeneration:0},'bob');
 assert.equal(found.status,'unknown');
 const resolution=createReviewResolution({store,board});
 assert.equal((await resolution({board,expectedActor:'bob',guardGeneration:0,task:'t'},'bob')).status,'unknown');
});
