'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');const express=require('express');
const {createAiChat}=require('../backend/ai_chat');const {hashPassword,verifyPassword}=require('../backend/auth');
const {requestWithRetry}=require('../backend/ai_provider_retry');const {compactContext,compactToolResults}=require('../backend/ai_context_budget');const {inspect}=require('../backend/ai_file_inspection');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function sse(events,terminal=true){return new Response(events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join('')+(terminal?'data: [DONE]\n\n':''),{headers:{'Content-Type':'text/event-stream'}});}
const textResponse=content=>sse([{choices:[{delta:{content},finish_reason:'stop'}]}]);
const toolResponse=(id,terminal=true)=>sse([{choices:[{delta:{tool_calls:[{index:0,id,function:{name:'server_info',arguments:'{}'}}]}}]}],terminal);
(async()=>{
  let requests=0,notices=0;const retried=await requestWithRetry(async()=>new Response('',{status:++requests<3?503:200}),{sleep:async()=>{},onRetry:()=>notices++});assert.equal(retried.status,200);assert.equal(requests,3);assert.equal(notices,2);
  requests=0;await requestWithRetry(async()=>{requests++;return new Response('',{status:401});},{sleep:async()=>{}});assert.equal(requests,1);
  const context=[{role:'user',content:'old'},{role:'assistant',content:'previous answer'},{role:'user',content:'current'},{role:'assistant',content:null,tool_calls:[{id:'c'}]},{role:'tool',tool_call_id:'c',content:'x'.repeat(2000)}];assert.ok(compactContext(context,{maxMessages:3}));assert.equal(context.at(-1).tool_call_id,'c');assert.equal(compactToolResults(context,{keep:0}),1);assert.match(context.at(-1).content,/excerpt/);
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'nexus-runtime-test-'));let server,db;
  try{
    const root=path.join(dir,'files');await fs.mkdir(root);await fs.writeFile(path.join(root,'a.txt'),'alpha\nbeta\n');await fs.writeFile(path.join(root,'b.txt'),'beta');await fs.symlink(path.join(root,'a.txt'),path.join(root,'link.txt'));
    const opts={resolve:relative=>{const absolute=path.resolve(root,relative);if(absolute!==root&&!absolute.startsWith(root+path.sep))throw Error('outside');return {absolute,relative};},visible:()=>true,editable:relative=>relative.endsWith('.txt')};
    assert.deepEqual((await inspect('list_files_page',{path:'',offset:0,limit:1},opts)).entries,[{name:'a.txt',type:'file'}]);
    assert.equal((await inspect('read_file_lines',{path:'a.txt',start:2,end:2},opts)).lines[0].text,'beta');
    assert.equal((await inspect('search_server_text',{path:'',query:'beta'},opts)).matches.length,2);
    assert.equal((await inspect('hash_server_text',{path:'b.txt'},opts)).sha256,require('node:crypto').createHash('sha256').update('beta').digest('hex'));
    await assert.rejects(inspect('read_file_lines',{path:'../outside.txt',start:1,end:1},opts),/outside/);
    db=new DatabaseSync(':memory:');db.exec('CREATE TABLE panel_settings(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT DEFAULT CURRENT_TIMESTAMP)');
    let gateRelease,round=0,executed=0,mode='steer';const gate=new Promise(resolve=>gateRelease=resolve);const deadline=Date.now()+3600000;
    const fetchImpl=async(_url,options)=>{
      const body=JSON.parse(options.body);if(mode==='truncated')return toolResponse('partial',false);
      if(mode==='cancel'){await new Promise((resolve,reject)=>{if(options.signal.aborted)return reject(options.signal.reason);options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true});});}
      round++;
      if(round===1){await gate;return toolResponse('obsolete');}
      if(round===2){assert.ok(body.messages.some(m=>typeof m.content==='string'&&m.content.includes('correction fixture')));return toolResponse('valid');}
      return textResponse('Verified final answer.');
    };
    const app=express();app.use(express.json());app.use((req,_res,next)=>{req.user={id:1,role:req.headers['x-role']||'owner',session_id:req.headers['x-session']||'one'};next();});
    const ai=createAiChat({db,dataDir:dir,hashPassword,verifyPassword,requireAuth:(_q,_s,n)=>n(),getServer:id=>({id:Number(id)}),getServerDirectory:()=>root,getPanelSessionDeadline:()=>deadline,fetchImpl,executeTool:async()=>{executed++;return {status:'online'};}});
    app.use('/ai',ai.router);app.use((err,_req,res,_next)=>res.status(500).json({error:err.message}));server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
    const base='http://127.0.0.1:'+server.address().port+'/ai';
    async function req(route,method='GET',body,headers={}){const r=await fetch(base+route,{method,headers:{'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json()};}
    assert.equal((await req('/settings','PUT',{provider:'custom',model:'fixture',baseUrl:'https://fixture.invalid/v1',enabled:true,saveHistory:true})).status,200);
    assert.equal((await req('/unlock','POST',{password:'fixture-password'})).status,200);
    assert.equal((await req('/full-access','PUT',{enabled:true,password:'fixture-password'})).status,200);
    assert.ok((await req('/unlock','POST',{password:'fixture-password'})).body.expiresAt-Date.now()>600000);
    const realNow=Date.now;try{const now=realNow();Date.now=()=>now+660000;assert.equal((await req('/settings')).body.expiresAt,deadline);}finally{Date.now=realNow;}
    assert.equal((await req('/opencode/install','POST',{confirm:false})).status,400);
    const id='a'.repeat(36);const initial=await fetch(base+'/chat/stream',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({serverId:42,message:'Original fixture',resumeId:id,background:true})});
    assert.equal(initial.status,200);const reader=initial.body.getReader();const first=Buffer.from((await reader.read()).value).toString();const cursor=Number([...first.matchAll(/^id: (\d+)$/gm)].at(-1)?.[1]);assert.ok(cursor>0);await reader.cancel();
    if(process.env.NEXUS_RUNTIME_LONG_RECONNECT==='1'){await wait(65000);console.log('Verified background reconnect after 65 seconds without a browser.');}
    const active=await req('/chat/active?serverId=42');assert.equal(active.body.active,true);assert.equal(active.body.background,true);assert.equal((await req('/chat/active?serverId=43')).body.active,false);
    assert.equal((await req('/chat/stream/'+id+'/steer','POST',{message:'correction fixture'},{'x-session':'another'})).status,401);
    assert.equal((await req('/chat/stream/'+id+'/steer','POST',{message:'correction fixture'})).status,200);
    gateRelease();const replay=await fetch(base+'/chat/stream/'+id+'?after='+cursor);assert.equal(replay.status,200);const transcript=await replay.text();assert.match(transcript,/event: done/);assert.match(transcript,/Verified final answer/);assert.equal(executed,1);assert.equal(round,3);const ids=[...transcript.matchAll(/^id: (\d+)$/gm)].map(m=>Number(m[1]));assert.ok(ids.every((n,i)=>n>cursor&&(!i||n>ids[i-1])));
    const history=(await req('/history?serverId=42')).body.messages;assert.match(history.at(-2).content,/correction fixture/);assert.match(history.at(-1).content,/Verified final answer/);
    assert.equal((await req('/chat/active?serverId=42')).body.active,false);
    mode='truncated';const truncated=await fetch(base+'/chat/stream',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({serverId:42,message:'Truncation fixture',resumeId:'b'.repeat(36)})});assert.match(await truncated.text(),/without a completion marker/);assert.equal(executed,1);assert.match((await req('/history?serverId=42')).body.messages.at(-1).content,/Interrupted/);
    mode='cancel';const cancellation=await fetch(base+'/chat/stream',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({serverId:42,message:'Cancel fixture',resumeId:'c'.repeat(36),background:true})});assert.equal((await req('/chat/stream/'+'c'.repeat(36)+'/cancel','POST',{})).status,200);assert.match(await cancellation.text(),/event: error/);assert.equal(executed,1);await req('/lock','POST',{});
    const mockCli=path.join(dir,'mock-opencode');
    await fs.writeFile(mockCli,`#!/usr/bin/env node
const args=process.argv.slice(2),emit=event=>console.log(JSON.stringify({sessionID:'fixture-session',...event}));
const continued=args.includes('--session');
if(continued&&(args[args.indexOf('--session')+1]!=='fixture-session'||!args.at(-1).includes('CLI correction fixture')))process.exit(2);
emit({type:'step_start'});
setTimeout(()=>{emit({type:'text',part:{text:continued?'CLI final fixture':'CLI first fixture'}});},continued?20:350);
`,{mode:0o700});
    const priorCli=process.env.NEXUSPANEL_OPENCODE_EXECUTABLE;process.env.NEXUSPANEL_OPENCODE_EXECUTABLE=mockCli;
    try{
      assert.equal((await req('/settings','PUT',{provider:'opencode',model:'opencode/fixture-free',enabled:true,saveHistory:true})).status,200);
      await req('/unlock','POST',{password:'fixture-password'});await req('/full-access','PUT',{enabled:true,password:'fixture-password'});await req('/unlock','POST',{password:'fixture-password'});
      const cliId='d'.repeat(36),cliStream=await fetch(base+'/chat/stream',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({serverId:42,message:'CLI initial fixture',resumeId:cliId,background:true})});
      assert.equal((await req('/chat/active?serverId=42')).body.steerMode,'queue');
      assert.equal((await req('/chat/stream/'+cliId+'/steer','POST',{message:'CLI correction fixture'})).status,200);
      const cliTranscript=await cliStream.text();assert.match(cliTranscript,/Continuing the OpenCode session/);assert.match(cliTranscript,/CLI final fixture/);assert.match(cliTranscript,/event: done/);assert.match((await req('/history?serverId=42')).body.messages.at(-2).content,/CLI correction fixture/);await req('/lock','POST',{});
    }finally{if(priorCli===undefined)delete process.env.NEXUSPANEL_OPENCODE_EXECUTABLE;else process.env.NEXUSPANEL_OPENCODE_EXECUTABLE=priorCli;}
    console.log('Agent runtime fixtures passed: retry, context, bounded file inspection, full-access lifetime past ten minutes, reconnect/replay, steering, truncation, checkpoint, cancellation and queued CLI continuation.');
  }finally{if(server)await new Promise(resolve=>server.close(resolve));if(db)db.close();await fs.rm(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
