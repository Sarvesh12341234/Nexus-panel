'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {Readable,Transform}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const {spawn}=require('node:child_process');
const {resolveInvocation}=require('./ai_child_lifecycle');
const VERSION='1.19.5';
const builds={x64:{name:'opencode-linux-x64-baseline',integrity:'9kA+st3XXtCXMPx5f3Ld1u19uoHTO2u2Btt8a2cqhJ4GIqVbD1mXLevj3LHFEmtuQoFGk+UstGnl38sCqXj5sQ==',bytes:214386864},arm64:{name:'opencode-linux-arm64',integrity:'u2HFRI6v1nNMVKiV34An8XrGBxJeZ+RCg2tYu3SqlGODKqKsr5RoEbaX1tnsfGb+rETh9AJVX9kS8dSZXPufsA==',bytes:211209208}};
function buildForHost(){return process.platform==='linux'&&process.report?.getReport().header.glibcVersionRuntime?builds[process.arch]:null;}
function managedPath(dataDir){return path.resolve(dataDir,'opencode-cli','opencode');}
function executable(dataDir){const managed=managedPath(dataDir);return process.env.NEXUSPANEL_OPENCODE_EXECUTABLE||(fs.existsSync(managed)?managed:'opencode');}
function capture(binary,args,timeout=15000){return new Promise((resolve,reject)=>{const invocation=resolveInvocation(binary,args);const child=spawn(invocation.file,invocation.args,{stdio:['ignore','pipe','pipe'],windowsHide:true});let stdout='',stderr='',size=0,settled=false;const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve({stdout,stderr});};const timer=setTimeout(()=>{try{child.kill();}catch{}finish(new Error('Timed out.'));},timeout);timer.unref?.();const collect=(stream,chunk)=>{size+=chunk.length;if(size>128*1024){try{child.kill();}catch{}finish(new Error('Output exceeded limit.'));return;}if(stream==='out')stdout+=chunk;else stderr+=chunk;};child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');child.stdout.on('data',chunk=>collect('out',chunk));child.stderr.on('data',chunk=>collect('err',chunk));child.once('error',finish);child.once('close',code=>finish(code===0?null:new Error('Exited with code '+code+'.')));});}
async function inspect(binary){try{const version=(await capture(binary,['--version'])).stdout.trim();const result=await capture(binary,['run','--help']);const help=result.stdout+'\n'+result.stderr;return {installed:true,version,compatible:['--format','--model','--thinking','--dir','--pure','--auto','--session'].every(flag=>help.includes(flag))};}catch{return {installed:false,compatible:false,version:null};}}
function bounded(limit,onChunk=()=>{}){let size=0;return new Transform({transform(chunk,encoding,done){size+=chunk.length;if(size>limit)return done(new Error('OpenCode artifact exceeds expected size.'));onChunk(chunk,size);done(null,chunk);}});}
async function install(dataDir,{signal,onProgress=()=>{},fetchImpl=globalThis.fetch}={}){
  const build=buildForHost();if(!build)throw new Error('Managed OpenCode installation supports glibc Linux x64 and arm64.');
  if(process.env.NEXUSPANEL_OPENCODE_EXECUTABLE)throw new Error('A custom executable is configured. Manage that executable on the host.');
  const parent=path.dirname(managedPath(dataDir));await fs.promises.mkdir(parent,{recursive:true,mode:0o700});
  if(!(await fs.promises.lstat(parent)).isDirectory())throw new Error('Invalid managed installation directory.');
  const tmp=await fs.promises.mkdtemp(path.join(parent,'.install-')),archive=path.join(tmp,'package.tgz'),binary=path.join(tmp,'opencode');
  const combined=AbortSignal.any([AbortSignal.timeout(180000),...(signal?[signal]:[])]);
  try{
    onProgress('Downloading pinned OpenCode '+VERSION+'…');
    const url='https://registry.npmjs.org/'+build.name+'/-/'+build.name+'-'+VERSION+'.tgz';
    const response=await fetchImpl(url,{redirect:'error',signal:combined});if(!response.ok||!response.body)throw new Error('OpenCode package download failed ('+response.status+').');
    const hash=crypto.createHash('sha512');await pipeline(Readable.fromWeb(response.body),bounded(100*1024*1024,chunk=>hash.update(chunk)),fs.createWriteStream(archive,{flags:'wx',mode:0o600}),{signal:combined});
    if(hash.digest('base64')!==build.integrity)throw new Error('OpenCode package integrity verification failed.');
    onProgress('Verified download; extracting pinned executable…');
    const child=spawn('tar',['-xOzf',archive,'package/bin/opencode'],{stdio:['ignore','pipe','ignore'],signal:combined});
    const done=new Promise(resolve=>{child.once('error',error=>resolve({error}));child.once('close',code=>resolve({code}));});
    try{await pipeline(child.stdout,bounded(build.bytes),fs.createWriteStream(binary,{flags:'wx',mode:0o700}),{signal:combined});}catch(error){child.kill();await done;throw error;}
    const result=await done;if(result.error||result.code!==0)throw new Error('OpenCode executable extraction failed.');
    if((await fs.promises.stat(binary)).size!==build.bytes)throw new Error('OpenCode executable length mismatch.');
    combined.throwIfAborted();onProgress('Checking CLI compatibility…');
    const status=await inspect(binary);if(!status.compatible||status.version!==VERSION)throw new Error('Downloaded CLI did not pass compatibility verification.');
    combined.throwIfAborted();await fs.promises.rename(binary,managedPath(dataDir));onProgress('OpenCode installed.');return status;
  }finally{await fs.promises.rm(tmp,{recursive:true,force:true});}
}
module.exports={VERSION,buildForHost,managedPath,executable,inspect,install};
