'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {inspect}=require('./ai_file_inspection');
const MAX=128*1024;
const definitions=[
 ['read_multiple_files','Read up to 8 text files by inclusive line range in one request (start defaults to 1, end to 200 lines from start).',{files:{type:'array',maxItems:8,items:{type:'object',properties:{path:{type:'string'},start:{type:'integer'},end:{type:'integer'}},required:['path'],additionalProperties:false}}}],
 ['workspace_tree','Explore a bounded directory tree, up to depth 5. path defaults to the server root and depth to 3.',{path:{type:'string'},depth:{type:'integer'}}],
 ['glob_files','Find files matching a simple glob such as **/*.java or plugins/*.yml. path defaults to the server root.',{path:{type:'string'},pattern:{type:'string'}}],
 ['compare_files','Compare two small text files using a bounded changed-region line diff.',{path:{type:'string'},otherPath:{type:'string'}}],
 ['preview_file_edit','Preview exact non-overlapping replacements and obtain the original SHA-256. Does not write.',{path:{type:'string'},edits:{type:'array',maxItems:20,items:{type:'object',properties:{oldText:{type:'string'},newText:{type:'string'}},required:['oldText','newText'],additionalProperties:false}}}],
 ['apply_file_edit','Apply exact replacements atomically to a stopped server text file, only if expected SHA-256 still matches. Read and preview first.',{path:{type:'string'},expectedSha256:{type:'string'},edits:{type:'array',maxItems:20,items:{type:'object',properties:{oldText:{type:'string'},newText:{type:'string'}},required:['oldText','newText'],additionalProperties:false}}}],
 ['create_text_file','Create a new text file in an existing server directory; never overwrite.',{path:{type:'string'},content:{type:'string'}}],
 ['copy_text_file','Copy a small text file to a new path in an existing server directory; never overwrite.',{path:{type:'string'},destination:{type:'string'}}],
 ['validate_config_file','Validate JSON or simple Java properties from a selected server file without returning its values. format defaults from the file extension (.properties or JSON).',{path:{type:'string'},format:{type:'string',enum:['json','properties']}}],
 ['find_code_symbols','Find common class, method and function declaration lines in a small source file; heuristic, not a compiler.',{path:{type:'string'}}],
 ['file_line_count','Count lines and bytes of a small text file.',{path:{type:'string'}}],
 ['directory_inventory','Count visible files by extension and total bytes in a bounded directory traversal. path defaults to the server root and depth to 3.',{path:{type:'string'},depth:{type:'integer'}}],
];
const names=new Set(definitions.map(x=>x[0])),mutations=new Set(['apply_file_edit','create_text_file','copy_text_file']);
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex');
function boundedText(value){if(typeof value!=='string'||Buffer.byteLength(value)>MAX||value.includes('\0'))throw Error('Supply UTF-8 text under 128 KB.');return value;}
function applyEdits(original,edits){
 if(!Array.isArray(edits)||!edits.length||edits.length>20)throw Error('Provide 1–20 exact edits.');
 const ranges=edits.map(edit=>{const old=boundedText(edit.oldText),replacement=boundedText(edit.newText),start=original.indexOf(old);if(!old||start<0||original.indexOf(old,start+1)>=0)throw Error('Each oldText must match exactly once.');return {start,end:start+old.length,replacement};}).sort((a,b)=>a.start-b.start);
 for(let i=1;i<ranges.length;i++)if(ranges[i].start<ranges[i-1].end)throw Error('Overlapping edits are not allowed.');
 let result=original;for(const r of ranges.reverse())result=result.slice(0,r.start)+r.replacement+result.slice(r.end);return boundedText(result);
}
function lineDiff(a,b){
 const left=a.split(/\r?\n/),right=b.split(/\r?\n/);let start=0;while(start<left.length&&start<right.length&&left[start]===right[start])start++;
 let x=left.length,y=right.length;while(x>start&&y>start&&left[x-1]===right[y-1]){x--;y--;}
 const removed=left.slice(start,x),added=right.slice(start,y);let out='',truncated=false;
 for(const [prefix,lines] of [['-',removed],['+',added]])for(const line of lines){const next=prefix+line+'\n';if(Buffer.byteLength(out)+Buffer.byteLength(next)>10000){truncated=true;break;}out+=next;}
 return {equal:a===b,firstChangedLine:start+1,removedLines:removed.length,addedLines:added.length,diff:out,truncated,format:'changed-region'};
}
function globRegex(pattern){
 if(typeof pattern!=='string'||!pattern||pattern.length>160||pattern.startsWith('/')||/[\\{}\[\]]/.test(pattern))throw Error('Use a relative glob with *, ** or ?.');
 const parts=pattern.split('/');if(parts.some(p=>!p||p==='.'||p==='..'||(p.includes('**')&&p!=='**')))throw Error('Use ** as a complete directory segment.');
 function segment(p,t){let dp=new Uint8Array(t.length+1);dp[0]=1;for(const c of p){const row=new Uint8Array(t.length+1);row[0]=c==='*'?dp[0]:0;for(let i=1;i<=t.length;i++)row[i]=c==='*'?(dp[i]||row[i-1]):((c==='?'||c===t[i-1])&&dp[i-1]);dp=row;}return Boolean(dp[t.length]);}
 return {test(value){const names=value.split('/');let dp=new Uint8Array(names.length+1);dp[0]=1;for(const p of parts){const row=new Uint8Array(names.length+1);row[0]=p==='**'?dp[0]:0;for(let i=1;i<=names.length;i++)row[i]=p==='**'?(dp[i]||row[i-1]):(dp[i-1]&&segment(p,names[i-1]));dp=row;}return Boolean(dp[names.length]);}};
}

async function execute(name,args,opts){
 const {resolve,visible,editable,signal,beginWrite,audit=()=>{}}=opts;
 const check=()=>signal?.throwIfAborted();
 function target(relative){if(typeof relative!=='string'||relative.length>1024)throw Error('Invalid path.');return resolve(relative);}
 async function read(relative){check();const t=target(relative);if(!t.relative)throw Error('Choose a file.');const fd=await fs.promises.open(t.absolute,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));try{const st=await fd.stat();if(!st.isFile()||st.size>MAX||!editable(t.relative,st.size))throw Error('Choose an editable text file under 128 KB.');const buffer=Buffer.alloc(MAX+1);let used=0;while(used<buffer.length){check();const r=await fd.read(buffer,used,buffer.length-used,used);if(!r.bytesRead)break;used+=r.bytesRead;}if(used>MAX)throw Error('File exceeds size limit.');const bytes=buffer.subarray(0,used),text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);boundedText(text);return {t,bytes,text,st};}finally{await fd.close();}}
 async function walk(relative,depth,visit){if(!Number.isInteger(depth)||depth<0||depth>5)throw Error('Depth must be 0–5.');const queue=[{t:target(relative),depth:0}];let scanned=0,truncated=false;while(queue.length&&scanned<1200){check();const item=queue.shift();const dir=await fs.promises.opendir(item.t.absolute);try{for await(const entry of dir){check();if(++scanned>1200){truncated=true;break;}const rel=path.posix.join(item.t.relative,entry.name);if(entry.isSymbolicLink()||!visible(rel)||!entry.isDirectory()&&!entry.isFile())continue;const child=target(rel);await visit(child,entry,item.depth);if(entry.isDirectory()&&item.depth<depth)queue.push({t:child,depth:item.depth+1});else if(entry.isDirectory())truncated=true;}}finally{await dir.close().catch(()=>{});}}return {scanned,truncated:truncated||queue.length>0};}
 if(name==='read_multiple_files'){if(!Array.isArray(args.files)||!args.files.length||args.files.length>8)throw Error('Choose 1–8 file ranges.');const files=[];let size=0;for(const request of args.files){check();let result;try{result=await inspect('read_file_lines',request,opts);}catch(error){result={path:request.path,error:error.message};}const n=Buffer.byteLength(JSON.stringify(result));if(size+n>14000)return {files,truncated:true};size+=n;files.push(result);}return {files,truncated:false};}
 if(name==='workspace_tree'||name==='glob_files'||name==='directory_inventory'){
  const base=typeof args.path==='string'?args.path:'',depth=args.depth===undefined?3:args.depth;
  const root=target(base),matcher=name==='glob_files'?globRegex(args.pattern):null,entries=[],extensions=new Map();let totalBytes=0,files=0,dirs=0,omitted=false;
  const meta=await walk(base,name==='glob_files'?5:depth,async(t,e)=>{const relative=path.relative(root.absolute,t.absolute).split(path.sep).join('/');if(name==='directory_inventory'){if(e.isDirectory()){dirs++;return;}const st=await fs.promises.lstat(t.absolute);if(!st.isFile()||st.isSymbolicLink())return;files++;totalBytes+=st.size;const ext=path.extname(relative).toLowerCase().slice(0,32)||'(none)';extensions.set(ext,(extensions.get(ext)||0)+1);return;}if(matcher&&(!e.isFile()||!matcher.test(relative)))return;const item={path:t.relative,type:e.isDirectory()?'directory':'file'};if(entries.length>=100||Buffer.byteLength(JSON.stringify(entries))+Buffer.byteLength(JSON.stringify(item))>12000){omitted=true;return;}entries.push(item);});
  return name==='directory_inventory'?{...meta,files,dirs,totalBytes,extensions:[...extensions].sort((a,b)=>b[1]-a[1]).slice(0,40).map(([extension,count])=>({extension,count}))}:{...meta,entries,truncated:meta.truncated||omitted};
 }
 if(name==='compare_files'){const a=await read(args.path),b=await read(args.otherPath);return {path:a.t.relative,otherPath:b.t.relative,...lineDiff(a.text,b.text)};}
 if(name==='file_line_count'){const f=await read(args.path);return {path:f.t.relative,bytes:f.bytes.length,lines:f.text.length?f.text.split(/\r\n|\n|\r/).length:0};}
 if(name==='validate_config_file'){const f=await read(args.path),format=args.format===undefined?(/\.properties$/i.test(f.t.relative)?'properties':'json'):args.format;if(format==='json')return {path:f.t.relative,...require('./ai_text_tools').executeTextTool('validate_json_text',{text:f.text})};if(format==='properties')return {path:f.t.relative,...require('./ai_text_tools').executeTextTool('inspect_minecraft_properties',{text:f.text})};throw Error('Choose json or properties.');}
 if(name==='find_code_symbols'){const f=await read(args.path),symbols=[];let count=0;for(const [i,line] of f.text.split(/\r?\n/).entries()){if(!/^\s*(?:(?:public|private|protected|static|final|abstract|async|export|default)\s+)*(?:(?:class|interface|enum|record|def|function|fn|struct|trait)\s+[\w$]+|[\w$<>\[\],?]+\s+[\w$]+\s*\([^;]*\)\s*\{)/.test(line))continue;count++;if(symbols.length<50)symbols.push({line:i+1,declaration:line.trim().slice(0,180)});}return {path:f.t.relative,symbols,total:count,truncated:count>symbols.length,heuristic:true};}
 if(name==='preview_file_edit'){const f=await read(args.path),updated=applyEdits(f.text,args.edits);return {path:f.t.relative,expectedSha256:sha(f.bytes),newSha256:sha(updated),...lineDiff(f.text,updated)};}
 if(!mutations.has(name))throw Error('Unknown workspace operation.');
 if(typeof beginWrite!=='function')throw Error('File mutation unavailable.');
 const release=beginWrite();try{check();
  if(name==='apply_file_edit'){
   const f=await read(args.path);if(typeof args.expectedSha256!=='string'||sha(f.bytes)!==args.expectedSha256)throw Error('File changed since preview. Read and preview again.');
   const updated=applyEdits(f.text,args.edits);if(!editable(f.t.relative,Buffer.byteLength(updated)))throw Error('File is not editable.');
   const dir=await fs.promises.mkdtemp(path.join(path.dirname(f.t.absolute),'.nexus-edit-')),tmp=path.join(dir,'text');try{await fs.promises.writeFile(tmp,updated,{flag:'wx',mode:f.st.mode&0o777});if(process.getuid?.()===0)await fs.promises.chown(tmp,f.st.uid,f.st.gid);await fs.promises.chmod(tmp,f.st.mode&0o777);const current=await read(args.path);if(sha(current.bytes)!==args.expectedSha256||current.st.ino!==f.st.ino||current.st.dev!==f.st.dev)throw Error('File changed before commit.');check();await fs.promises.rename(tmp,target(args.path).absolute);}finally{await fs.promises.rm(dir,{recursive:true,force:true});}
   const verified=await read(args.path);if(sha(verified.bytes)!==sha(updated))throw Error('Write verification failed; inspect current state.');await audit(name,f.t.relative);return {ok:true,path:f.t.relative,sha256:sha(verified.bytes),verified:true,...lineDiff(f.text,updated)};
  }
  const destination=target(name==='copy_text_file'?args.destination:args.path);if(!destination.relative)throw Error('Choose a destination file.');const content=name==='copy_text_file'?(await read(args.path)).text:boundedText(args.content);if(!editable(destination.relative,Buffer.byteLength(content)))throw Error('Choose an editable text file.');check();const dir=await fs.promises.mkdtemp(path.join(path.dirname(destination.absolute),'.nexus-create-')),tmp=path.join(dir,'text');try{await fs.promises.writeFile(tmp,content,{flag:'wx',mode:0o600});if(process.getuid?.()===0){const parent=await fs.promises.stat(path.dirname(destination.absolute));await fs.promises.chown(tmp,parent.uid,parent.gid);}check();await fs.promises.link(tmp,target(destination.relative).absolute);}finally{await fs.promises.rm(dir,{recursive:true,force:true});}const verified=await read(destination.relative);if(sha(verified.bytes)!==sha(content))throw Error('Write verification failed; inspect current state.');await audit(name,destination.relative);return {ok:true,path:destination.relative,sha256:sha(verified.bytes),verified:true};
 }finally{release();}
}
module.exports={definitions,names,mutations,execute,applyEdits,lineDiff};
