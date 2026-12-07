'use strict';
// Only explicitly classified independent analyses are concurrent. Everything
// else is a barrier, including edits, lifecycle operations and plan updates.
const independent = new Set(['server_info','plugin_inventory','list_files','read_file','list_files_page','read_file_lines','hash_server_text','search_server_text','file_stat','search_files','console_logs','server_runtime','panel_events','validate_json_text','extract_text_lines','find_text_matches','compare_text','inspect_minecraft_properties','web_search','read_web_page','search_images']);
for(const name of require('./ai_workspace_tools').names)if(!require('./ai_workspace_tools').mutations.has(name))independent.add(name);
for(const name of ['recall_workspace','workspace_architecture','workspace_memory_status'])independent.add(name);
async function runToolBatch(calls, execute, { parallel = false, signal } = {}) {
  const results = [];
  for (let i = 0; i < calls.length;) {
    signal?.throwIfAborted();
    if (!parallel || !independent.has(calls[i].name)) { results.push(await execute(calls[i++])); continue; }
    let end = i + 1;
    while (end < calls.length && end - i < 3 && independent.has(calls[end].name)) end++;
    const batch = await Promise.allSettled(calls.slice(i,end).map(call => execute(call)));
    const error = batch.find(result => result.status === 'rejected');
    if (error) throw error.reason;
    results.push(...batch.map(result => result.value)); i = end;
  }
  return results;
}
module.exports = { runToolBatch };
