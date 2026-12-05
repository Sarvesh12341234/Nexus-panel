'use strict';
const statuses = ['pending', 'in_progress', 'completed', 'blocked'];
const PLAN_TOOL = { name: 'update_task_plan', description: 'Maintain the current conversation task checklist. Replace the list with up to 20 tasks; mark completed only after verifying work, blocked on genuine failures.', input_schema: { type: 'object', properties: { tasks: { type: 'array', maxItems: 20, items: { type: 'object', properties: { title: { type: 'string', maxLength: 180 }, status: { type: 'string', enum: statuses } }, required: ['title', 'status'], additionalProperties: false } } }, required: ['tasks'], additionalProperties: false } };
function updatePlan(args) {
  if (!Array.isArray(args.tasks) || args.tasks.length > 20) throw new Error('Provide at most 20 tasks.');
  const seen = new Set();
  return args.tasks.map(task => {
    const title = typeof task?.title === 'string' ? task.title.trim() : '';
    if (!title || title.length > 180 || !statuses.includes(task.status) || seen.has(title)) throw new Error('Use unique task titles and valid statuses.');
    seen.add(title); return { title, status: task.status };
  });
}
module.exports = { PLAN_TOOL, updatePlan };
