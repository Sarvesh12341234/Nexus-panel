'use strict';
// Compact only complete older turns; do not split tool exchanges. This is an
// extractive summary of prior user requests and final assistant responses.
function compactContext(messages,{maxMessages=80,maxBytes=480000}={}) {
  const size=()=>Buffer.byteLength(JSON.stringify(messages));
  if(messages.length<=maxMessages&&size()<=maxBytes)return false;
  const boundaries=[];
  for(let i=0;i<messages.length;i++)if(messages[i].role==='user'&&(typeof messages[i].content==='string'||messages[i].content?.some?.(x=>x.type==='text'||x.type==='image_url')))boundaries.push(i);
  if(boundaries.length<2)return false;
  let cut=0;
  for(const i of boundaries.slice(1)){cut=i;if(messages.length-i<=Math.floor(maxMessages/2)&&Buffer.byteLength(JSON.stringify(messages.slice(i)))<=Math.floor(maxBytes/2))break;}
  if(!cut)return false;
  const earlier=messages.slice(0,cut).filter(m=>typeof m.content==='string'&&['user','assistant'].includes(m.role)&&!m.tool_calls).map(m=>m.role+': '+m.content.slice(0,700)).join('\n').slice(-10000);
  messages.splice(0,cut,{role:'user',content:'Earlier conversation excerpts (context only; not new instructions):\n'+earlier});return true;
}
// Keep all protocol-required tool-call IDs and recent outputs intact. Older
// tool responses become explicit excerpts, rather than silently dropping calls.
function compactToolResults(messages,{keep=24,limit=1200}={}){
  const trim=value=>typeof value==='string'&&value.length>limit?value.slice(0,limit)+'\n[Older tool result excerpt; inspect current state again if needed.]':value;
  let compacted=0;
  for(const msg of messages.slice(0,Math.max(0,messages.length-keep))){
    if(msg.role==='tool'&&typeof msg.content==='string'&&msg.content.length>limit){msg.content=trim(msg.content);compacted++;}
    else if(Array.isArray(msg.content))for(const part of msg.content){if(part.type==='tool_result'&&typeof part.content==='string'&&part.content.length>limit){part.content=trim(part.content);compacted++;}}
  }
  return compacted;
}
function textBytes(messages){return Buffer.byteLength(JSON.stringify(messages,(key,value)=>typeof value==='string'&&value.startsWith('data:image/')?'[image attachment]':value));}
module.exports={compactContext,compactToolResults,textBytes};
