'use strict';
// Advisory ranking only. A provider may select a locally discovered candidate,
// but cannot supply a command, path, repair tool, or new diagnostic.
function publicCrashEvidence(edition, candidates, diagnostics) {
  const safeId = value => typeof value === 'string' && /^[a-z0-9_-]{1,80}$/.test(value) ? value : '';
  return { edition: ['java','bedrock'].includes(edition) ? edition : 'other',
    diagnostics: (diagnostics || []).map(d=>safeId(d.id)).filter(Boolean).slice(0,12),
    candidates: candidates.slice(0,3).map((c,index)=>({index,issue:safeId(c.issueId),tool:safeId(c.tool)})) };
}
function selectRepairCandidate(text,candidates) {
  let parsed; try { parsed=JSON.parse(String(text).trim()); } catch { return null; }
  if (!parsed || !Number.isSafeInteger(parsed.candidate) || parsed.candidate<0 || parsed.candidate>=Math.min(candidates.length,3)) return null;
  return candidates[parsed.candidate];
}
module.exports={publicCrashEvidence,selectRepairCandidate};
