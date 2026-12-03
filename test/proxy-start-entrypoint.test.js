import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import http from 'node:http';

test('npm start rejects invalid proxy receiver configuration instead of starting the default server', async () => {
  const child = spawn('npm', ['start'], {
    cwd: new URL('..', import.meta.url), detached: true,
    env: {...process.env, HOST:'127.0.0.1', PORT:'0', WEFTLINE_REVIEW_PROXY:'1', WEFTLINE_PROXY_SECRET:''},
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', data => output += data);
  child.stderr.on('data', data => output += data);
  const result = await new Promise(resolve => {
    const timer = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} resolve({timeout:true}); }, 2500);
    child.once('exit', code => { clearTimeout(timer); try { process.kill(-child.pid, 'SIGKILL'); } catch {} resolve({code}); });
  });
  assert.equal(result.timeout, undefined, `invalid proxy config started a listener: ${output}`);
  assert.notEqual(result.code, 0);
  assert.match(output, /invalid configuration/i);
});

test('human board opt-in fails closed without proxy, auth, and explicit board scope', () => {
  const base={
    PATH:process.env.PATH,WEFTLINE_REVIEW_ENABLE:'1',WEFTLINE_REVIEW_PROTOCOL:'review-v1',
    WEFTLINE_REVIEW_HUMAN_BOARD:'1',WEFTLINE_PROXY_SECRET:'a'.repeat(64),
    WEFTLINE_PUBLIC_ORIGIN:origin,WEFTLINE_REVIEW_HOST:'127.0.0.1',PORT:'0',
    WEFTLINE_REVIEW_BOARD:'review-board',APPWRITE_ENDPOINT:endpoint,APPWRITE_PROJECT:project,
    WEFTLINE_APPROVED_APPWRITE_ENDPOINT:endpoint,WEFTLINE_APPROVED_APPWRITE_PROJECT:project,
    APPWRITE_DATABASE:'db',APPWRITE_TABLE:'review',APPWRITE_KEY_FILE:'/not-present/must-not-read',
    WEFTLINE_REVIEW_HUMAN_BOARD_ID:'human-board',WEFTLINE_REVIEW_HUMAN_TEAM_ID:'team',
    WEFTLINE_REVIEW_HUMAN_DATABASE_ID:'db',WEFTLINE_REVIEW_HUMAN_TABLE_ID:'human'
  };
  const missingTable={...base,WEFTLINE_REVIEW_PROXY:'1',WEFTLINE_REVIEW_AUTH:'1'};
  delete missingTable.WEFTLINE_REVIEW_HUMAN_TABLE_ID;
  const invalid=[
    {...base,WEFTLINE_REVIEW_AUTH:'1'},
    {...base,WEFTLINE_REVIEW_PROXY:'1'},
    missingTable
  ];
  for(const env of invalid){
    const result=spawnSync(process.execPath,['experimental/review-v1-cli.js'],{env,timeout:3000});
    assert.notEqual(result.status,0);
    assert.match(result.stderr.toString(),/Disabled or invalid configuration/);
  }
});

const endpoint='https://provider.example.test/v1',project='synthetic-project',origin='https://app.example.test';

async function stopChild(child) {
  if(child.exitCode!==null||child.signalCode!==null)return;
  const closed=new Promise(resolve=>child.once('close',resolve));
  try{process.kill(-child.pid,'SIGKILL');}catch{child.kill('SIGKILL');}
  let timer;
  try{await Promise.race([closed,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('proxy listener cleanup timed out')),3000);})]);}
  finally{clearTimeout(timer);}
}

async function startProxy(t,{enabled}) {
  const dir=mkdtempSync(join(process.env.TMPDIR,'weftline-proxy-board-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const secret=randomBytes(32).toString('hex'),api=join(dir,'api'),preload=join(dir,'fixture.mjs'),reads=join(dir,'human-reads');
  writeFileSync(api,`apikey:synthetic\nprojectID:${project}\nendpoint:${endpoint}\n`);
  const fixture=new URL('./fixtures/review-v1-provider.js',import.meta.url).href;
  writeFileSync(preload,`import {appendFileSync} from 'node:fs';await import(${JSON.stringify(fixture)});const base=globalThis.fetch;globalThis.fetch=async(url,options={})=>{const u=new URL(url);if(u.pathname==='/v1/tablesdb/db/tables/human/rows'){if(options.method!=='GET'||options.headers['X-Appwrite-Key']!=='synthetic')throw Error('human-board read must use the server key');if(options.headers.Cookie)throw Error('session cookie must not be used for row read');const queries=u.searchParams.getAll('queries[0]').map(JSON.parse);if(queries[0]?.values?.[0]!=='human-board')throw Error('unexpected board query');appendFileSync(process.env.REVIEW_TEST_HUMAN_READS_FILE,'read\\n');return new Response(JSON.stringify({total:1,rows:[{$id:'task1',boardId:'human-board',title:'Fixture task',status:'ready'}]}));}return base(url,options);};`);
  const env={
    PATH:process.env.PATH,TMPDIR:process.env.TMPDIR,NODE_OPTIONS:`--import ${preload}`,
    WEFTLINE_REVIEW_ENABLE:'1',WEFTLINE_REVIEW_PROTOCOL:'review-v1',WEFTLINE_REVIEW_AUTH:'1',WEFTLINE_REVIEW_PROXY:'1',
    ...(enabled?{WEFTLINE_REVIEW_HUMAN_BOARD:'1'}:{}),
    WEFTLINE_REVIEW_HUMAN_BOARD_ID:'human-board',WEFTLINE_REVIEW_HUMAN_TEAM_ID:'team',
    WEFTLINE_REVIEW_HUMAN_DATABASE_ID:'db',WEFTLINE_REVIEW_HUMAN_TABLE_ID:'human',
    WEFTLINE_PROXY_SECRET:secret,WEFTLINE_PUBLIC_ORIGIN:origin,WEFTLINE_REVIEW_HOST:'127.0.0.1',PORT:'0',
    WEFTLINE_REVIEW_BOARD:'review-board',APPWRITE_ENDPOINT:endpoint,APPWRITE_PROJECT:project,
    WEFTLINE_APPROVED_APPWRITE_ENDPOINT:endpoint,WEFTLINE_APPROVED_APPWRITE_PROJECT:project,
    APPWRITE_DATABASE:'db',APPWRITE_TABLE:'review',APPWRITE_KEY_FILE:api,REVIEW_TEST_HUMAN_READS_FILE:reads
  };
  const child=spawn('npm',['start'],{cwd:new URL('..',import.meta.url),detached:true,env,stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',x=>output+=x);child.stderr.on('data',x=>output+=x);
  t.after(()=>stopChild(child));
  const port=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error(`proxy startup timed out: ${output}`)),5000);
    child.once('exit',()=>{clearTimeout(timer);reject(Error(`proxy exited: ${output}`));});
    child.stdout.on('data',()=>{const match=output.match(/listener .*:(\d+)/);if(match){clearTimeout(timer);resolve(Number(match[1]));}});
  });
  const request=({requestOrigin=origin,cookie='__Host-weftline=alice'}={})=>new Promise((resolve,reject)=>{
    const headers={host:'app.example.test','x-weftline-proxy-secret':secret,'sec-fetch-site':'same-origin','sec-fetch-mode':'navigate','sec-fetch-dest':'document'};
    if(requestOrigin!==null)headers.origin=requestOrigin;
    if(cookie!==null)headers.cookie=cookie;
    const req=http.get({host:'127.0.0.1',port,path:'/board',headers},res=>{let text='';res.on('data',x=>text+=x);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text}));});
    req.on('error',reject);
  });
  return {request,readCount:()=>existsSync(reads)?readFileSync(reads,'utf8').trim().split('\n').filter(Boolean).length:0};
}

test('npm start keeps the human board route unavailable without explicit opt-in', {timeout:15000}, async t=>{
  const proxy=await startProxy(t,{enabled:false});
  assert.equal((await proxy.request()).status,404);
  assert.equal(proxy.readCount(),0);
});

test('npm start proxy serves the opt-in read-only board only after session and Team membership admission', {timeout:20000}, async t=>{
  const proxy=await startProxy(t,{enabled:true});
  assert.equal((await proxy.request({requestOrigin:'https://evil.example'})).status,403);
  assert.equal(proxy.readCount(),0);
  assert.equal((await proxy.request({cookie:null})).status,401);
  assert.equal(proxy.readCount(),0);
  assert.equal((await proxy.request({cookie:'__Host-weftline=alice; __Host-weftline=outsider'})).status,401);
  assert.equal(proxy.readCount(),0);
  assert.equal((await proxy.request({cookie:'__Host-weftline=outsider'})).status,403);
  assert.equal(proxy.readCount(),0);
  const member=await proxy.request({requestOrigin:null});
  assert.equal(member.status,200);
  assert.match(member.text,/Fixture task/);
  assert.match(member.text,/not a snapshot/);
  assert.match(member.text,/Appwrite row permissions do not enforce this team boundary/);
  assert.match(member.text,/read already in flight is not retracted/);
  assert.doesNotMatch(member.text,/synthetic|X-Appwrite-Key|a{64}/);
  assert.equal(member.headers['cache-control'],'no-store');
  assert.equal(proxy.readCount(),1);
});
