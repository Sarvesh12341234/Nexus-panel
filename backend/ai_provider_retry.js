'use strict';
const {setTimeout:wait}=require('node:timers/promises');
const transient=new Set([408,425,429,500,502,503,504,529]);
// Retry the model HTTP exchange only, never a tool execution or a whole turn.
async function requestWithRetry(request,{signal,onRetry=()=>{},attempts=3,sleep=wait,random=Math.random}={}){
  for(let i=1;i<=attempts;i++){
    signal?.throwIfAborted();
    let result,failure;
    try{result=await request();}catch(error){failure=error;}
    signal?.throwIfAborted();
    const retry=failure?['TypeError','TimeoutError','ECONNRESET'].includes(failure.name)||failure.code==='ECONNRESET':transient.has(result.status);
    if(!retry||i===attempts){if(failure)throw failure;return result;}
    const header=result?.headers?.get?.('retry-after');
    const seconds=Number(header),date=Date.parse(header||'');
    const requested=header&&Number.isFinite(seconds)?seconds*1000:Number.isFinite(date)?date-Date.now():0;
    if(requested>60000)return result; // Do not retry sooner than the provider allows.
    const ms=Math.max(requested,600*2**(i-1)+Math.round(random()*300));
    if(result?.body?.cancel)await result.body.cancel().catch(()=>{});
    onRetry({attempt:i+1,attempts,delayMs:ms});await sleep(ms,undefined,{signal});
  }
}
module.exports={requestWithRetry};
