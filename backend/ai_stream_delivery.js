'use strict';
// Bounded reconnect grace for a single authenticated turn. The caller owns
// session revocation and cancellation. No provider requests are replayed.
function createDelivery({controller,graceMs=60000,maxBytes=2*1024*1024}) {
  let sink=null, seq=0, bytes=0, frames=[], timer=null, ended=false;
  let status='Starting…',reply='',reasoning='',tasks=[],latestTools=[];
  function snapshot(){return {status,reply,reasoning,tasks,tools:latestTools,sequence:seq};}
  function clear(){clearTimeout(timer);timer=null;}
  function disconnect(res){if(sink!==res)return;sink=null;clear();if(!ended){timer=setTimeout(()=>controller.abort(new Error('Reconnect window expired.')),graceMs);timer.unref?.();}}
  function attach(res,after=0){
    if(!Number.isSafeInteger(after)||after<0||after>seq||after<(frames[0]?.id||seq+1)-1)return false;
    if(sink&&!sink.writableEnded)sink.end();clear();sink=res;
    res.status(200);res.setHeader('Content-Type','text/event-stream; charset=utf-8');res.setHeader('Cache-Control','no-cache, no-transform');res.setHeader('X-Accel-Buffering','no');res.flushHeaders?.();
    res.on('close',()=>disconnect(res));
    for(const frame of frames)if(frame.id>after)res.write(frame.wire);
    if(ended){res.end();sink=null;}return true;
  }
  function emit(event,data){if(ended)return;
    if(event==='status')status=String(data.text||'').slice(0,500);
    if(event==='thinking')reasoning=(reasoning+String(data.text||'')).slice(-16000);
    if(event==='text')reply=(reply+String(data.text||'')).slice(-32000);
    if(event==='task_plan')tasks=Array.isArray(data.tasks)?data.tasks.slice(0,20):[];
    if(event==='tool_start'||event==='tool_end'){const item={id:String(data.id||'').slice(0,100),tool:String(data.tool||'').slice(0,80),state:event==='tool_start'?'running':data.error?'failed':'returned'};latestTools=latestTools.filter(tool=>tool.id!==item.id).concat(item).slice(-20);}
    if(event==='done'){status='Completed';reply=String(data.reply||reply).slice(-32000);}
    if(event==='error')status='Interrupted: '+String(data.error||'Unknown error').slice(0,480);
    const id=++seq,wire=`id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`,size=Buffer.byteLength(wire);frames.push({id,wire,size});bytes+=size;while(bytes>maxBytes&&frames.length){bytes-=frames.shift().size;}if(sink&&!sink.writableEnded){try{sink.write(wire);if(sink.writableLength>maxBytes)sink.destroy();}catch{disconnect(sink);}}}
  function ping(){if(sink&&!sink.writableEnded){try{sink.write(': ping\n\n');}catch{disconnect(sink);}}}
  function finish(){ended=true;clear();if(sink&&!sink.writableEnded)sink.end();sink=null;}
  controller.signal.addEventListener('abort',clear,{once:true});
  return {attach,emit,ping,finish,snapshot,get ended(){return ended;}};
}
module.exports={createDelivery};
