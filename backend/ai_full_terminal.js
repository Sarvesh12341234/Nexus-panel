'use strict';
const { managedChild } = require('./ai_child_lifecycle');
function runFullTerminal(command, cwd, options = {}) {
  if (typeof command !== 'string' || !command.trim() || command.length > 10000 || command.includes('\0')) throw new Error('Enter a shell command of up to 10,000 characters.');
  return new Promise((resolve) => {
    const job = managedChild(command, [], { cwd, shell:true, signal:options.signal, stdio:['ignore','pipe','pipe'], windowsHide:true });
    const {child}=job;
    const buffers={stdout:'',stderr:''}; let remaining=16000, bytes=0, problem=null;
    const timer=setTimeout(()=>{problem='Command timed out.';job.stop();},Math.max(1,Math.min(30000,(options.expiresAt || Date.now()+30000)-Date.now())));
    timer.unref?.();
    for(const [stream, source] of [['stdout',child.stdout],['stderr',child.stderr]]) {
      source.setEncoding('utf8'); source.on('data',chunk=>{
        bytes+=Buffer.byteLength(chunk); if(bytes>128*1024){problem='Command output exceeded limit.';job.stop();return;}
        const limit=stream==='stdout'?12000:4000;
        buffers[stream]=(buffers[stream]+chunk).slice(0,limit);
        if(options.onOutput && remaining>0 && !options.signal?.aborted){const text=chunk.slice(0,remaining);remaining-=text.length;options.onOutput(stream,text);}
      });
    }
    child.once('error',err=>{problem=String(err.message).slice(0,500);});
    child.once('close',(code,signal)=>{clearTimeout(timer);resolve({command,...buffers,exitCode:code,error:problem||(options.signal?.aborted?'Command cancelled.':code===0?null:'Command failed.'),killed:job.stopped||Boolean(signal)});});
  });
}
module.exports={runFullTerminal};
