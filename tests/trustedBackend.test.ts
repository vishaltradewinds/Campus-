import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.FIREBASE_PROJECT_ID = 'nexustalent-test';
process.env.GOOGLE_OAUTH_ACCESS_TOKEN = 'test-token';
const backend = await import('../server/trustedBackend');
type Doc = Record<string, any>;
const firestoreValue = (value: any): any => value === null ? { nullValue: 'NULL_VALUE' } : typeof value === 'string' ? { stringValue: value } : typeof value === 'boolean' ? { booleanValue: value } : typeof value === 'number' ? { integerValue: String(value) } : Array.isArray(value) ? { arrayValue: { values: value.map(firestoreValue) } } : { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, firestoreValue(v)])) } };
const firestoreDoc = (path: string, data: Doc) => ({ name: `projects/nexustalent-test/databases/(default)/documents/${path}`, fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, firestoreValue(v)])) });
function installMock(docs: Record<string, Doc | null>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  (globalThis as any).fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input); calls.push({ url, init });
    if (url.endsWith(':beginTransaction')) return new Response(JSON.stringify({ transaction: `tx-${calls.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.includes(':commit')) return new Response(JSON.stringify({ commitTime: new Date().toISOString(), writeResults: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.includes(':rollback')) return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.endsWith(':runQuery')) {
      const body = JSON.parse(String(init?.body || '{}'));
      const filter = body.structuredQuery?.where?.fieldFilter;
      const field = filter?.field?.fieldPath;
      const expected = filter?.value?.stringValue;
      const rows = Object.entries(docs).filter(([key, value]) => key.startsWith('invoices/') && value && (value as any)[field] === expected)
        .slice(0, body.structuredQuery?.limit || 10)
        .map(([key, value]) => ({ document: firestoreDoc(key, value as Doc) }));
      return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    const match = url.match(/documents\/(.+?)\?transaction=/);
    if (!match) return new Response('{}', { status: 404 });
    const key = decodeURIComponent(match[1]); const data = docs[key];
    if (!data) return new Response(JSON.stringify({ error: { message: 'not found' } }), { status: 404 });
    return new Response(JSON.stringify(firestoreDoc(key, data)), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return calls;
}

test('CREATE_REQUIREMENT_CAMPAIGN commits requirement, campaign and audit atomically', async () => {
  const calls = installMock({ 'users/emp-1': { role: 'employer' }, 'employers/emp-1': { verificationStatus: 'verified' } });
  const result = await backend.executeRecruitmentTransition({ actorUid: 'emp-1', requestId: 'req-test-001', action: 'CREATE_REQUIREMENT_CAMPAIGN', payload: { requirement: { id: 'req-1', employerId: 'emp-1', role: 'Analyst' }, campaign: { id: 'camp-1', requirementId: 'req-1', employerId: 'emp-1', funnel: {}, targetedInstitutionIds: [] } } });
  assert.equal(result.replayed, false); assert.deepEqual(result.ids, ['req-1', 'camp-1']);
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit); const body = JSON.parse(String(commit?.init?.body)); assert.equal(body.writes.length, 3); assert.equal(body.writes.filter((w: any) => w.update.name.includes('/auditEvents/')).length, 1);
});

test('same requestId is replay-safe and performs no second commit', async () => {
  const crypto = await import('node:crypto'); const realId = crypto.createHash('sha256').update('replay-001:emp-1:CREATE_REQUIREMENT_CAMPAIGN').digest('hex');
  const calls = installMock({ [`auditEvents/${realId}`]: { immutable: true } });
  const result = await backend.executeRecruitmentTransition({ actorUid: 'emp-1', requestId: 'replay-001', action: 'CREATE_REQUIREMENT_CAMPAIGN', payload: {} });
  assert.equal(result.replayed, true); assert.equal(calls.filter(c => c.url.includes(':commit')).length, 0);
});

test('institution cannot execute employer-only transition', async () => {
  installMock({ 'users/inst-1': { role: 'institution' } });
  await assert.rejects(() => backend.executeRecruitmentTransition({ actorUid: 'inst-1', requestId: 'deny-test-1', action: 'CREATE_REQUIREMENT_CAMPAIGN', payload: {} }), /not authorized/);
});

test('GLOBAL_CONSENT re-reads authoritative campaigns and rejects forged campaign metadata', async () => {
  const calls = installMock({
    'users/stu-1': { role: 'student' },
    'students/stu-1': { institutionId: 'inst-1', campaignConsents: {} },
    'campaigns/camp-real': { id: 'camp-real', employerId: 'emp-real', employerName: 'Real Employer', requirement: { role: 'Engineer', salaryMinLPA: 8, salaryMaxLPA: 12 }, targetedInstitutionIds: ['inst-1'] },
  });
  const result = await backend.executeRecruitmentTransition({ actorUid: 'stu-1', requestId: 'global-consent-1', action: 'GLOBAL_CONSENT', payload: { approved: true, campaignIds: ['camp-real'], campaigns: [{ id: 'camp-real', employerId: 'attacker', employerName: 'Forged Employer' }] } });
  assert.equal(result.replayed, false);
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit); const body = JSON.parse(String(commit?.init?.body));
  const studentWrite = body.writes.find((w: any) => String(w.update?.name || '').includes('/students/stu-1')); assert.ok(studentWrite);
  const fields = studentWrite.update.fields.campaignConsents.mapValue.fields['camp-real'].mapValue.fields;
  assert.equal(fields.employerId.stringValue, 'emp-real'); assert.equal(fields.employerName.stringValue, 'Real Employer');
});

test('GLOBAL_CONSENT rejects campaigns not targeted to the student institution', async () => {
  installMock({ 'users/stu-1': { role: 'student' }, 'students/stu-1': { institutionId: 'inst-1', campaignConsents: {} }, 'campaigns/camp-other': { employerId: 'emp-real', targetedInstitutionIds: ['inst-2'], requirement: { role: 'Engineer' } } });
  await assert.rejects(() => backend.executeRecruitmentTransition({ actorUid: 'stu-1', requestId: 'global-consent-2', action: 'GLOBAL_CONSENT', payload: { approved: true, campaignIds: ['camp-other'] } }), /not eligible/);
});

test('candidate projection enforces consent and minimizes unapproved fields', async () => {
  const calls = installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'campaigns/camp-1': { employerId: 'emp-1', requirement: { role: 'Analyst' } },
    'students/stu-1': { name: 'Candidate', institutionId: 'inst-1', email: 'candidate@example.com', program: 'B.Tech', branch: 'CSE', graduationYear: 2027, cgpa: 9.1, skills: [{ name: 'JS', category: 'technical', score: 90, badge: 'Gold' }], projects: [{ repo: 'secret-repo' }], campaignConsents: { 'camp-1': { status: 'approved', employerId: 'emp-1', updatedAt: 'consent-v1', academicDataShared: true, skillBenchmarksShared: true, projectReposShared: false, contactInfoShared: false } } },
  });
  const result = await backend.provisionCandidateProjection({ actorUid: 'emp-1', campaignId: 'camp-1', studentId: 'stu-1', requestId: 'projection-1' });
  assert.equal(result.replayed, false);
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit); const body = JSON.parse(String(commit?.init?.body)); const projectionWrite = body.writes.find((w: any) => w.update.name.includes('/candidateProfiles/')); assert.ok(projectionWrite);
  const fields = projectionWrite.update.fields; assert.ok(fields.program); assert.ok(fields.verifiedSkills); assert.equal(fields.projects, undefined); assert.equal(fields.email, undefined);
});

test('ADVANCE_CANDIDATE_STAGE counts a stage only once per opportunity', async () => {
  const calls = installMock({
    'users/stu-1': { role: 'student' },
    'opportunities/opp-1': { id: 'opp-1', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1', campaignId: 'camp-1', stage: 'offered', consentGranted: true, funnelCountedStages: {} },
    'campaigns/camp-1': { id: 'camp-1', funnel: { offersMade: 1, offersAccepted: 0 }, requirement: {} },
    'students/stu-1': { placementStatus: 'in_process' },
  });
  const first = await backend.executeRecruitmentTransition({ actorUid: 'stu-1', requestId: 'stage-001', action: 'ADVANCE_CANDIDATE_STAGE', payload: { opportunityId: 'opp-1', nextStage: 'accepted' } });
  assert.equal(first.replayed, false);
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit); const body = JSON.parse(String(commit?.init?.body)); const campaignWrite = body.writes.find((w: any) => w.update.name.endsWith('/campaigns/camp-1')); assert.equal(campaignWrite.update.fields.funnel.mapValue.fields.offersAccepted.integerValue, '1');
  assert.equal(body.writes.find((w: any) => w.update.name.endsWith('/opportunities/opp-1')).update.fields.funnelCountedStages.mapValue.fields.accepted.booleanValue, true);
});


test('candidate stage transitions reject illegal jumps and require role-appropriate evidence', async () => {
  installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'opportunities/opp-1': { id: 'opp-1', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1', campaignId: 'camp-1', stage: 'invited', consentGranted: true },
    'campaigns/camp-1': { id: 'camp-1', funnel: {} },
  });
  await assert.rejects(
    () => backend.executeRecruitmentTransition({
      actorUid: 'emp-1', requestId: 'stage-illegal-1', action: 'ADVANCE_CANDIDATE_STAGE',
      payload: { opportunityId: 'opp-1', nextStage: 'offered' },
    }),
    /Invalid transition/
  );
  await assert.rejects(
    () => backend.executeRecruitmentTransition({
      actorUid: 'emp-1', requestId: 'stage-illegal-2', action: 'ADVANCE_CANDIDATE_STAGE',
      payload: { opportunityId: 'opp-1', nextStage: 'assessment_completed' },
    }),
    /Invalid transition/
  );
});

test('joining is the placement outcome; accepting an offer does not mark the student placed', async () => {
  const calls = installMock({
    'users/stu-1': { role: 'student' },
    'opportunities/opp-1': { id: 'opp-1', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1', campaignId: 'camp-1', stage: 'offered', consentGranted: true },
    'campaigns/camp-1': { id: 'camp-1', funnel: {} },
    'students/stu-1': { placementStatus: 'in_process' },
  });
  const result = await backend.executeRecruitmentTransition({
    actorUid: 'stu-1', requestId: 'stage-accepted-1', action: 'ADVANCE_CANDIDATE_STAGE',
    payload: { opportunityId: 'opp-1', nextStage: 'accepted' },
  });
  assert.equal(result.replayed, false);
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  assert.equal(body.writes.some((w: any) => w.update.name.endsWith('/students/stu-1')), false);
});


test('canonical recruitment transition matrix accepts every permitted edge', async () => {
  const cases = [
    ['assessment_pending','assessment_completed','stu-1', { nextStage: 'assessment_completed', meta: { assessmentResponse: 'I would validate the requirements, identify constraints, propose a measurable solution, test the result, and document the evidence and trade-offs.', assessmentTemplateId: 'engineering' } }],
    ['assessment_completed','shortlisted','emp-1', { nextStage: 'shortlisted' }],
    ['shortlisted','interviewing','emp-1', { nextStage: 'interviewing' }],
    ['interviewing','offered','emp-1', { nextStage: 'offered', meta: { offer: { salaryLPA: 8, terms: 'Test offer' } } }],
    ['offered','accepted','stu-1', { nextStage: 'accepted' }],
    ['accepted','joined','emp-1', { nextStage: 'joined' }],
    ['invited','declined','stu-1', { nextStage: 'declined' }],
    ['assessment_completed','rejected','emp-1', { nextStage: 'rejected' }],
    ['shortlisted','rejected','emp-1', { nextStage: 'rejected' }],
    ['interviewing','rejected','emp-1', { nextStage: 'rejected' }],
    ['offered','rejected','emp-1', { nextStage: 'rejected' }],
    ['accepted','rejected','emp-1', { nextStage: 'rejected' }],
  ] as const;

  for (let i = 0; i < cases.length; i += 1) {
    const [from, , actorUid, payload] = cases[i];
    installMock({
      [`users/${actorUid}`]: { role: actorUid.startsWith('stu-') ? 'student' : 'employer' },
      'opportunities/opp-matrix': {
        id: 'opp-matrix', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1',
        campaignId: 'camp-1', stage: from, consentGranted: from !== 'invited',
      },
      'campaigns/camp-1': { id: 'camp-1', funnel: {} },
      ...(payload.nextStage === 'joined' ? { 'students/stu-1': { placementStatus: 'in_process' } } : {}),
    });
    await assert.doesNotReject(() => backend.executeRecruitmentTransition({
      actorUid, requestId: `matrix-${i.toString().padStart(2, '0')}`, action: 'ADVANCE_CANDIDATE_STAGE', payload: { opportunityId: 'opp-matrix', ...payload },
    }));
  }
});


test('trusted profile mutations enforce student ownership and write an audit event', async () => {
  const calls = installMock({ 'users/stu-1': { role: 'student' }, 'students/stu-1': { globalDataPrivacy: { allowUnsolicitedPings: false } } });
  const result = await backend.executeTrustedProfileMutation({ actorUid: 'stu-1', requestId: 'privacy-test-1', action: 'UPDATE_GLOBAL_PRIVACY', payload: { settings: { allowUnsolicitedPings: true } } });
  assert.equal(result.replayed, false);
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  assert.equal(body.writes.length, 2);
  const studentWrite = body.writes.find((w: any) => String(w.update?.name || '').endsWith('/students/stu-1'));
  assert.equal(studentWrite?.update?.fields?.globalDataPrivacy?.mapValue?.fields?.allowUnsolicitedPings?.booleanValue, true);
});

test('verified skill mutation requires super admin and stamps the actual verifier', async () => {
  installMock({ 'users/stu-1': { role: 'student' }, 'students/stu-1': { skills: [] } });
  await assert.rejects(() => backend.executeTrustedProfileMutation({ actorUid: 'stu-1', requestId: 'skill-deny-1', action: 'ADD_VERIFIED_SKILL', payload: { studentId: 'stu-1', skill: { name: 'SQL', category: 'technical', score: 90, badge: 'Gold' } } }), /Super admin authorization/);
  const calls = installMock({ 'users/admin-1': { role: 'super_admin' }, 'students/stu-1': { skills: [] } });
  const result = await backend.executeTrustedProfileMutation({ actorUid: 'admin-1', requestId: 'skill-admin-1', action: 'ADD_VERIFIED_SKILL', payload: { studentId: 'stu-1', skill: { name: 'SQL', category: 'technical', score: 90, badge: 'Gold', verifiedBy: 'forged' } } });
  assert.equal(result.replayed, false);
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const fields = body.writes.find((w: any) => w.update.name.endsWith('/students/stu-1')).update.fields.skills.arrayValue.values[0].mapValue.fields;
  assert.equal(fields.verifiedBy.stringValue, 'admin-1');
});

test('direct student registration cannot self-verify platform credentials', async () => {
  const calls = installMock({ 'users/stu-2': { role: 'student', email: 'candidate@example.com' } });
  await backend.executeTrustedProfileMutation({
    actorUid: 'stu-2', requestId: 'register-stu-2', action: 'REGISTER_INDEPENDENT_CANDIDATE',
    payload: { candidateData: { id: 'attacker-id', name: 'Candidate', email: 'candidate@example.com', program: 'B.Tech', branch: 'CSE', independentCredentials: { collegeName: 'College', state: 'MP', city: 'Indore', degree: 'B.Tech', branch: 'CSE', graduationYear: 2027, cgpa: 8.5 }, platformVerificationStatus: 'verified' } }
  });
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const studentWrite = body.writes.find((w: any) => w.update.name.endsWith('/students/stu-2'));
  assert.equal(studentWrite.update.fields.platformVerificationStatus.stringValue, 'pending');
  assert.equal(studentWrite.update.fields.institutionId.stringValue, '');
  assert.equal(studentWrite.update.fields.placementStatus.stringValue, 'in_process');
  assert.equal(studentWrite.update.fields.role, undefined);
  assert.equal(studentWrite.update.name.endsWith('/students/stu-2'), true);
});


test('student evidence submission cannot claim an authoritative source', async () => {
  installMock({ 'users/stu-1': { role: 'student' }, 'students/stu-1': { id: 'stu-1' } });
  await assert.rejects(() => backend.submitCareerEvidence({
    actorUid: 'stu-1', studentId: 'stu-1', requestId: 'evidence-source-1', evidenceId: 'evidence-1',
    claimType: 'education', claimKey: 'degree', claimValue: 'B.Tech', sourceType: 'institution', sourceId: 'fake-institution'
  }), /student_submission/);
});

test('Career Passport verification requires authoritative provenance and records rejection reason', async () => {
  let calls = installMock({
    'users/admin-1': { role: 'super_admin' },
    'careerEvidence/e-1': { id: 'e-1', studentId: 'stu-1', status: 'under_review', sourceType: 'institution', sourceId: 'inst-1', lineageHash: 'old' },
    'institutions/inst-1': { id: 'inst-1', empanelmentStatus: 'empanelled' }
  });
  const result = await backend.executeTrustedProfileMutation({
    actorUid: 'admin-1', requestId: 'evidence-review-1', action: 'REVIEW_CAREER_EVIDENCE',
    payload: { evidenceId: 'e-1', status: 'rejected', rejectionReason: 'Source document could not be validated.' }
  });
  assert.equal(result.replayed, false);
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const fields = body.writes.find((w: any) => w.update.name.endsWith('/careerEvidence/e-1')).update.fields;
  assert.equal(fields.status.stringValue, 'rejected');
  assert.equal(fields.rejectionReason.stringValue, 'Source document could not be validated.');
});


test('Career Passport evidence lifecycle supports expiry, re-verification, and student disputes', async () => {
  let calls = installMock({
    'users/admin-1': { role: 'super_admin' },
    'users/stu-1': { role: 'student' },
    'students/stu-1': { id: 'stu-1', evidenceIds: [] },
    'institutions/inst-1': { id: 'inst-1', empanelmentStatus: 'empanelled' },
    'careerEvidence/e-2': {
      id: 'e-2', studentId: 'stu-1', status: 'under_review',
      sourceType: 'institution', sourceId: 'inst-1', expiresAt: new Date(Date.now() + 86400000).toISOString(),
      lineageHash: 'seed'
    }
  });
  await backend.executeTrustedProfileMutation({
    actorUid: 'admin-1', requestId: 'evidence-verify-2', action: 'REVIEW_CAREER_EVIDENCE',
    payload: { evidenceId: 'e-2', status: 'verified' }
  });
  let commit = calls.filter(c => c.url.includes(':commit')).at(-1);
  assert.ok(commit);
  let body = JSON.parse(String(commit?.init?.body));
  assert.equal(body.writes.some((w: any) => w.update.name.endsWith('/students/stu-1')), true);

  calls = installMock({
    'users/stu-1': { role: 'student' },
    'students/stu-1': { id: 'stu-1' },
    'careerEvidence/e-2': {
      id: 'e-2', studentId: 'stu-1', status: 'verified', sourceType: 'institution', sourceId: 'inst-1',
      expiresAt: new Date(Date.now() + 86400000).toISOString(), lineageHash: 'seed'
    }
  });
  const disputed = await backend.executeTrustedProfileMutation({
    actorUid: 'stu-1', requestId: 'evidence-dispute-2', action: 'DISPUTE_CAREER_EVIDENCE',
    payload: { evidenceId: 'e-2', reason: 'The verified record contains an incorrect claim value.' }
  });
  assert.equal(disputed.replayed, false);

  calls = installMock({
    'users/admin-1': { role: 'super_admin' },
    'institutions/inst-1': { id: 'inst-1', empanelmentStatus: 'empanelled' },
    'careerEvidence/e-2': {
      id: 'e-2', studentId: 'stu-1', status: 'verified', disputeStatus: 'open',
      sourceType: 'institution', sourceId: 'inst-1', lineageHash: 'seed'
    }
  });
  const resolved = await backend.executeTrustedProfileMutation({
    actorUid: 'admin-1', requestId: 'evidence-resolve-2', action: 'RESOLVE_CAREER_EVIDENCE_DISPUTE',
    payload: { evidenceId: 'e-2', outcome: 'reopen', resolution: 'Dispute accepted; evidence requires authoritative re-review.' }
  });
  assert.equal(resolved.replayed, false);
  commit = calls.filter(c => c.url.includes(':commit')).at(-1);
  assert.ok(commit);
  body = JSON.parse(String(commit?.init?.body));
  const fields = body.writes.find((w: any) => w.update.name.endsWith('/careerEvidence/e-2')).update.fields;
  assert.equal(fields.status.stringValue, 'under_review');
  assert.equal(fields.disputeStatus.stringValue, 'resolved');
});

test('Career Passport dispute uphold preserves verified evidence and reject records the rejection', async () => {
  const calls = installMock({
    'users/admin-1': { role: 'super_admin' },
    'careerEvidence/e-uphold': {
      id: 'e-uphold', studentId: 'stu-1', status: 'verified', disputeStatus: 'open',
      sourceType: 'institution', sourceId: 'inst-1', lineageHash: 'seed'
    }
  });
  const upheld = await backend.executeTrustedProfileMutation({
    actorUid: 'admin-1', requestId: 'evidence-uphold-1', action: 'RESOLVE_CAREER_EVIDENCE_DISPUTE',
    payload: { evidenceId: 'e-uphold', outcome: 'uphold', resolution: 'Original verification remains supported by the authoritative evidence.' }
  });
  assert.equal(upheld.replayed, false);
  let commit = calls.filter(c => c.url.includes(':commit')).at(-1);
  assert.ok(commit);
  let body = JSON.parse(String(commit?.init?.body));
  let fields = body.writes.find((w: any) => w.update.name.endsWith('/careerEvidence/e-uphold')).update.fields;
  assert.equal(fields.status.stringValue, 'verified');
  assert.equal(fields.disputeStatus.stringValue, 'resolved');

  const rejectCalls = installMock({
    'users/admin-1': { role: 'super_admin' },
    'careerEvidence/e-reject': {
      id: 'e-reject', studentId: 'stu-1', status: 'verified', disputeStatus: 'open',
      sourceType: 'institution', sourceId: 'inst-1', lineageHash: 'seed'
    }
  });
  const rejected = await backend.executeTrustedProfileMutation({
    actorUid: 'admin-1', requestId: 'evidence-reject-1', action: 'RESOLVE_CAREER_EVIDENCE_DISPUTE',
    payload: { evidenceId: 'e-reject', outcome: 'reject', resolution: 'The disputed claim cannot be supported by the authoritative record.' }
  });
  assert.equal(rejected.replayed, false);
  commit = rejectCalls.filter(c => c.url.includes(':commit')).at(-1);
  assert.ok(commit);
  body = JSON.parse(String(commit?.init?.body));
  fields = body.writes.find((w: any) => w.update.name.endsWith('/careerEvidence/e-reject')).update.fields;
  assert.equal(fields.status.stringValue, 'rejected');
  assert.equal(fields.disputeStatus.stringValue, 'resolved');
  assert.equal(fields.rejectionReason.stringValue, 'The disputed claim cannot be supported by the authoritative record.');
});


test('Career Passport expiry cannot be forced before expiry time', async () => {
  installMock({
    'users/admin-1': { role: 'super_admin' },
    'institutions/inst-1': { id: 'inst-1', empanelmentStatus: 'empanelled' },
    'careerEvidence/e-3': {
      id: 'e-3', studentId: 'stu-1', status: 'verified',
      sourceType: 'institution', sourceId: 'inst-1',
      expiresAt: new Date(Date.now() + 86400000).toISOString(), lineageHash: 'seed'
    }
  });
  await assert.rejects(() => backend.executeTrustedProfileMutation({
    actorUid: 'admin-1', requestId: 'evidence-expiry-3', action: 'REVIEW_CAREER_EVIDENCE',
    payload: { evidenceId: 'e-3', status: 'expired' }
  }), /cannot be expired/);
});


test('joined outcome creates an idempotent five-percent success fee', async () => {
  const calls = installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'opportunities/opp-fee': { id: 'opp-fee', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1', campaignId: 'camp-1', stage: 'accepted', employerName: 'Employer', salaryLPA: 10 },
    'campaigns/camp-1': { id: 'camp-1', funnel: {} },
    'students/stu-1': { placementStatus: 'in_process' },
  });
  await backend.executeRecruitmentTransition({
    actorUid: 'emp-1', requestId: 'joined-fee-1', action: 'ADVANCE_CANDIDATE_STAGE',
    payload: { opportunityId: 'opp-fee', nextStage: 'joined' },
  });
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const fee = body.writes.find((w: any) => w.update.name.includes('/successFees/'));
  assert.ok(fee);
  assert.equal(fee.update.fields.feeRateBps.integerValue, '500');
  assert.equal(fee.update.fields.feeAmountMinor.integerValue, '50000');
});

test('candidate projection exposes only current verified evidence and excludes expired or pending evidence', async () => {
  const calls = installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'campaigns/camp-evidence': { employerId: 'emp-1', requirement: { role: 'Analyst' } },
    'students/stu-evidence': {
      name: 'Candidate',
      institutionId: 'inst-1',
      campaignConsents: {
        'camp-evidence': {
          status: 'approved',
          employerId: 'emp-1',
          updatedAt: 'consent-evidence-v1',
          skillBenchmarksShared: true,
          academicDataShared: false,
          projectReposShared: false,
          contactInfoShared: false,
        },
      },
      evidenceIds: ['ev-current', 'ev-expired', 'ev-pending'],
    },
    'careerEvidence/ev-current': {
      id: 'ev-current', studentId: 'stu-evidence', claimType: 'skill',
      claimKey: 'sql', claimValue: 'Advanced SQL', sourceType: 'institution',
      sourceId: 'inst-1', status: 'verified',
      reviewedAt: '2026-10-08T00:00:00.000Z',
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    },
    'careerEvidence/ev-expired': {
      id: 'ev-expired', studentId: 'stu-evidence', claimType: 'skill',
      claimKey: 'python', claimValue: 'Python', sourceType: 'institution',
      sourceId: 'inst-1', status: 'verified',
      reviewedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: new Date(Date.now() - 86400000).toISOString(),
    },
    'careerEvidence/ev-pending': {
      id: 'ev-pending', studentId: 'stu-evidence', claimType: 'skill',
      claimKey: 'javascript', claimValue: 'JavaScript', sourceType: 'student_submission',
      status: 'under_review',
    },
  });
  const result = await backend.provisionCandidateProjection({
    actorUid: 'emp-1', campaignId: 'camp-evidence', studentId: 'stu-evidence',
    requestId: 'projection-evidence-1',
  });
  assert.equal(result.replayed, false);
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const projectionWrite = body.writes.find((w: any) => w.update.name.includes('/candidateProfiles/'));
  assert.ok(projectionWrite);
  const fields = projectionWrite.update.fields;
  const verifiedEvidence = fields.verifiedEvidence.arrayValue.values.map((v: any) => v.mapValue.fields.id.stringValue);
  assert.deepEqual(verifiedEvidence, ['ev-current']);
  const verifiedSkills = fields.verifiedSkills.arrayValue.values.map((v: any) => v.mapValue.fields.evidenceId.stringValue);
  assert.deepEqual(verifiedSkills, ['ev-current']);
});


test('Razorpay webhook rejects a provider order that does not belong to the invoice', async () => {
  const calls = installMock({
    'invoices/inv-1': { id: 'inv-1', ownerUid: 'emp-1', providerOrderId: 'order-1', amountMinor: 450000, currency: 'INR', status: 'issued' },
  });
  await assert.rejects(() => backend.recordRazorpayWebhook({
    eventId: 'razorpay-event-order-mismatch', eventType: 'payment.captured', orderId: 'order-attacker',
    paymentId: 'pay-1', invoiceId: 'inv-1', status: 'captured', amountMinor: 450000, currency: 'INR',
  }), /does not match the invoice/);
  assert.equal(calls.filter(call => call.url.includes(':commit')).length, 0);
});

test('Razorpay webhook rejects amount and currency mismatches before recording payment', async () => {
  const calls = installMock({
    'invoices/inv-2': { id: 'inv-2', ownerUid: 'emp-1', providerOrderId: 'order-2', amountMinor: 450000, currency: 'INR', status: 'issued' },
  });
  await assert.rejects(() => backend.recordRazorpayWebhook({
    eventId: 'razorpay-event-amount-mismatch', eventType: 'payment.captured', orderId: 'order-2',
    paymentId: 'pay-2', invoiceId: 'inv-2', status: 'captured', amountMinor: 1, currency: 'INR',
  }), /amount does not match/);
  await assert.rejects(() => backend.recordRazorpayWebhook({
    eventId: 'razorpay-event-currency-mismatch', eventType: 'payment.captured', orderId: 'order-2',
    paymentId: 'pay-2', invoiceId: 'inv-2', status: 'captured', amountMinor: 450000, currency: 'USD',
  }), /currency does not match/);
  assert.equal(calls.filter(call => call.url.includes(':commit')).length, 0);
});

test('late payment failure cannot downgrade an already-paid invoice', async () => {
  const calls = installMock({
    'invoices/inv-3': { id: 'inv-3', ownerUid: 'emp-1', providerOrderId: 'order-3', amountMinor: 450000, currency: 'INR', status: 'paid' },
  });
  const result = await backend.recordRazorpayWebhook({
    eventId: 'razorpay-event-late-failure', eventType: 'payment.failed', orderId: 'order-3',
    paymentId: 'pay-3', invoiceId: 'inv-3', status: 'failed', amountMinor: 450000, currency: 'INR',
  });
  assert.equal(result.statusApplied, false);
  const commit = calls.find(call => call.url.includes(':commit'));
  assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  assert.equal(writes.some((write: any) => write.update?.name?.endsWith('/invoices/inv-3')), false);
  assert.equal(writes.some((write: any) => write.update?.name?.includes('/billingEvents/')), true);
});


test('commercial invoice reservation is deterministic and written before provider order creation', async () => {
  const calls = installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'campaigns/camp-pay': { employerId: 'emp-1' },
  });
  const result = await backend.reserveCommercialInvoice({
    actorUid: 'emp-1', requestId: 'payment-request-001', invoiceId: 'inv-payment-001', ownerUid: 'emp-1',
    amountMinor: 450000, currency: 'INR', description: 'Hiring campaign', campaignId: 'camp-pay',
  });
  assert.equal(result.replayed, false);
  assert.equal(result.status, 'creating_order');
  const commit = calls.find(call => call.url.includes(':commit'));
  assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const invoice = writes.find((write: any) => write.update?.name?.endsWith('/invoices/inv-payment-001'));
  assert.equal(invoice.update.fields.status.stringValue, 'creating_order');
  assert.equal(invoice.update.fields.requestId.stringValue, 'payment-request-001');
  assert.equal(invoice.update.fields.providerOrderId.stringValue, '');
});

test('commercial invoice reservation replay returns the existing provider order without another reservation', async () => {
  const calls = installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'campaigns/camp-pay': { employerId: 'emp-1' },
    'invoices/inv-payment-002': {
      id: 'inv-payment-002', ownerUid: 'emp-1', requestId: 'payment-request-002', amountMinor: 450000,
      currency: 'INR', description: 'Hiring campaign', campaignId: 'camp-pay', status: 'issued', providerOrderId: 'order-existing',
    },
  });
  const result = await backend.reserveCommercialInvoice({
    actorUid: 'emp-1', requestId: 'payment-request-002', invoiceId: 'inv-payment-002', ownerUid: 'emp-1',
    amountMinor: 450000, currency: 'INR', description: 'Hiring campaign', campaignId: 'camp-pay',
  });
  assert.equal(result.replayed, true);
  assert.equal(result.providerOrderId, 'order-existing');
  assert.equal(calls.filter(call => call.url.includes(':commit')).length, 0);
});

test('commercial invoice finalization binds exactly one provider order to its reservation', async () => {
  const calls = installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'invoices/inv-payment-003': {
      id: 'inv-payment-003', ownerUid: 'emp-1', requestId: 'payment-request-003', amountMinor: 450000,
      currency: 'INR', description: 'Hiring campaign', campaignId: 'camp-pay', status: 'creating_order', providerOrderId: '',
    },
  });
  const result = await backend.createCommercialInvoice({
    actorUid: 'emp-1', requestId: 'payment-request-003', invoiceId: 'inv-payment-003', ownerUid: 'emp-1',
    amountMinor: 450000, currency: 'INR', description: 'Hiring campaign', providerOrderId: 'order-new', campaignId: 'camp-pay',
  });
  assert.equal(result.replayed, false);
  const commit = calls.find(call => call.url.includes(':commit'));
  assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const invoice = writes.find((write: any) => write.update?.name?.endsWith('/invoices/inv-payment-003'));
  assert.equal(invoice.update.fields.providerOrderId.stringValue, 'order-new');
  assert.equal(invoice.update.fields.status.stringValue, 'issued');
  assert.ok(writes.some((write: any) => write.update?.name?.includes('/billingEvents/')));
});

test('commercial invoice reservation rejects reuse of an idempotency key with changed value', async () => {
  installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'campaigns/camp-pay': { employerId: 'emp-1' },
    'invoices/inv-payment-004': {
      id: 'inv-payment-004', ownerUid: 'emp-1', requestId: 'payment-request-004', amountMinor: 450000,
      currency: 'INR', campaignId: 'camp-pay', status: 'issued', providerOrderId: 'order-004',
    },
  });
  await assert.rejects(() => backend.reserveCommercialInvoice({
    actorUid: 'emp-1', requestId: 'payment-request-004', invoiceId: 'inv-payment-004', ownerUid: 'emp-1',
    amountMinor: 900000, currency: 'INR', description: 'Changed quote', campaignId: 'camp-pay',
  }), /idempotency key conflicts/);
});


test('Razorpay webhook resolves invoice by provider order ID when notes omit invoice ID', async () => {
  const calls = installMock({
    'invoices/inv-lookup': { id: 'inv-lookup', ownerUid: 'emp-1', providerOrderId: 'order-lookup', amountMinor: 450000, currency: 'INR', status: 'issued' },
  });
  const result = await backend.recordRazorpayWebhook({
    eventId: 'razorpay-event-order-lookup', eventType: 'payment.captured', orderId: 'order-lookup',
    paymentId: 'pay-lookup', status: 'captured', amountMinor: 450000, currency: 'INR',
  });
  assert.equal(result.statusApplied, true);
  assert.ok(calls.some(call => call.url.endsWith(':runQuery')));
  const commit = calls.find(call => call.url.includes(':commit'));
  assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const invoice = writes.find((write: any) => write.update?.name?.endsWith('/invoices/inv-lookup'));
  assert.equal(invoice.update.fields.status.stringValue, 'paid');
});


test('trusted Firestore writes use server credentials, not the end-user Firebase ID token', async () => {
  const calls = installMock({ 'users/emp-1': { role: 'employer' }, 'employers/emp-1': { verificationStatus: 'verified' } });
  await backend.executeRecruitmentTransition({
    actorUid: 'emp-1', firebaseIdToken: 'end-user-firebase-id-token', requestId: 'workload-token-001',
    action: 'CREATE_REQUIREMENT_CAMPAIGN',
    payload: { requirement: { id: 'req-token', employerId: 'emp-1' }, campaign: { id: 'camp-token', requirementId: 'req-token', employerId: 'emp-1' } },
  });
  const authorizationHeaders = calls.filter(call => call.init?.headers).map(call => (call.init?.headers as Record<string, string>).Authorization);
  assert.ok(authorizationHeaders.length > 0);
  assert.ok(authorizationHeaders.every(value => value === 'Bearer test-token'));
});


test('late payment failure cannot downgrade an authorized invoice', async () => {
  const calls = installMock({
    'invoices/inv-authorized': { id: 'inv-authorized', ownerUid: 'emp-1', providerOrderId: 'order-authorized', amountMinor: 450000, currency: 'INR', status: 'authorized' },
  });
  const result = await backend.recordRazorpayWebhook({
    eventId: 'razorpay-event-stale-failure', eventType: 'payment.failed', orderId: 'order-authorized',
    paymentId: 'pay-authorized', invoiceId: 'inv-authorized', status: 'failed', amountMinor: 450000, currency: 'INR',
  });
  assert.equal(result.statusApplied, false);
  const commit = calls.find(call => call.url.includes(':commit'));
  assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  assert.equal(writes.some((write: any) => write.update?.name?.endsWith('/invoices/inv-authorized')), false);
});

test('a subsequent payment authorization can recover a previously failed invoice', async () => {
  const calls = installMock({
    'invoices/inv-retry': { id: 'inv-retry', ownerUid: 'emp-1', providerOrderId: 'order-retry', amountMinor: 450000, currency: 'INR', status: 'payment_failed' },
  });
  const result = await backend.recordRazorpayWebhook({
    eventId: 'razorpay-event-retry-authorized', eventType: 'payment.authorized', orderId: 'order-retry',
    paymentId: 'pay-retry', invoiceId: 'inv-retry', status: 'authorized', amountMinor: 450000, currency: 'INR',
  });
  assert.equal(result.statusApplied, true);
  const commit = calls.find(call => call.url.includes(':commit'));
  assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const invoice = writes.find((write: any) => write.update?.name?.endsWith('/invoices/inv-retry'));
  assert.equal(invoice.update.fields.status.stringValue, 'authorized');
});


test('re-provisioning refreshes an existing candidate projection after consent scope changes', async () => {
  const calls = installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'campaigns/camp-refresh': { employerId: 'emp-1', requirement: { role: 'Analyst' } },
    'students/stu-refresh': {
      name: 'Candidate', institutionId: 'inst-1', program: 'B.Tech', email: 'candidate@example.com',
      campaignConsents: { 'camp-refresh': { status: 'approved', employerId: 'emp-1', updatedAt: 'consent-v2', academicDataShared: false, skillBenchmarksShared: false, projectReposShared: false, contactInfoShared: false } },
    },
    'candidateProfiles/11cc839f869488b9411d888e05565f91b9069ebe4c1ca727fbbcf9f589738f7e': { studentId: 'stu-refresh', employerId: 'emp-1', campaignId: 'camp-refresh', projectionVersion: 2 },
  });
  await backend.provisionCandidateProjection({ actorUid: 'emp-1', campaignId: 'camp-refresh', studentId: 'stu-refresh', requestId: 'projection-refresh-1' });
  const commit = calls.find(call => call.url.includes(':commit'));
  assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const projection = writes.find((write: any) => write.update?.name?.includes('/candidateProfiles/'));
  assert.ok(projection);
  assert.equal(projection.update.fields.consentUpdatedAt.stringValue, 'consent-v2');
  assert.equal(projection.update.fields.projectionVersion.integerValue, '3');
  assert.equal(projection.update.fields.email, undefined);
  assert.equal(projection.update.fields.program, undefined);
  assert.equal(projection.update.fields.verifiedEvidence.arrayValue.values.length, 0);
});

test('evidence claims are excluded unless their matching consent scope is enabled', async () => {
  const calls = installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'campaigns/camp-scope': { employerId: 'emp-1', requirement: { role: 'Analyst' } },
    'students/stu-scope': {
      name: 'Candidate', institutionId: 'inst-1', evidenceIds: ['ev-skill-hidden', 'ev-project-hidden'],
      campaignConsents: { 'camp-scope': { status: 'approved', employerId: 'emp-1', updatedAt: 'consent-scope-v1', academicDataShared: false, skillBenchmarksShared: false, projectReposShared: false, contactInfoShared: false } },
    },
    'careerEvidence/ev-skill-hidden': { id: 'ev-skill-hidden', studentId: 'stu-scope', claimType: 'skill', claimKey: 'sql', claimValue: 'Expert SQL', status: 'verified' },
    'careerEvidence/ev-project-hidden': { id: 'ev-project-hidden', studentId: 'stu-scope', claimType: 'project', claimKey: 'repo', claimValue: 'private-repo', status: 'verified' },
  });
  await backend.provisionCandidateProjection({ actorUid: 'emp-1', campaignId: 'camp-scope', studentId: 'stu-scope', requestId: 'projection-scope-1' });
  const commit = calls.find(call => call.url.includes(':commit'));
  assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const projection = writes.find((write: any) => write.update?.name?.includes('/candidateProfiles/'));
  assert.ok(projection);
  const fields = projection.update.fields;
  assert.equal(fields.verifiedEvidence.arrayValue.values.length, 0);
  assert.equal(fields.verifiedSkills, undefined);
  assert.equal(fields.projects, undefined);
  assert.equal(fields.institutionId, undefined);
  assert.equal(fields.institutionName, undefined);
});


test('candidate projection fails closed before fan-out when evidence references exceed the bounded read budget', async () => {
  const evidenceIds = Array.from({ length: 101 }, (_, index) => `ev-${index}`);
  const calls = installMock({
    'users/emp-cap': { role: 'employer' },
    'campaigns/camp-cap': { employerId: 'emp-cap', requirement: { role: 'Analyst' } },
    'students/stu-cap': {
      name: 'Candidate',
      campaignConsents: { 'camp-cap': { status: 'approved', employerId: 'emp-cap', updatedAt: 'consent-cap-v1' } },
      evidenceIds,
    },
  });
  await assert.rejects(
    () => backend.provisionCandidateProjection({ actorUid: 'emp-cap', campaignId: 'camp-cap', studentId: 'stu-cap', requestId: 'projection-cap-1' }),
    /safe projection limit \(100\)/,
  );
  assert.equal(calls.some(call => /documents\/careerEvidence\//.test(call.url)), false);
  assert.equal(calls.some(call => call.url.includes(':commit')), false);
});


test('verified evidence cannot rely on unregistered assessment providers or platform source labels', async () => {
  installMock({
    'users/admin-1': { role: 'super_admin' },
    'careerEvidence/e-provider': {
      id: 'e-provider', studentId: 'stu-1', status: 'under_review',
      sourceType: 'assessment_provider', sourceId: 'provider-1', lineageHash: 'seed',
    },
  });
  await assert.rejects(() => backend.executeTrustedProfileMutation({
    actorUid: 'admin-1', requestId: 'evidence-provider-deny', action: 'REVIEW_CAREER_EVIDENCE',
    payload: { evidenceId: 'e-provider', status: 'verified' },
  }), /registered institution or verified employer source/);
});

test('invalid evidence dispute outcomes are rejected instead of defaulting to rejection', async () => {
  installMock({
    'users/admin-1': { role: 'super_admin' },
    'careerEvidence/e-dispute': { id: 'e-dispute', studentId: 'stu-1', status: 'verified', disputeStatus: 'open', lineageHash: 'seed' },
  });
  await assert.rejects(() => backend.executeTrustedProfileMutation({
    actorUid: 'admin-1', requestId: 'evidence-dispute-invalid-outcome', action: 'RESOLVE_CAREER_EVIDENCE_DISPUTE',
    payload: { evidenceId: 'e-dispute', outcome: 'something-else', resolution: 'This is a valid length resolution note.' },
  }), /Invalid dispute resolution outcome/);
});

test('employer cannot advance an invited opportunity without explicit student consent', async () => {
  installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'opportunities/opp-no-consent': { id: 'opp-no-consent', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1', campaignId: 'camp-1', stage: 'invited', consentGranted: false },
  });
  await assert.rejects(() => backend.executeRecruitmentTransition({
    actorUid: 'emp-1', requestId: 'advance-without-consent', action: 'ADVANCE_CANDIDATE_STAGE',
    payload: { opportunityId: 'opp-no-consent', nextStage: 'assessment_pending' },
  }), /Candidate consent is required/);
});


test('employer verification updates private and curated public projections together', async () => {
  const calls = installMock({
    'users/admin-1': { role: 'super_admin' },
    'employers/employer-1': {
      id: 'employer-1', name: 'Employer', industry: 'Technology', headquarters: 'India',
      verificationStatus: 'pending', contactEmail: 'private@example.test', gstinOrCin: 'PRIVATE',
    },
  });
  await backend.executeTrustedProfileMutation({
    actorUid: 'admin-1', requestId: 'verify-employer-public-1', action: 'UPDATE_EMPLOYER_VERIFICATION',
    payload: { employerId: 'employer-1', status: 'verified' },
  });
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const publicWrite = body.writes.find((w: any) => w.update.name.endsWith('/publicEmployers/employer-1'));
  assert.ok(publicWrite);
  assert.equal(publicWrite.update.fields.verificationStatus.stringValue, 'verified');
  assert.equal(publicWrite.update.fields.contactEmail, undefined);
  assert.equal(publicWrite.update.fields.gstinOrCin, undefined);
});

test('institution empanelment updates the curated public projection without contact details', async () => {
  const calls = installMock({
    'users/admin-1': { role: 'super_admin' },
    'institutions/inst-1': {
      id: 'inst-1', name: 'Institution', code: 'AISHE-1', state: 'MP', city: 'Bhopal',
      type: 'Autonomous College', empanelmentStatus: 'pending_empanelment',
      placementOfficerEmail: 'private@example.test', placementOfficerPhone: '9999999999',
      specializations: ['Engineering'],
    },
  });
  await backend.executeTrustedProfileMutation({
    actorUid: 'admin-1', requestId: 'empanel-institution-public-1', action: 'UPDATE_INSTITUTION_EMPANELMENT',
    payload: { institutionId: 'inst-1', status: 'empanelled' },
  });
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const publicWrite = body.writes.find((w: any) => w.update.name.endsWith('/publicInstitutions/inst-1'));
  assert.ok(publicWrite);
  assert.equal(publicWrite.update.fields.empanelmentStatus.stringValue, 'empanelled');
  assert.equal(publicWrite.update.fields.placementOfficerEmail, undefined);
  assert.equal(publicWrite.update.fields.placementOfficerPhone, undefined);
  assert.equal(publicWrite.update.fields.accreditation, undefined);
  assert.equal(publicWrite.update.fields.specializations, undefined);
});

test('unverified employer cannot create a recruitment campaign', async () => {
  installMock({ 'users/emp-1': { role: 'employer' }, 'employers/emp-1': { verificationStatus: 'pending' } });
    'employers/emp-1': { verificationStatus: 'verified' },
  await assert.rejects(() => backend.executeRecruitmentTransition({
    actorUid: 'emp-1', requestId: 'campaign-unverified-1', action: 'CREATE_REQUIREMENT_CAMPAIGN',
    payload: { requirement: { id: 'req-1', employerId: 'emp-1', title: 'Analyst' }, campaign: { id: 'camp-1', requirementId: 'req-1', employerId: 'emp-1', title: 'Analyst', targetedInstitutionIds: [] } },
  }), /Employer verification is required/);
});

test('student can decline an invitation without granting employer data consent', async () => {
  const calls = installMock({
    'users/stu-1': { role: 'student' },
    'opportunities/opp-decline': { id: 'opp-decline', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1', campaignId: 'camp-1', stage: 'invited', consentGranted: false },
    'campaigns/camp-1': { id: 'camp-1', targetedInstitutionIds: ['inst-1'], employerId: 'emp-1', funnel: {} },
    'students/stu-1': { institutionId: 'inst-1' },
  });
  await backend.executeRecruitmentTransition({ actorUid: 'stu-1', requestId: 'decline-without-consent-1', action: 'ADVANCE_CANDIDATE_STAGE', payload: { opportunityId: 'opp-decline', nextStage: 'declined' } });
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const opportunity = body.writes.find((w: any) => w.update.name.endsWith('/opportunities/opp-decline'));
  assert.equal(opportunity.update.fields.consentGranted.booleanValue, false);
  assert.equal(opportunity.update.fields.stage.stringValue, 'declined');
});
