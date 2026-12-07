'use strict';
const { managedChild } = require('./ai_child_lifecycle');
function runFullTerminal(command, cwd, options = {}) {
  if (typeof command !== 'string' || !command.trim() || command.length > 10000 || command.includes('\0')) throw new Error('Enter a shell command of up to 10,000 characters.');
  const argv = options.argv;
  if (argv !== undefined && (!Array.isArray(argv) || argv.length > 256 || argv.some(a=>typeof a !== 'string' || a.includes('\0')) || argv.reduce((n,a)=>n+Buffer.byteLength(a),0)>65536)) throw new Error('Invalid terminal arguments.');
  const timeoutMs = options.timeoutMs ?? 300000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 900000) throw new Error('Terminal timeout must be between 1 and 900 seconds.');
  options.signal?.throwIfAborted();
  return new Promise((resolve) => {
    const job = managedChild(command, argv || [], { cwd, shell:argv === undefined, signal:options.signal, stdio:['ignore','pipe','pipe'], windowsHide:true });
    const {child}=job;
    const buffers={stdout:'',stderr:''}; let remaining=16000, bytes=0, problem=null, truncated=false;
    const timer=setTimeout(()=>{problem='Command timed out.';job.stop();},Math.max(1,Math.min(timeoutMs,(options.expiresAt || Date.now()+timeoutMs)-Date.now())));
    timer.unref?.();
    for(const [stream, source] of [['stdout',child.stdout],['stderr',child.stderr]]) {
      source.setEncoding('utf8'); source.on('data',chunk=>{
        bytes+=Buffer.byteLength(chunk);
        const limit=stream==='stdout'?12000:4000;
        if(buffers[stream].length+chunk.length>limit)truncated=true;
        buffers[stream]=(buffers[stream]+chunk).slice(-limit);
        if(options.onOutput && remaining>0 && !options.signal?.aborted){const text=chunk.slice(0,remaining);remaining-=text.length;options.onOutput(stream,text);}
      });
    }
    child.once('error',err=>{problem=String(err.message).slice(0,500);});
    child.once('close',(code,signal)=>{clearTimeout(timer);resolve({command,...buffers,truncated,outputBytes:bytes,exitCode:code,error:problem||(options.signal?.aborted?'Command cancelled.':code===0?null:'Command failed.'),killed:job.stopped||Boolean(signal)});});
  });
}
// Authorization is supplied only by the authenticated server-side dispatcher.
function runAuthorizedTerminal(name, args, cwd, context = {}) {
  if (context.authorizeFullAccess?.() !== true) throw new Error('An active owner full-access session is required.');
  if (!['terminal','full_terminal'].includes(name)) throw new Error('Unknown terminal tool.');
  if (!args || typeof args !== 'object') throw new Error('Invalid terminal request.');
  if (name === 'terminal' && args.args !== undefined && !Array.isArray(args.args)) throw new Error('Invalid terminal arguments.');
  return runFullTerminal(args.command,cwd,{...context,timeoutMs:args.timeoutMs,argv:name==='terminal' && args.args?.length ? args.args : undefined});
}
module.exports={runFullTerminal,runAuthorizedTerminal};
