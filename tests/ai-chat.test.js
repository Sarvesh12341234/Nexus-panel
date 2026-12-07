'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const express = require('express');
const { hashPassword, verifyPassword } = require('../backend/auth');
const { createAiChat, TTL } = require('../backend/ai_chat');
const { runFullTerminal, runAuthorizedTerminal } = require('../backend/ai_full_terminal');
const { names: textToolNames, executeTextTool } = require('../backend/ai_text_tools');
const { TOOLS } = require('../backend/ai_chat');
for (const name of textToolNames) assert.equal(TOOLS.filter(tool => tool.name === name).length, 1);
assert.deepEqual(executeTextTool('validate_json_text', { text: '{"ok":true}' }), { valid: true });
assert.equal(executeTextTool('validate_json_text', { text: '{oops}' }).valid, false);
assert.throws(() => executeTextTool('validate_json_text', { text: 'x'.repeat(131073) }), /128 KB/);
assert.deepEqual(executeTextTool('extract_text_lines', { text: 'one\r\ntwo\nthree', start: 2, end: 3 }).lines, [{ line: 2, text: 'two' }, { line: 3, text: 'three' }]);
assert.throws(() => executeTextTool('extract_text_lines', { text: 'one', start: 0, end: 3 }), /inclusive range/);
assert.throws(() => executeTextTool('extract_text_lines', { text: 'one', start: 1, end: 501 }), /inclusive range/);
assert.equal(executeTextTool('extract_text_lines', { text: 'x'.repeat(13000), start: 1, end: 1 }).truncated, true);
assert.equal(executeTextTool('find_text_matches', { text: 'a+b\nabc\na+b', query: 'a+b' }).matchingLines, 2);
assert.equal(executeTextTool('find_text_matches', { text: 'hit\n'.repeat(60), query: 'hit' }).truncated, true);
assert.throws(() => executeTextTool('find_text_matches', { text: 'one', query: '' }), /nonempty/);
assert.equal(executeTextTool('compare_text', { before: 'a\nb', after: 'a\nc' }).changedLines, 1);
assert.equal(executeTextTool('compare_text', { before: 'a', after: 'a' }).equal, true);
const propertiesCheck = executeTextTool('inspect_minecraft_properties', { text: 'server-port=99999\nonline-mode=maybe\nmax-players=20\nmax-players=30\nrcon.password=example-sensitive-value' });
assert.equal(propertiesCheck.totalWarnings, 3);
assert.ok(!JSON.stringify(propertiesCheck).includes('example-sensitive-value'));
assert.throws(() => executeTextTool('unknown', {}), /Unknown text tool/);


(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-ai-test-'));
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE panel_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)');
  let now = Date.now(); const originalNow = Date.now; Date.now = () => now;
  let providerCalls = [], operations = [], round = 0, requestedTool = 'server_info', blankFinal = false;
  let modelListKey = '', streamRound = 0, requestedArgs = {}, streamTool = 'server_info', streamArgs = {};
  const fetchImpl = async (url, options) => {
    if (url.endsWith('/models')) {
      modelListKey = options.headers.Authorization || options.headers['x-api-key'];
      return { ok: true, text: async () => JSON.stringify({ data: [{ id: 'model-b', name: 'Model B' }, { id: 'model-a' }] }) };
    }
    const body = JSON.parse(options.body); providerCalls.push({ url, body, headers: options.headers });
    if(body.max_tokens===128 && !body.tools)return new Response(JSON.stringify({choices:[{message:{content:'{\"candidate\":0}'}}]}));
    if (body.stream) {
      const encoder = new TextEncoder();
      const chunk = data => encoder.encode('data: ' + JSON.stringify(data) + '\n\n');
      const events = streamRound++ % 2 === 0 ? [
        { choices: [{ delta: { reasoning_content: 'Checking server. ' } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, id: 'stream-call', function: { name: streamTool, arguments: JSON.stringify(streamArgs) } }] } }] },
      ] : [{ choices: [{ delta: { content: 'Stream checked.' } }] }];
      return new Response(new ReadableStream({
        async start(controller) {
          for (const event of events) { controller.enqueue(chunk(event)); await new Promise(r => setTimeout(r, 20)); }
          controller.enqueue(encoder.encode('data: [DONE]\n\n')); controller.close();
        }
      }), { headers: { 'Content-Type': 'text/event-stream' } });
    }
    const anthropic = url.includes('anthropic');
    let data;
    if (round++ % 2 === 0) data = anthropic
      ? { content: [{ type: 'tool_use', id: 'call1', name: requestedTool, input: requestedArgs }] }
      : { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'call1', type: 'function', function: { name: requestedTool, arguments: JSON.stringify(requestedArgs) } }] } }] };
    else data = anthropic ? { content: [{ type: 'text', text: blankFinal ? '' : 'Server checked.' }] } : { choices: [{ message: { role: 'assistant', content: blankFinal ? '' : 'Server checked.' } }] };
    return { ok: true, text: async () => JSON.stringify(data) };
  };
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: 1, role: req.headers['x-role'] || 'owner', session_id: req.headers['x-session'] || 'one' }; next(); });
  const ai = createAiChat({ db, dataDir: dir, hashPassword, verifyPassword, fetchImpl, requireAuth: (_req, _res, next) => next(), getServer: (id) => ({ id: Number(id) }), executeTool: async (name, args, server, user, context) => { const fullAccess=context.authorizeFullAccess(); operations.push({ name, args, server, fullAccess, authorize:context.authorizeFullAccess }); if(name==='terminal'&&fullAccess)return runAuthorizedTerminal(name,args,dir,context); return textToolNames.has(name) ? executeTextTool(name, args) : { status: 'online' }; } });
  app.use('/ai', ai.router); app.use((err, _req, res, _next) => res.status(500).json({ error: err.message }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  async function request(route, method = 'GET', body, headers = {}) {
    const result = await fetch(`http://127.0.0.1:${server.address().port}/ai${route}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: result.status, body: await result.json() };
  }
  try {
    assert.equal((await request('/settings', 'GET', null, { 'x-role': 'admin' })).status, 403);
    assert.equal((await request('/settings', 'PUT', { provider: 'openai', model: 'gpt-test', apiKey: 'secret-key', enabled: true })).status, 200);
    assert.ok(!JSON.stringify(db.prepare('SELECT * FROM panel_settings').all()).includes('secret-key'));
    assert.ok(!JSON.stringify((await request('/settings')).body).includes('secret-key'));
    const models = await request('/models?provider=openai');
    assert.deepEqual(models.body.models.map((model) => model.id), ['model-a', 'model-b']);
    assert.equal(modelListKey, 'Bearer secret-key');
    assert.equal((await request('/unlock', 'POST', { password: 'short' })).status, 400);
    assert.equal((await request('/unlock', 'POST', { password: 'correct-password' })).status, 200);
    assert.equal((await request('/unlock', 'POST', { password: 'wrong-password' }, { 'x-session': 'two' })).status, 401);
    assert.equal((await request('/chat', 'POST', { serverId: 42, message: 'Check it' })).body.reply, 'Server checked.');
    assert.equal(operations[0].server.id, 42);
    assert.ok(providerCalls[0].body.tools.some((tool) => tool.function?.name === 'plugin_inventory' || tool.name === 'plugin_inventory'));
    assert.equal(providerCalls[0].headers.Authorization, 'Bearer secret-key');
    assert.equal((await request('/history?serverId=42')).body.messages.length, 2);
    assert.equal((await request('/history?serverId=43')).body.messages.length, 0);
    for (const [name, args, expected] of [
      ['validate_json_text', { text: '{"ok":true}' }, '"valid":true'],
      ['extract_text_lines', { text: 'a\nb', start: 2, end: 2 }, '"line":2'],
      ['find_text_matches', { text: 'a\nb', query: 'b' }, '"matchingLines":1'],
      ['compare_text', { before: 'a', after: 'b' }, '"changedLines":1'],
      ['inspect_minecraft_properties', { text: 'server-port=99999' }, '"totalWarnings":1'],
    ]) {
      requestedTool = name; requestedArgs = args; round = 0;
      const result = await request('/chat', 'POST', { serverId: 42, message: 'Check supplied text' });
      assert.equal(result.status, 200);
      assert.equal(operations.at(-1).name, name);
      assert.ok(result.body.steps.at(-1).result.includes(expected));
    }
    requestedArgs = {};
    requestedTool = 'plugin_inventory'; blankFinal = true; round = 0;
    assert.match((await request('/chat', 'POST', { serverId: 42, message: 'How many plugins?' })).body.reply, /AI provider returned an empty reply/);
    requestedTool = 'server_info'; blankFinal = false;
    assert.equal((await request('/full-access', 'PUT', { enabled: true, password: 'wrong-password' })).status, 401);
    assert.equal((await request('/settings')).body.fullAccess, false);
    assert.equal((await request('/full-access', 'PUT', { enabled: true, password: 'correct-password' }, { 'x-role': 'admin' })).status, 403);
    assert.equal((await request('/full-access', 'PUT', { enabled: true, password: 'correct-password' })).body.fullAccess, true);
    assert.equal((await request('/history?serverId=42')).status, 401);
    await request('/unlock', 'POST', { password: 'correct-password' });
    providerCalls = []; round = 0; requestedTool = 'restart_server';
    assert.equal((await request('/chat', 'POST', { serverId: 42, message: 'Restart the server' })).body.reply, 'Server checked.');
    assert.ok(providerCalls[0].body.tools.some((tool) => tool.function?.name === 'restart_server'));
    providerCalls = []; round = 0; requestedTool = 'create_admin';
    assert.ok((await request('/chat', 'POST', { serverId: 42, message: 'Create an admin' })).body.reply);
    assert.ok(providerCalls[0].body.tools.some((tool) => tool.function?.name === 'create_admin'));
    requestedTool = 'full_terminal';
    requestedTool = 'full_terminal'; round = 0; providerCalls = [];
    await request('/chat', 'POST', { serverId: 42, message: 'Run a command' });
    assert.equal(operations.at(-1).name, 'full_terminal');
    assert.ok(providerCalls[0].body.tools.some((tool) => tool.function.name === 'full_terminal'));
    assert.equal(operations.at(-1).fullAccess, true);
    requestedTool='terminal'; requestedArgs={command:process.execPath,args:['-e','console.log("unrestricted-fixture")']}; round=0; providerCalls=[];
    const unrestricted=await request('/chat','POST',{serverId:42,message:'Run a full-access test'});
    assert.match(unrestricted.body.steps.at(-1).result,/unrestricted-fixture/);
    assert.equal(operations.at(-1).fullAccess,true);
    assert.match(providerCalls[0].body.tools.find(t=>t.function.name==='terminal').function.description,/Full-access terminal/);
    for(const name of ['web_search','read_web_page','search_images'])assert.ok(providerCalls[0].body.tools.some(t=>t.function.name===name));
    const authorize=operations.at(-1).authorize;
    assert.equal((await request('/full-access', 'PUT', { enabled: false })).body.fullAccess, false);
    assert.equal(authorize(),false);
    requestedTool='full_terminal'; requestedArgs={};
    await request('/unlock', 'POST', { password: 'correct-password' });
    const count = operations.length; round = 0; providerCalls = [];
    await request('/chat', 'POST', { serverId: 42, message: 'Run a command' });
    assert.equal(operations.length, count);
    assert.ok(!providerCalls[0].body.tools.some((tool) => tool.function.name === 'full_terminal'));
    assert.match(providerCalls[1].body.messages.at(-1).content, /disabled tool/);
    requestedTool='terminal'; requestedArgs={command:'ls',args:[]}; round=0; providerCalls=[];
    await request('/chat','POST',{serverId:42,message:'Run diagnostic'});
    assert.equal(operations.at(-1).fullAccess,false);
    assert.match(providerCalls[0].body.tools.find(t=>t.function.name==='terminal').function.description,/diagnostic/);
    requestedTool = 'server_info'; requestedArgs={};
    const terminal = await runFullTerminal('node -e "process.stdout.write(\'full-access-test\')"', dir);
    assert.equal(terminal.exitCode, 0); assert.equal(terminal.stdout, 'full-access-test');
    now += TTL + 1;
    assert.equal((await request('/history?serverId=42')).status, 401);
    assert.equal((await request('/unlock', 'POST', { password: 'correct-password' })).status, 200);
    assert.equal((await request('/history?serverId=42')).body.messages.length, 0);
    for (const provider of ['nvidia', 'anthropic']) {
      providerCalls = []; round = 0;
      assert.equal((await request('/settings', 'PUT', { provider, model: 'model-test', apiKey: 'other-key', enabled: true })).status, 200);
      assert.equal((await request('/history?serverId=42')).status, 401);
      await request('/unlock', 'POST', { password: 'correct-password' });
      assert.equal((await request('/chat', 'POST', { serverId: 42, message: 'Check' })).body.reply, 'Server checked.');
      assert.ok(providerCalls[0].url.includes(provider === 'nvidia' ? 'nvidia' : 'anthropic'));
      if (provider === 'anthropic') assert.equal(providerCalls[1].body.messages.at(-1).content[0].type, 'tool_result');
      else assert.equal(providerCalls[1].body.messages.at(-1).role, 'tool');
      const jpeg = Buffer.from('ffd8ffe000000000', 'hex').toString('base64');
      providerCalls = []; round = 0;
      assert.equal((await request('/chat', 'POST', { serverId: 42, message: '', attachedImage: jpeg })).status, 200);
      const imageMessage = providerCalls[0].body.messages.find((item) => Array.isArray(item.content) && item.content.some((part) => part.type === (provider === 'anthropic' ? 'image' : 'image_url')));
      const image = imageMessage.content.find((part) => part.type === (provider === 'anthropic' ? 'image' : 'image_url'));
      if (provider === 'anthropic') assert.equal(image.source.media_type, 'image/jpeg');
      else assert.match(image.image_url.url, /^data:image\/jpeg;base64,/);
      const history = (await request('/history?serverId=42')).body.messages;
      assert.match(history.at(-2).images[0], /^data:image\/jpeg;base64,/);
      assert.equal((await request('/chat', 'POST', { serverId: 42, message: '', attachedImage: 'invalid!' })).status, 400);
    }
    assert.equal((await request('/settings', 'PUT', { provider: 'custom', model: 'custom-test', baseUrl: 'https://gateway.example/v1', apiKey: 'custom-key', enabled: true })).status, 200);
    assert.equal((await request('/settings')).body.baseUrl, 'https://gateway.example/v1');
    await request('/unlock', 'POST', { password: 'correct-password' });
    const streamed = await fetch('http://127.0.0.1:' + server.address().port + '/ai/chat/stream', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ serverId: 42, message: 'Stream test' }) });
    assert.match(streamed.headers.get('content-type'), /text\/event-stream/);
    const reader = streamed.body.getReader(), decoder = new TextDecoder();
    let transcript = '';
    while (true) { const { value, done } = await reader.read(); if (done) break; transcript += decoder.decode(value, { stream: true }); }
    for (const event of ['start', 'thinking', 'tool_start', 'tool_end', 'text', 'done']) assert.match(transcript, new RegExp('event: ' + event));
    assert.ok(transcript.indexOf('event: thinking') < transcript.indexOf('event: tool_start'));
    assert.ok(transcript.indexOf('event: tool_end') < transcript.indexOf('event: done'));
    assert.match(transcript, /Stream checked/);
    assert.equal(providerCalls.at(-1).url, 'https://gateway.example/v1/chat/completions');
    assert.equal((await request('/full-access','PUT',{enabled:true,password:'correct-password'})).status,200);
    await request('/unlock','POST',{password:'correct-password'});
    streamTool='terminal';streamArgs={command:process.execPath,args:['-e','console.log("stream-full-fixture")']};streamRound=0;
    const fullStream=await fetch('http://127.0.0.1:'+server.address().port+'/ai/chat/stream',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({serverId:42,message:'Run full terminal'})});
    assert.match(await fullStream.text(),/stream-full-fixture/);
    assert.equal(operations.at(-1).fullAccess,true);
    streamTool='server_info';streamArgs={};
    assert.equal((await request('/settings', 'PUT', { provider: 'custom', model: 'custom-test', baseUrl: 'https://other.example/v1', enabled: true })).status, 200);
    await request('/models', 'POST', { provider: 'custom', baseUrl: 'https://other.example/v1' });
    assert.notEqual(modelListKey, 'Bearer custom-key');
    assert.equal((await request('/settings', 'PUT', { provider: 'custom', model: 'custom-test', baseUrl: 'file:///tmp', enabled: true })).status, 400);
    assert.equal((await request('/settings', 'PUT', { provider: 'opencode', model: 'opencode/test-free', enabled: true })).status, 200);
    await request('/unlock', 'POST', { password: 'correct-password' });
    const denied = await fetch('http://127.0.0.1:' + server.address().port + '/ai/chat/stream', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ serverId: 42, message: 'Test' }) });
    assert.match(await denied.text(), /requires password-protected AI full access/);
    assert.equal((await request('/settings', 'PUT', { provider: 'anthropic', model: 'model-test', apiKey: 'other-key', enabled: true })).status, 200);
    assert.equal((await request('/settings', 'PUT', { provider: 'anthropic', model: 'model-test', enabled: false })).status, 200);
    assert.equal((await request('/history?serverId=42')).status, 401);
    // Reuse the configured test model and the fixture's established unlock flow.
    const enabled=await request('/settings','PUT',{provider:'anthropic',model:'model-test',enabled:true,saveHistory:true,externalCrashAdvice:true});
    assert.equal(enabled.status,200);
    await request('/unlock','POST',{password:'correct-password'});
    const created=await request('/threads','POST',{serverId:42,title:'Saved test conversation'});
    assert.equal(created.status,201);const threadId=created.body.id;
    round=0;requestedTool='server_info';requestedArgs={};
    const completed=await request('/chat','POST',{serverId:42,threadId,message:'Named thread fixture'});
    assert.equal(completed.status,200);
    assert.equal((await request('/history?serverId=42&threadId='+threadId)).body.messages[0].content,'Named thread fixture');
    assert.equal((await request('/history?serverId=42')).body.messages.length,0);
    assert.equal((await request('/threads/'+threadId,'PUT',{serverId:42,title:'Renamed fixture'})).status,200);
    assert.equal((await request('/threads?serverId=42')).body.threads[0].title,'Renamed fixture');
    assert.ok(!JSON.stringify(db.prepare('SELECT * FROM ai_named_threads').all()).includes('Named thread fixture'));
    assert.equal((await request('/threads/'+threadId+'?serverId=42','DELETE')).status,200);
    assert.deepEqual((await request('/threads?serverId=42')).body.threads,[]);
    console.log('AI chat tests passed.');
  } finally {
    Date.now = originalNow; await new Promise((resolve) => server.close(resolve)); db.close();
    const root = path.resolve(os.tmpdir()) + path.sep;
    if (path.resolve(dir).startsWith(root)) fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
