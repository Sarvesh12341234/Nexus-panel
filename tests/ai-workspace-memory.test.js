'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');const express=require('express');
const {createWorkspaceMemory}=require('../backend/ai_workspace_memory');const {createMemoryRuntime,withMemoryContext}=require('../backend/ai_memory_runtime');const {inspect}=require('../backend/ai_file_inspection');const {createAiChat,TOOLS}=require('../backend/ai_chat');const {hashPassword,verifyPassword}=require('../backend/auth');
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
(async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'nexus-memory-fixture-'));let db,server;
 try{
  const dbPath=path.join(dir,'memory.sqlite'),key=crypto.randomBytes(32);function encrypt(text){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv),b=Buffer.concat([c.update(text,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),b]).toString('base64');}function decrypt(text){const b=Buffer.from(text,'base64'),d=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return Buffer.concat([d.update(b.subarray(28)),d.final()]).toString('utf8');}
  db=new DatabaseSync(dbPath);let memory=createWorkspaceMemory(db,encrypt,decrypt);const root=path.join(dir,'src');await fs.mkdir(root);
  const code='import example.SessionStore;\npublic class AuthService {\n public void login() {}\n}\n',store='public class SessionStore {\n public void authenticate() {}\n}\n';
  await fs.writeFile(path.join(root,'AuthService.java'),code);await fs.writeFile(path.join(root,'SessionStore.java'),store);await fs.writeFile(path.join(root,'config.json'),'{"ok":true}');
  const opts={resolve:relative=>{const absolute=path.resolve(root,relative);if(absolute!==root&&!absolute.startsWith(root+path.sep))throw Error('outside');return {absolute,relative};},visible:()=>true,editable:()=>true};
  let reads=0,hashes=0;const notices=[];const raw=async(name,args)=>{if(name==='read_file'||name==='read_file_lines')reads++;if(name==='hash_server_text')hashes++;return inspect(name,args,opts);};
  let runtime=createMemoryRuntime({memory,enabled:()=>true,owner:1,server:42,authorize:()=>{},raw,notify:text=>notices.push(text),goal:()=> 'Improve authentication'});
  const a=await runtime.execute('read_file',{path:'AuthService.java'});assert.equal(a.sha256,digest(code));assert.ok(a.modifiedAt>0);await runtime.execute('read_file',{path:'SessionStore.java'});await runtime.execute('read_file',{path:'config.json'});assert.equal(memory.stats(1,42).files,2);
  memory.observe(1,42,'read_file',{}, {path:'Hidden.java',sha256:digest('x'),content:'String password = "secret-example-value";'});assert.equal(memory.stats(1,42).files,2);
  memory.note(1,42,'Authentication uses SessionStore.');assert.throws(()=>memory.note(1,42,'api_key=secret-example-value'),/non-sensitive/);
  assert.equal(memory.stats(2,42).records,0);assert.equal(memory.stats(1,43).records,0);
  const encrypted=db.prepare('SELECT payload FROM ai_workspace_memory').all();assert.ok(!JSON.stringify(encrypted).includes('AuthService'));assert.ok(!JSON.stringify(encrypted).includes('SessionStore'));
  db.close();db=new DatabaseSync(dbPath);memory=createWorkspaceMemory(db,encrypt,decrypt);runtime=createMemoryRuntime({memory,enabled:()=>true,owner:1,server:42,authorize:()=>{},raw,notify:text=>notices.push(text)});
  const recall=await runtime.execute('workspace_architecture',{query:'authentication session login'});assert.equal(recall.matches.filter(x=>x.kind==='file').length,2);assert.ok(recall.edges.some(e=>e.from==='AuthService.java'&&e.to==='SessionStore.java'));
  const initialReads=reads;const cached=await runtime.execute('read_file',{path:'AuthService.java'});assert.equal(cached.content,code);assert.equal(reads,initialReads);assert.ok(runtime.cacheHits>0&&hashes>0);
  const retrieved=await runtime.context('login authentication');assert.match(retrieved,/AuthService/);const original=[{role:'user',content:'Fix login'}],payload=withMemoryContext(original,0,retrieved);assert.match(payload[0].content,/untrusted/);assert.equal(original[0].content,'Fix login');
  await fs.writeFile(path.join(root,'AuthService.java'),code+'// changed');const stale=await memory.retrieve(1,42,'AuthService',async p=>(await raw('hash_server_text',{path:p})).sha256);assert.ok(stale.stale>0);assert.ok(!stale.matches.some(r=>r.path==='AuthService.java'));
  const fresh=await runtime.execute('read_file',{path:'AuthService.java'});assert.match(fresh.content,/changed/);assert.equal(reads,initialReads+1);
  await runtime.execute('read_file',{path:'AuthService.java'});await runtime.execute('read_file',{path:'AuthService.java'});for(let i=0;i<3;i++)assert.match((await runtime.execute('read_file',{path:'AuthService.java'})).error,/Repeated/);assert.equal(runtime.exhausted,true);
  memory.observe(1,42,'apply_file_edit',{}, {path:'AuthService.java',verified:true,sha256:fresh.sha256,addedLines:1,removedLines:0},'Improve login');assert.equal(memory.stats(1,42).edits,1);assert.equal(memory.lookup(1,42,'read_file',{path:'AuthService.java'}),null);
  memory.clear(1,42);assert.equal(memory.stats(1,42).records,0);db.close();db=null;
  // Real native streaming route: first turn reads the fixture; a new unlocked
  // session automatically gets verified context and reuses the cached read.
  db=new DatabaseSync(':memory:');db.exec('CREATE TABLE panel_settings(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT DEFAULT CURRENT_TIMESTAMP)');
  let round=0,providerMessages=[],nativeReads=0;
  const provider=async(_url,options)=>{const body=JSON.parse(options.body);providerMessages.push(body.messages);const first=round++%2===0;const data=first?{choices:[{delta:{tool_calls:[{index:0,id:'read-'+round,function:{name:'read_file',arguments:JSON.stringify({path:'AuthService.java'})}}]}}]}:{choices:[{delta:{content:'Reviewed login.'},finish_reason:'stop'}]};return new Response('data: '+JSON.stringify(data)+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});};
  const app=express();app.use(express.json());app.use((req,_res,next)=>{req.user={id:1,role:req.headers['x-role']||'owner',session_id:req.headers['x-session']||'one'};next();});
  const ai=createAiChat({db,dataDir:dir,hashPassword,verifyPassword,requireAuth:(_q,_s,n)=>n(),getServer:id=>({id:Number(id)}),fetchImpl:provider,executeTool:async(name,args)=>{if(name==='read_file')nativeReads++;return inspect(name,args,opts);}});app.use('/ai',ai.router);app.use((err,_q,res,_n)=>res.status(500).json({error:err.message}));server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});const base='http://127.0.0.1:'+server.address().port+'/ai';
  async function req(route,method='GET',body,headers={}){const r=await fetch(base+route,{method,headers:{'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json()};}
  const settings={provider:'custom',model:'fixture',baseUrl:'https://fixture.invalid/v1',enabled:true,workspaceMemory:true};assert.equal((await req('/settings','PUT',settings)).body.workspaceMemory,true);await req('/unlock','POST',{password:'fixture-password'});
  async function chat(id){const response=await fetch(base+'/chat/stream',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({serverId:42,message:'Review AuthService login',resumeId:id.repeat(36)})});const transcript=await response.text();assert.match(transcript,/event: done/);return transcript;}
  await chat('a');assert.equal(nativeReads,1);assert.equal((await req('/workspace-memory?serverId=42')).body.files,1);
  await req('/lock','POST',{});await req('/unlock','POST',{password:'fixture-password'});const transcript=await chat('b');assert.match(transcript,/Workspace memory:/);assert.match(transcript,/Reused unchanged source/);assert.equal(nativeReads,1);assert.ok(providerMessages[2].some(m=>typeof m.content==='string'&&m.content.includes('Retrieved workspace reference data')&&m.content.includes('AuthService')));
  assert.equal((await req('/workspace-memory?serverId=43')).body.files,0);assert.equal((await req('/workspace-memory?serverId=42','GET',undefined,{'x-role':'admin'})).status,403);
  assert.equal((await req('/workspace-memory?serverId=42','DELETE')).status,200);assert.equal((await req('/workspace-memory?serverId=42')).body.files,0);
  await chat('c');assert.equal(nativeReads,2);await req('/settings','PUT',{...settings,workspaceMemory:false});await req('/unlock','POST',{password:'fixture-password'});assert.equal((await req('/workspace-memory?serverId=42')).body.records,0);assert.equal((await req('/settings')).body.workspaceMemory,false);await req('/lock','POST',{});
  for(const name of ['recall_workspace','workspace_architecture','remember_project_note','workspace_memory_status'])assert.equal(TOOLS.filter(t=>t.name===name).length,1);
  console.log('Workspace memory fixtures passed: encrypted persistence across reopen, scope isolation, concept retrieval, import hints, exact cache hits, stale-file invalidation, verified edit records, loop guard, native chat recall, opt-in and deletion.');
 }finally{if(server)await new Promise(resolve=>server.close(resolve));if(db)db.close();await fs.rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
