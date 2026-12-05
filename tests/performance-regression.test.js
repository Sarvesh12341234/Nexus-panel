'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const vm = require('node:vm');

const systemInfoSource = fs.readFileSync(path.join(__dirname, '../backend/system_info.js'), 'utf8');
const systemInfoModule = { exports: {} };
let powershellCalls = 0;
const childProcess = {
  execFileSync() {
    powershellCalls += 1;
    throw new Error('CPU detection must not spawn a shell');
  },
};
vm.runInNewContext(systemInfoSource, {
  require(id) {
    if (id === 'node:fs') return fs;
    if (id === 'node:os') return os;
    if (id === 'node:child_process') return childProcess;
    throw new Error(`Unexpected dependency: ${id}`);
  },
  module: systemInfoModule,
  exports: systemInfoModule.exports,
  process,
  Date,
  Number,
  Math,
  Array,
});
const systemInfo = systemInfoModule.exports;
assert.ok(systemInfo.hostCpuCount() >= 1, 'CPU count should be available');
assert.equal(powershellCalls, 0, 'CPU detection must not block on a PowerShell subprocess');
assert.ok(systemInfo.hostCpuPercent() >= 0 && systemInfo.hostCpuPercent() <= 100, 'CPU percentage should be bounded');

const backendSource = fs.readFileSync(path.join(__dirname, '../backend/index.js'), 'utf8');
assert.match(backendSource, /if \(kind === 'text'\) return true;/,
  'signature validation should allow plain-text previews');
assert.match(backendSource, /ON CONFLICT\(user_id, view\) WHERE server_id IS NULL/,
  'global presence should upsert against its partial unique index');
assert.match(backendSource, /presence\.server_id IS NULL OR presence\.server_id IN/,
  'global presence reads should be scoped to visible servers');

const dbPath = path.join(__dirname, '../backend/db.js');
const source = fs.readFileSync(dbPath, 'utf8');
const indexesComment = source.indexOf('// Indexes');
const indexesStart = source.indexOf('db.exec(`', indexesComment);
const indexesEnd = source.indexOf('`);', indexesStart);
assert.ok(indexesComment >= 0 && indexesStart >= 0 && indexesEnd > indexesStart, 'database index migration must exist');
const indexesSql = source.slice(indexesStart + 'db.exec(`'.length, indexesEnd);
const db = new DatabaseSync(':memory:');
// Use representative table schemas. The migration is exercised against SQLite
// itself to catch invalid SQL and ensure index names/targets remain maintained.
db.exec(`
  CREATE TABLE sessions(user_id INTEGER, expires_at INTEGER);
  CREATE TABLE servers(owner_user_id INTEGER, auto_start INTEGER, install_status TEXT);
  CREATE TABLE plugins(server_id INTEGER);
  CREATE TABLE login_events(created_at INTEGER, user_id INTEGER);
  CREATE TABLE fixed_logs(server_id INTEGER, created_at INTEGER);
  CREATE TABLE server_timeline_events(server_id INTEGER, created_at INTEGER);
  CREATE TABLE panel_presence(user_id INTEGER, server_id INTEGER, view TEXT, cursor_json TEXT, updated_at INTEGER);
  CREATE TABLE backup_share_requests(source_server_id INTEGER, target_server_id INTEGER);
  CREATE TABLE backup_public_links(server_id INTEGER, expires_at INTEGER);
  CREATE TABLE auth_throttle(updated_at INTEGER);
  CREATE TABLE repair_command_observations(server_id INTEGER, observed_at INTEGER);
  CREATE TABLE repair_playbooks(last_learned_at INTEGER);
  CREATE TABLE repair_agent_episodes(server_id INTEGER, signature TEXT, created_at INTEGER, status TEXT);
  CREATE TABLE repair_agent_plans(episode_id INTEGER, server_id INTEGER);
  CREATE TABLE repair_agent_command_queue(status TEXT, server_id INTEGER);
  CREATE TABLE repair_agent_terminal_audit(server_id INTEGER);
  CREATE TABLE network_allocations(server_id INTEGER);
  CREATE TABLE database_connections(server_id INTEGER);
  CREATE TABLE tebex_commands(server_id INTEGER, package_id INTEGER);
  CREATE TABLE tebex_payments(server_id INTEGER, created_at INTEGER, status TEXT);
`);
// Existing databases may already have duplicate global rows because NULL does
// not participate in SQLite's composite primary-key uniqueness check.
db.prepare('INSERT INTO panel_presence VALUES (7, NULL, ?, ?, ?)').run('dashboard', '{}', 100);
db.prepare('INSERT INTO panel_presence VALUES (7, NULL, ?, ?, ?)').run('dashboard', '{"x":1}', 200);
db.exec(indexesSql);
assert.equal(db.prepare('SELECT COUNT(*) AS count FROM panel_presence WHERE server_id IS NULL').get().count, 1,
  'migration should compact duplicate global presence rows');
assert.throws(() => db.prepare('INSERT INTO panel_presence VALUES (7, NULL, ?, ?, ?)').run('dashboard', '{}', 300),
  'global presence should be unique per user and view');
assert.doesNotThrow(() => db.prepare(`
  INSERT INTO panel_presence VALUES (7, NULL, ?, ?, ?)
  ON CONFLICT(user_id, view) WHERE server_id IS NULL
  DO UPDATE SET cursor_json = excluded.cursor_json, updated_at = excluded.updated_at
`).run('dashboard', '{"x":2}', 400), 'global presence should upsert against its partial unique index');
const createdIndexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'").all();
assert.ok(createdIndexes.length >= 30, 'expected performance indexes across hot tables');
assert.ok(db.prepare('EXPLAIN QUERY PLAN SELECT * FROM plugins WHERE server_id = ?').all(1)
  .some((row) => row.detail.includes('idx_plugins_server')), 'plugin lookup should use the server index');
assert.ok(db.prepare('EXPLAIN QUERY PLAN SELECT * FROM server_timeline_events WHERE server_id = ? ORDER BY created_at DESC LIMIT 80').all(1)
  .some((row) => row.detail.includes('idx_timeline_server_created')), 'timeline reads should use the composite index');
db.close();

console.log('Performance regression tests passed (non-blocking CPU detection and indexed hot queries).');
