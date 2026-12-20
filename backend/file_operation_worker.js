'use strict';

const { extractArchiveInto } = require('./zip_utils');

try {
  const archives = JSON.parse(process.env.NEXUSPANEL_WORKER_ARCHIVES || '[]');
  const destination = process.env.NEXUSPANEL_WORKER_DESTINATION;
  const mode = process.env.NEXUSPANEL_WORKER_MODE || 'fail';
  if (!Array.isArray(archives) || !destination) throw new Error('Invalid extraction worker request.');
  for (let index = 0; index < archives.length; index += 1) {
    extractArchiveInto(archives[index], destination, { mode });
    process.stdout.write(`extracted:${index + 1}\n`);
  }
} catch (error) {
  process.stderr.write(`${error.message || 'Archive extraction failed.'}\n`);
  process.exitCode = 1;
}
