'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {execute,definitions,applyEdits}=require('../backend/ai_workspace_tools');const {TOOLS}=require('../backend/ai_chat');
(async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nexus-workspace-fixture-'));let locks=0,allowWrites=true;const audits=[];
 try{
  await fs.mkdir(path.join(root,'src'));await fs.writeFile(path.join(root,'src','App.java'),'public class App {\n  int count = 1;\n  void run() {\n  }\n}\n');await fs.writeFile(path.join(root,'config.json'),'{"enabled":true}');await fs.writeFile(path.join(root,'protected.txt'),'hidden');await fs.symlink(path.join(root,'config.json'),path.join(root,'alias.json'));
  const visible=rel=>rel!=='protected.txt';
  const resolve=relative=>{if(typeof relative!=='string'||relative.split(/[\\/]/).includes('..')||path.isAbsolute(relative)||!visible(relative))throw Error('Blocked path');const absolute=path.resolve(root,relative);let current=root;for(const segment of relative.split('/').filter(Boolean)){current=path.join(current,segment);const info=require('node:fs').lstatSync(current,{throwIfNoEntry:false});if(info?.isSymbolicLink())throw Error('Blocked symlink');}return {absolute,relative};};
  const opts={resolve,visible,editable:p=>/\.(txt|java|json)$/.test(p),beginWrite:()=>{if(!allowWrites)throw Error('Stop server');locks++;return()=>locks--;},audit:(name,file)=>audits.push({name,file})};
  const tool=(name,args)=>execute(name,args,opts);
  for(const [name] of definitions)assert.equal(TOOLS.filter(t=>t.name===name).length,1);
  assert.equal((await tool('read_multiple_files',{files:[{path:'src/App.java',start:1,end:2},{path:'config.json',start:1,end:1}]})).files.length,2);
  const tree=await tool('workspace_tree',{path:'',depth:3});assert.ok(tree.entries.some(e=>e.path==='src/App.java'));assert.ok(!tree.entries.some(e=>['alias.json','protected.txt'].includes(e.path)));
  assert.ok((await tool('workspace_tree',{})).entries.some(e=>e.path==='src/App.java'));
  assert.equal((await tool('glob_files',{pattern:'**/*.java'})).entries.length,1);
  assert.equal((await tool('directory_inventory',{})).files,2);
  assert.equal((await tool('validate_config_file',{path:'config.json'})).valid,true);
  assert.deepEqual((await tool('glob_files',{path:'',pattern:'**/*.java'})).entries.map(e=>e.path),['src/App.java']);
  assert.deepEqual((await tool('glob_files',{path:'',pattern:'**/*.json'})).entries.map(e=>e.path),['config.json']);
  await assert.rejects(tool('glob_files',{path:'',pattern:'../*'}),/relative glob|complete directory/);
  assert.equal((await tool('directory_inventory',{path:'',depth:3})).files,2);
  assert.equal((await tool('file_line_count',{path:'config.json'})).lines,1);
  assert.equal((await tool('validate_config_file',{path:'config.json',format:'json'})).valid,true);
  assert.ok((await tool('find_code_symbols',{path:'src/App.java'})).symbols.some(s=>s.declaration.includes('class App')));
  const edits=[{oldText:'count = 1',newText:'count = 2'},{oldText:'void run()',newText:'void start()'}];
  const preview=await tool('preview_file_edit',{path:'src/App.java',edits});assert.match(preview.diff,/count = 2/);assert.match(await fs.readFile(path.join(root,'src/App.java'),'utf8'),/count = 1/);
  await assert.rejects(tool('apply_file_edit',{path:'src/App.java',edits,expectedSha256:'wrong'}),/changed since preview/);assert.equal(locks,0);
  allowWrites=false;await assert.rejects(tool('apply_file_edit',{path:'src/App.java',edits,expectedSha256:preview.expectedSha256}),/Stop server/);allowWrites=true;
  const edited=await tool('apply_file_edit',{path:'src/App.java',edits,expectedSha256:preview.expectedSha256});assert.equal(edited.verified,true);assert.equal(edited.sha256,preview.newSha256);assert.match(await fs.readFile(path.join(root,'src/App.java'),'utf8'),/void start/);
  assert.throws(()=>applyEdits('abc abc',[{oldText:'abc',newText:'x'}]),/exactly once/);assert.throws(()=>applyEdits('abcdef',[{oldText:'abc',newText:'x'},{oldText:'bcd',newText:'y'}]),/Overlapping/);
  await tool('create_text_file',{path:'src/new.txt',content:'first'});await assert.rejects(tool('create_text_file',{path:'src/new.txt',content:'second'}),/EEXIST/);assert.equal(await fs.readFile(path.join(root,'src/new.txt'),'utf8'),'first');
  await tool('copy_text_file',{path:'src/new.txt',destination:'src/copy.txt'});assert.equal((await tool('compare_files',{path:'src/new.txt',otherPath:'src/copy.txt'})).equal,true);
  await assert.rejects(tool('create_text_file',{path:'../escape.txt',content:'x'}),/Blocked/);await assert.rejects(tool('preview_file_edit',{path:'alias.json',edits}),/symlink/);assert.equal(locks,0);assert.equal(audits.length,3);
  console.log('Workspace tools: all 12 operations passed; stale hash, overlap, no-overwrite, path restrictions, stopped-server lock and audit tests passed.');
 }finally{await fs.rm(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
