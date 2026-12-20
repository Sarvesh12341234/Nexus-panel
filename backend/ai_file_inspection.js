'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const names=new Set(['list_files_page','read_file_lines','hash_server_text','search_server_text']);
const MAX=128*1024;
function int(value,min,max){if(!Number.isSafeInteger(value)||value<min||value>max)throw new Error(`Enter an integer from ${min} to ${max}.`);return value;}
async function inspect(name,args,{resolve,visible,editable,signal}){
  const target=resolve(args.path||'');
  signal?.throwIfAborted();
  async function read(relative){
    const f=resolve(relative);if(!f.relative)throw new Error('Choose a file.');
    const handle=await fs.promises.open(f.absolute,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
    try{const st=await handle.stat();if(!st.isFile()||st.size>MAX||!editable(f.relative,st.size))throw new Error('Choose an editable text file under 128 KB.');const buf=Buffer.alloc(MAX+1);let total=0;while(total<buf.length){signal?.throwIfAborted();const {bytesRead}=await handle.read(buf,total,buf.length-total,total);if(!bytesRead)break;total+=bytesRead;}if(total>MAX)throw new Error('File grew beyond limit.');const bytes=buf.subarray(0,total);bytes.modifiedAt=st.mtimeMs;return bytes;}finally{await handle.close();}
  }
  async function children(dir){return (await fs.promises.readdir(dir.absolute,{withFileTypes:true})).filter(e=>!e.isSymbolicLink()&&(e.isFile()||e.isDirectory())&&visible(path.posix.join(dir.relative,e.name)));}
  if(name==='list_files_page'){
    const offset=int(args.offset??0,0,1000000),limit=int(args.limit??100,1,100);
    const entries=(await children(target)).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);const page=entries.slice(offset,offset+limit).map(e=>({name:e.name,type:e.isDirectory()?'directory':'file'}));return {path:target.relative,total:entries.length,entries:page,nextOffset:offset+page.length<entries.length?offset+page.length:null};
  }
  if(name==='hash_server_text'){const bytes=await read(target.relative);return {path:target.relative,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};}
  if(name==='read_file'){const bytes=await read(target.relative),text=bytes.toString('utf8');return {path:target.relative,content:text.slice(0,16000),truncated:text.length>16000,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),modifiedAt:bytes.modifiedAt};}
  if(name==='read_file_lines'){
    const start=int(args.start??1,1,1000000),end=int(args.end??start+199,start,start+499),bytes=await read(target.relative),lines=bytes.toString('utf8').split(/\r\n|\n|\r/),sha256=crypto.createHash('sha256').update(bytes).digest('hex'),modifiedAt=bytes.modifiedAt;const output=[];let size=0;for(let i=start-1;i<Math.min(end,lines.length);i++){const row={line:i+1,text:lines[i]},n=Buffer.byteLength(JSON.stringify(row));if(size+n>12000)return {path:target.relative,totalLines:lines.length,sha256,modifiedAt,lines:output,truncated:true};size+=n;output.push(row);}return {path:target.relative,totalLines:lines.length,sha256,modifiedAt,lines:output,truncated:false};
  }
  if(name==='search_server_text'){
    const query=String(args.query||'');if(!query||query.length>200||/[\r\n]/.test(query))throw new Error('Enter a literal single-line query up to 200 characters.');
    const queue=[target.relative],matches=[];let visited=0,files=0,size=0,truncated=false;
    while(queue.length&&visited<500&&files<80){signal?.throwIfAborted();const dir=resolve(queue.shift());for(const entry of await children(dir)){signal?.throwIfAborted();if(++visited>500||files>=80){truncated=true;break;}const rel=path.posix.join(dir.relative,entry.name);if(entry.isDirectory()){queue.push(rel);continue;}let bytes;try{bytes=await read(rel);}catch{continue;}files++;const lines=bytes.toString('utf8').split(/\r\n|\n|\r/);for(let i=0;i<lines.length;i++){const at=lines[i].indexOf(query);if(at<0)continue;const row={path:rel,line:i+1,excerpt:lines[i].slice(Math.max(0,at-40),at+120)},n=Buffer.byteLength(JSON.stringify(row));if(matches.length>=40||size+n>12000)return {matches,visited,files,truncated:true};size+=n;matches.push(row);}}}
    return {matches,visited,files,truncated:truncated||queue.length>0};
  }
  throw new Error('Unknown inspection tool.');
}
module.exports={names,inspect};
