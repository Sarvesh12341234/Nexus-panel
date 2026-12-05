'use strict';
// Persist only explicitly saved message text and task lists; never store raw
// provider tool requests, attachments, credentials or CLI session identifiers.
function createSavedHistory(db, encrypt, decrypt) {
  db.exec('CREATE TABLE IF NOT EXISTS ai_saved_history (owner_id INTEGER NOT NULL, server_id INTEGER NOT NULL, payload TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(owner_id,server_id))');
  const read = db.prepare('SELECT payload FROM ai_saved_history WHERE owner_id=? AND server_id=?');
  const write = db.prepare('INSERT INTO ai_saved_history VALUES (?,?,?,?) ON CONFLICT(owner_id,server_id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at');
  const remove = db.prepare('DELETE FROM ai_saved_history WHERE owner_id=? AND server_id=?');
  return {
    load(owner, server) {
      const row = read.get(owner, server);
      return row ? JSON.parse(decrypt(row.payload)) : { messages: [], tasks: [] };
    },
    save(owner, server, history) {
      const messages = (history.messages || []).filter(m => ['user','assistant'].includes(m.role) && typeof m.content === 'string').slice(-40).map(m=>({role:m.role,content:m.content.slice(0,12000)}));
      while (Buffer.byteLength(JSON.stringify(messages)) > 256*1024) messages.shift();
      const data = { messages, tasks: Array.isArray(history.tasks) ? history.tasks.slice(0,20) : [] };
      write.run(owner,server,encrypt(JSON.stringify(data)),Date.now());
      return data;
    },
    clear(owner, server) { remove.run(owner, server); }
  };
}
module.exports={createSavedHistory};
