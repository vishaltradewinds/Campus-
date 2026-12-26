import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const projectId = process.env.FIREBASE_PROJECT_ID || '';
const databaseId = process.env.FIREBASE_DATABASE_ID || '(default)';
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST || '';
if (!emulatorHost) throw new Error('FIRESTORE_EMULATOR_HOST is required; this test must run inside firebase emulators:exec');
if (!projectId.startsWith('demo-')) throw new Error('Integration test requires an isolated demo- Firebase project ID');
if (!['localhost:', '127.0.0.1:', '[::1]:'].some(prefix => emulatorHost.startsWith(prefix))) throw new Error('Integration test refuses a non-loopback Firestore emulator host');

const base = `http://${emulatorHost}/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;
const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const field = (value: string) => ({ stringValue: value });
const docFields = (values: Record<string,string>) => ({ fields: Object.fromEntries(Object.entries(values).map(([key,value]) => [key,field(value)])) });
async function put(path: string, values: Record<string,string>) {
 const response = await fetch(`${base}/${path}`, { method: 'PATCH', headers, body: JSON.stringify(docFields(values)) });
 if (!response.ok) throw new Error(`Emulator fixture write failed (${response.status}): ${await response.text()}`);
}
async function get(path: string) {
 const response = await fetch(`${base}/${path}`, { headers });
 if (response.status === 404) return null;
 if (!response.ok) throw new Error(`Emulator document read failed (${response.status}): ${await response.text()}`);
 return await response.json() as { fields?: Record<string,{stringValue?:string}> };
}
async function remove(path: string) {
 const response = await fetch(`${base}/${path}`, { method: 'DELETE', headers });
 if (!response.ok && response.status !== 404) throw new Error(`Emulator fixture cleanup failed (${response.status}): ${await response.text()}`);
}

test('trusted recruitment transition uses the isolated Firestore emulator for commit, replay, and tenant isolation', async () => {
 const { executeRecruitmentTransition } = await import('../server/trustedBackend');
 const actorUid = 'synthetic-employer-a';
 const otherUid = 'synthetic-employer-b';
 const requirementId = 'synthetic-requirement-01';
 const campaignId = 'synthetic-campaign-01';
 const requestId = 'synthetic-create-req-001';
 const action = 'CREATE_REQUIREMENT_CAMPAIGN' as const;
 const auditId = createHash('sha256').update(`${requestId}:${actorUid}:${action}`).digest('hex');
 const payload = {
  requirement: {
   id: requirementId, employerId: otherUid, role: 'Synthetic QA Analyst', vacancies: 2,
   salaryMinLPA: 4, salaryMaxLPA: 6, education: ['Bachelor degree'], graduationYears: [2026],
   branches: ['Computer Science'], requiredSkills: ['Quality assurance'], experienceLevel: 'Entry level',
   locations: ['Bhopal'], joiningWindow: 'Within 60 days', assessmentRequirements: ['Structured technical assessment'],
   selectionProcess: ['Application review'], candidateProfileSummary: 'Synthetic fixture only.',
  },
  campaign: { id: campaignId, requirementId, employerId: otherUid },
 };
 const cleanup = [
  `users/${actorUid}`, `employers/${actorUid}`, `users/${otherUid}`, `employers/${otherUid}`,
  `requirements/${requirementId}`, `campaigns/${campaignId}`, `auditEvents/${auditId}`,
 ];
 try {
  await put(`users/${actorUid}`, { role: 'employer' });
  await put(`employers/${actorUid}`, { verificationStatus: 'verified', name: 'Synthetic Employer A' });
  await put(`users/${otherUid}`, { role: 'employer' });
  await put(`employers/${otherUid}`, { verificationStatus: 'verified', name: 'Synthetic Employer B' });

  const created = await executeRecruitmentTransition({ actorUid, requestId, action, payload });
  assert.equal(created.replayed, false);
  assert.deepEqual(created.ids, [requirementId, campaignId]);

  const requirement = await get(`requirements/${requirementId}`);
  const campaign = await get(`campaigns/${campaignId}`);
  assert.equal(requirement?.fields?.employerId?.stringValue, actorUid, 'trusted backend must ignore caller-supplied tenant ownership');
  assert.equal(campaign?.fields?.employerId?.stringValue, actorUid, 'campaign tenant must derive from authenticated actor');
  assert.equal(campaign?.fields?.requirementId?.stringValue, requirementId);

  const replay = await executeRecruitmentTransition({ actorUid, requestId, action, payload });
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.ids, [requirementId, campaignId]);

  await assert.rejects(
   () => executeRecruitmentTransition({ actorUid, requestId, action, payload: { ...payload, requirement: { ...payload.requirement, role: 'Tampered role' } } }),
   /requestId was already used for a different recruitment transition/
  );

  await assert.rejects(
   () => executeRecruitmentTransition({ actorUid: otherUid, requestId: 'synthetic-tenant-001', action, payload }),
   /Recruitment identifiers already exist; refusing to overwrite/
  );
  const afterIsolationAttempt = await get(`requirements/${requirementId}`);
  assert.equal(afterIsolationAttempt?.fields?.employerId?.stringValue, actorUid, 'other tenant must not overwrite the original tenant record');
 } finally {
  for (const path of cleanup) await remove(path);
 }
});
