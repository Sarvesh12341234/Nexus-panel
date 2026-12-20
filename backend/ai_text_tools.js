'use strict';

// Pure helpers: inputs are already supplied by the agent. No filesystem,
// network, shell execution, or changes to authorization are involved.
const MAX_BYTES = 128 * 1024;
const names = new Set(['validate_json_text', 'extract_text_lines', 'find_text_matches', 'compare_text', 'inspect_minecraft_properties']);
function text(value) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > MAX_BYTES) throw new Error('Supply text up to 128 KB.');
  return value;
}
function lines(value) { return text(value).split(/\r\n|\n|\r/); }
function executeTextTool(name, args) {
  switch (name) {
    case 'validate_json_text': {
      const input = text(args.text);
      try { JSON.parse(input); return { valid: true }; }
      catch { return { valid: false, error: 'Invalid JSON syntax.' }; }
    }
    case 'extract_text_lines': {
      const input = lines(args.text), start = args.start === undefined ? 1 : args.start, end = args.end === undefined ? start + 199 : args.end;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end - start >= 500) throw new Error('Select an inclusive range of up to 500 lines.');
      const output = []; let size = 0;
      for (let i = start - 1; i < Math.min(end, input.length); i++) {
        const item = { line: i + 1, text: input[i] };
        size += Buffer.byteLength(JSON.stringify(item));
        if (size > 12000) return { totalLines: input.length, lines: output, truncated: true };
        output.push(item);
      }
      return { totalLines: input.length, lines: output, truncated: false };
    }
    case 'find_text_matches': {
      const input = lines(args.text), query = args.query;
      if (typeof query !== 'string' || !query || query.length > 200 || /[\r\n]/.test(query)) throw new Error('Supply a nonempty single-line literal search query up to 200 characters.');
      const matches = []; let count = 0, size = 0;
      for (let i = 0; i < input.length; i++) {
        const col = input[i].indexOf(query);
        if (col === -1) continue;
        count++;
        const item = { line: i + 1, column: col + 1, excerpt: input[i].slice(Math.max(0, col - 60), col + 140) };
        const bytes = Buffer.byteLength(JSON.stringify(item));
        if (matches.length < 40 && size + bytes <= 12000) { matches.push(item); size += bytes; }
      }
      return { matchingLines: count, matches, truncated: count > matches.length };
    }
    case 'compare_text': {
      const before = lines(args.before), after = lines(args.after);
      const changes = []; let count = 0, size = 0;
      // Positional comparison, not an edit-distance or unified diff algorithm.
      for (let i = 0; i < Math.max(before.length, after.length); i++) {
        if (before[i] === after[i]) continue;
        count++;
        const item = { line: i + 1, before: before[i]?.slice(0, 120) ?? null, after: after[i]?.slice(0, 120) ?? null };
        const bytes = Buffer.byteLength(JSON.stringify(item));
        if (changes.length < 25 && size + bytes <= 12000) { changes.push(item); size += bytes; }
      }
      return { equal: count === 0, comparison: 'positional-lines', changedLines: count, changes, truncated: count > changes.length };
    }
    case 'inspect_minecraft_properties': {
      const input = lines(args.text), counts = new Map(), warnings = [];
      let properties = 0, totalWarnings = 0;
      const warn = (line, message) => { totalWarnings++; if (warnings.length < 50) warnings.push({ line, message }); };
      const numeric = new Map([['server-port', [1, 65535]], ['query.port', [1, 65535]], ['rcon.port', [1, 65535]], ['max-players', [0, 2147483647]], ['view-distance', [2, 32]], ['simulation-distance', [2, 32]]]);
      for (let i = 0; i < input.length; i++) {
        const line = input[i].trim();
        if (!line || line.startsWith('#') || line.startsWith('!')) continue;
        if (line.endsWith('\\') || line.includes('\\')) { warn(i + 1, 'Escaped or continued property: not checked.'); continue; }
        const match = /^([^\s=:]+)\s*[=:]\s*(.*)$/.exec(line);
        if (!match) { warn(i + 1, 'Expected a simple key=value property.'); continue; }
        const [, key, value] = match; properties++;
        if (counts.has(key)) warn(i + 1, 'Duplicate property; previous occurrence at line ' + counts.get(key) + '.');
        counts.set(key, i + 1);
        if (numeric.has(key)) { const [min, max] = numeric.get(key); const n = Number(value); if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < min || n > max) warn(i + 1, key + ' must be between ' + min + ' and ' + max + '.'); }
        if (['online-mode','white-list','enable-rcon','enable-query','pvp','allow-nether'].includes(key) && !['true','false'].includes(value)) warn(i + 1, key + ' must be true or false.');
      }
      return { properties, totalWarnings, warnings, truncated: totalWarnings > warnings.length, scope: 'simple Java server.properties checks; not a complete parser' };
    }
    default: throw new Error('Unknown text tool.');
  }
}
module.exports = { names, executeTextTool };
