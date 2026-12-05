'use strict';
const { randomUUID } = require('node:crypto');
function createNamedThreads(db, encrypt, decrypt) {
  db.exec('CREATE TABLE IF NOT EXISTS ai_named_threads (owner_id INTEGER NOT NULL, server_id INTEGER NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(owner_id,server_id,id))');
  const list = db.prepare('SELECT id,payload,updated_at FROM ai_named_threads WHERE owner_id=? AND server_id=? ORDER BY updated_at DESC LIMIT 30');
  const find = db.prepare('SELECT payload FROM ai_named_threads WHERE owner_id=? AND server_id=? AND id=?');
  const insert = db.prepare('INSERT INTO ai_named_threads VALUES (?,?,?,?,?)');
  const update = db.prepare('UPDATE ai_named_threads SET payload=?,updated_at=? WHERE owner_id=? AND server_id=? AND id=?');
  const remove = db.prepare('DELETE FROM ai_named_threads WHERE owner_id=? AND server_id=? AND id=?');
  function fail(message,status=400){const error=new Error(message);error.status=status;throw error;}
  function title(value){if(typeof value!=='string'||!value.trim()||value.trim().length>80)fail('Enter a title of 1–80 characters.');return value.trim();}
  function get(owner,server,id){if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))fail('Invalid conversation.');const row=find.get(owner,server,id);if(!row)fail('Conversation not found.',404);return JSON.parse(decrypt(row.payload));}
  function put(owner,server,id,data){update.run(encrypt(JSON.stringify(data)),Date.now(),owner,server,id);}
  return {
    list(owner,server){return list.all(owner,server).map(row=>({id:row.id,title:JSON.parse(decrypt(row.payload)).title,updatedAt:row.updated_at}));},
    create(owner,server,name){if(list.all(owner,server).length>=30)fail('Conversation limit reached (30).',429);const id=randomUUID();const value={title:title(name),messages:[],tasks:[]};insert.run(owner,server,id,encrypt(JSON.stringify(value)),Date.now());return {id,title:value.title};},
    get,
    rename(owner,server,id,name){const data=get(owner,server,id);data.title=title(name);put(owner,server,id,data);return {id,title:data.title};},
    save(owner,server,id,history){const data=get(owner,server,id);const messages=(history.messages||[]).filter(m=>['user','assistant'].includes(m.role)&&typeof m.content==='string').slice(-40).map(m=>({role:m.role,content:m.content.slice(0,12000)}));while(Buffer.byteLength(JSON.stringify(messages))>256*1024)messages.shift();put(owner,server,id,{...data,messages,tasks:Array.isArray(history.tasks)?history.tasks.slice(0,20):[]});},
    clear(owner,server,id){const data=get(owner,server,id);put(owner,server,id,{...data,messages:[],tasks:[]});},
    remove(owner,server,id){get(owner,server,id);remove.run(owner,server,id);}
  };
}
module.exports={createNamedThreads};
