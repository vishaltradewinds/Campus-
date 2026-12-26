import test from 'node:test';
import assert from 'node:assert/strict';

process.env.FIREBASE_PROJECT_ID = 'nexustalent-test';
process.env.GOOGLE_OAUTH_ACCESS_TOKEN = 'test-token';
const backend = await import('../server/trustedBackend');
type Doc = Record<string, any>;
const firestoreValue = (value: any): any => value === null ? { nullValue: 'NULL_VALUE' } : typeof value === 'string' ? { stringValue: value } : typeof value === 'boolean' ? { booleanValue: value } : typeof value === 'number' ? { integerValue: String(value) } : Array.isArray(value) ? { arrayValue: { values: value.map(firestoreValue) } } : { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, firestoreValue(v)])) } };
const firestoreDoc = (path: string, data: Doc) => ({ name: `projects/nexustalent-test/databases/(default)/documents/${path}`, fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, firestoreValue(v)])) });
function installMock(docs: Record<string, Doc | null>) {
  const seededDocs: Record<string, Doc | null> = docs;
  for (const [path, value] of Object.entries(docs)) {
    if (!path.startsWith('users/') || !value) continue;
    const uid = path.slice('users/'.length);
    if (value.role === 'employer' && !Object.prototype.hasOwnProperty.call(seededDocs, `employers/${uid}`)) seededDocs[`employers/${uid}`] = { verificationStatus: 'verified' };
    if (value.role === 'institution' && !Object.prototype.hasOwnProperty.call(seededDocs, `institutions/${uid}`)) seededDocs[`institutions/${uid}`] = { empanelmentStatus: 'empanelled' };
  }
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  (globalThis as any).fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input); calls.push({ url, init });
    if (url.endsWith(':beginTransaction')) return new Response(JSON.stringify({ transaction: `tx-${calls.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.includes('identitytoolkit.googleapis.com') && url.endsWith('accounts:lookup')) {
      const body = JSON.parse(String(init?.body || '{}'));
      return new Response(JSON.stringify({ users: [{ localId: body.localId?.[0], customAttributes: JSON.stringify({ tenant: 'kept', role: 'student' }) }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.includes('identitytoolkit.googleapis.com') && url.endsWith('accounts:update')) return new Response(JSON.stringify({ localId: 'target-1' }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.includes(':commit')) return new Response(JSON.stringify({ commitTime: new Date().toISOString(), writeResults: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.includes(':rollback')) return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    const documentsMarker = 'documents/';
    const documentsStart = url.indexOf(documentsMarker);
    const transactionQuery = url.indexOf('?transaction=', documentsStart);
    if (documentsStart < 0 || transactionQuery < 0) return new Response('{}', { status: 404 });
    const key = decodeURIComponent(url.slice(documentsStart + documentsMarker.length, transactionQuery));
    const data = seededDocs[key];
    if (!data) return new Response(JSON.stringify({ error: { message: 'not found' } }), { status: 404 });
    return new Response(JSON.stringify(firestoreDoc(key, data)), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return calls;
}

test('CREATE_REQUIREMENT_CAMPAIGN commits requirement, campaign and audit atomically', async () => {
  const calls = installMock({ 'users/emp-1': { role: 'employer' }, 'employers/emp-1': { verificationStatus: 'verified', name: 'Test Employer' } });
  const result = await backend.executeRecruitmentTransition({ actorUid: 'emp-1', requestId: 'req-test-001', action: 'CREATE_REQUIREMENT_CAMPAIGN', payload: { requirement: { id: 'req-123456', employerId: 'emp-1', role: 'Analyst', vacancies: 2, education: ['Bachelors'], graduationYears: [2027], branches: ['Computer Science'], requiredSkills: ['Analysis'], experienceLevel: 'Entry', locations: ['Bhopal'], salaryMinLPA: 3, salaryMaxLPA: 5, joiningWindow: '2027', assessmentRequirements: ['Analytical reasoning'], selectionProcess: ['Assessment', 'Interview'], candidateProfileSummary: 'Entry-level analyst candidates' }, campaign: { id: 'camp-123456', requirementId: 'req-123456', employerId: 'emp-1', funnel: {}, targetedInstitutionIds: [] } } });
  assert.equal(result.replayed, false); assert.deepEqual(result.ids, ['req-123456', 'camp-123456']);
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit); const body = JSON.parse(String(commit?.init?.body)); assert.equal(body.writes.length, 3); assert.equal(body.writes.filter((w: any) => w.update.name.includes('/auditEvents/')).length, 1);
});

test('same requestId is replay-safe and performs no second commit', async () => {
  const crypto = await import('node:crypto'); const realId = crypto.createHash('sha256').update('replay-001:emp-1:CREATE_REQUIREMENT_CAMPAIGN').digest('hex');
  const requestFingerprint = crypto.createHash('sha256').update(JSON.stringify({ action: 'CREATE_REQUIREMENT_CAMPAIGN', payload: {} })).digest('hex');
  const calls = installMock({ [`auditEvents/${realId}`]: { actorUid: 'emp-1', action: 'CREATE_REQUIREMENT_CAMPAIGN', requestFingerprint, ids: ['req-1', 'camp-1'], immutable: true } });
  const result = await backend.executeRecruitmentTransition({ actorUid: 'emp-1', requestId: 'replay-001', action: 'CREATE_REQUIREMENT_CAMPAIGN', payload: {} });
  assert.equal(result.replayed, true); assert.equal(calls.filter(c => c.url.includes(':commit')).length, 0);
});

test('trusted profile mutation replay requires the original payload fingerprint', async () => {
  const crypto = await import('node:crypto');
  const requestId = 'mutation-replay-1';
  const action = 'UPDATE_GLOBAL_PRIVACY';
  const payload = { settings: { allowUnsolicitedPings: true } };
  const eventId = crypto.createHash('sha256').update(`${requestId}:stu-1:${action}`).digest('hex');
  const requestFingerprint = crypto.createHash('sha256').update(JSON.stringify({ action, payload })).digest('hex');
  const calls = installMock({ [`auditEvents/${eventId}`]: { actorUid: 'stu-1', action, requestFingerprint, immutable: true } });

  const replay = await backend.executeTrustedProfileMutation({ actorUid: 'stu-1', requestId, action, payload });
  assert.equal(replay.replayed, true);
  await assert.rejects(
    () => backend.executeTrustedProfileMutation({ actorUid: 'stu-1', requestId, action, payload: { settings: { allowUnsolicitedPings: false } } }),
    /requestId was already used/
  );
  assert.equal(calls.filter(call => call.url.includes(':commit')).length, 0);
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

test('AI demand parsing authorization permits employers only using the caller token', async () => {
  const employerCalls = installMock({ 'users/employer-ai': { role: 'employer' } });
  assert.deepEqual(await backend.authorizeEmployerDemandParsing('employer-ai', 'employer-firebase-token'), { authorized: true });
  assert.ok(employerCalls.some(call => (call.init?.headers as Record<string,string>)?.Authorization === 'Bearer employer-firebase-token'));
  assert.equal(employerCalls.filter(call => call.url.includes(':commit')).length, 0);
  installMock({ 'users/student-ai': { role: 'student' } });
  await assert.rejects(() => backend.authorizeEmployerDemandParsing('student-ai', 'student-firebase-token'), /Only an employer/);
  installMock({});
  await assert.rejects(() => backend.authorizeEmployerDemandParsing('missing-ai', 'missing-firebase-token'), /Only an employer/);
});

test('trusted backend denies legacy active role while identity claims are pending', async () => {
  installMock({ 'users/pending-employer-legacy': { role: 'employer', identityClaimsStatus: 'pending' } });
  await assert.rejects(
    () => backend.authorizeEmployerDemandParsing('pending-employer-legacy', 'pending-firebase-token'),
    /Only an employer/
  );
});

test('AI match context is sourced from campaign and consent-filtered student records', async () => {
  const calls = installMock({
    'users/emp-ai': { role: 'employer' },
    'campaigns/camp-ai': { employerId: 'emp-ai', requirement: { role: 'Analyst', requiredSkills: ['Excel'], salaryMinLPA: 4, internalNotes: 'never expose' } },
    'students/stu-ai': { name: 'Candidate Name', email: 'private@example.com', program: 'B.Com', branch: 'Finance', graduationYear: 2027, cgpa: 8.5, projects: [{ repo: 'private-repo' }], campaignConsents: { 'camp-ai': { status: 'approved', employerId: 'emp-ai', academicDataShared: true, skillBenchmarksShared: false, projectReposShared: false, contactInfoShared: false } } },
  });
  const result = await backend.getAuthorizedMatchInsightContext({ actorUid: 'emp-ai', campaignId: 'camp-ai', studentId: 'stu-ai' });
  assert.deepEqual(result.requirement, { role: 'Analyst', requiredSkills: ['Excel'], salaryMinLPA: 4 });
  assert.deepEqual(result.profile, { candidateType: 'unknown', program: 'B.Com', branch: 'Finance', graduationYear: 2027, cgpa: 8.5 });
  assert.equal(JSON.stringify(result).includes('private@example.com'), false);
  assert.equal(JSON.stringify(result).includes('private-repo'), false);
  assert.equal(JSON.stringify(result).includes('internalNotes'), false);
  assert.equal(calls.filter(call => call.url.includes(':commit')).length, 0);
});

test('AI match context rejects cross-employer campaign access', async () => {
  installMock({
    'users/emp-attacker': { role: 'employer' },
    'campaigns/camp-owned': { employerId: 'emp-victim', requirement: { role: 'Analyst' } },
    'students/stu-victim': { campaignConsents: { 'camp-owned': { status: 'approved', employerId: 'emp-victim' } } },
  });
  await assert.rejects(() => backend.getAuthorizedMatchInsightContext({ actorUid: 'emp-attacker', campaignId: 'camp-owned', studentId: 'stu-victim' }), /not authorized/);
});

test('AI match context rejects absent, revoked, or mismatched candidate consent', async () => {
  for (const consent of [undefined, { status: 'revoked', employerId: 'emp-ai' }, { status: 'approved', employerId: 'other-employer' }]) {
    installMock({
      'users/emp-ai': { role: 'employer' },
      'campaigns/camp-ai': { employerId: 'emp-ai', requirement: { role: 'Analyst' } },
      'students/stu-ai': { campaignConsents: consent ? { 'camp-ai': consent } : {} },
    });
    await assert.rejects(() => backend.getAuthorizedMatchInsightContext({ actorUid: 'emp-ai', campaignId: 'camp-ai', studentId: 'stu-ai' }), /consent/);
  }
});

test('candidate projection enforces consent and minimizes unapproved fields', async () => {
  const calls = installMock({
    'users/emp-1': { role: 'employer' },
    'campaigns/camp-1': { employerId: 'emp-1', requirement: { role: 'Analyst' } },
    'students/stu-1': { name: 'Candidate', institutionId: 'inst-1', email: 'candidate@example.com', program: 'B.Tech', branch: 'CSE', graduationYear: 2027, cgpa: 9.1, skills: [{ name: 'JS', category: 'technical', score: 90, badge: 'Gold' }], projects: [{ repo: 'secret-repo' }], campaignConsents: { 'camp-1': { status: 'approved', employerId: 'emp-1', academicDataShared: true, skillBenchmarksShared: true, projectReposShared: false, contactInfoShared: false } } },
  });
  const result = await backend.provisionCandidateProjection({ actorUid: 'emp-1', campaignId: 'camp-1', studentId: 'stu-1', requestId: 'projection-1' });
  assert.equal(result.replayed, false);
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit); const body = JSON.parse(String(commit?.init?.body)); const projectionWrite = body.writes.find((w: any) => w.update.name.includes('/candidateProfiles/')); assert.ok(projectionWrite);
  const fields = projectionWrite.update.fields; assert.ok(fields.program); assert.ok(fields.verifiedSkills); assert.equal(fields.projects, undefined); assert.equal(fields.email, undefined);
});

test('ADVANCE_CANDIDATE_STAGE counts a stage only once per opportunity', async () => {
  const calls = installMock({
    'users/stu-1': { role: 'student' },
    'opportunities/opp-1': { id: 'opp-1', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1', campaignId: 'camp-1', stage: 'offered', offerRecordId: 'offer-count-1', funnelCountedStages: {} },
    'offers/offer-count-1': { id: 'offer-count-1', opportunityId: 'opp-1', employerId: 'emp-1', studentId: 'stu-1', salaryLPA: 9, status: 'issued' },
    'campaigns/camp-1': { id: 'camp-1', employerId: 'emp-1', funnel: { offersMade: 1, offersAccepted: 0 }, requirement: {} },
    'students/stu-1': { placementStatus: 'in_process', campaignConsents: { 'camp-1': { status: 'approved', employerId: 'emp-1' } } },
  });
  const first = await backend.executeRecruitmentTransition({ actorUid: 'stu-1', requestId: 'stage-001', action: 'ADVANCE_CANDIDATE_STAGE', payload: { opportunityId: 'opp-1', nextStage: 'accepted' } });
  assert.equal(first.replayed, false);
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit); const body = JSON.parse(String(commit?.init?.body)); const campaignWrite = body.writes.find((w: any) => w.update.name.endsWith('/campaigns/camp-1')); assert.equal(campaignWrite.update.fields.funnel.mapValue.fields.offersAccepted.integerValue, '1');
  assert.equal(body.writes.find((w: any) => w.update.name.endsWith('/opportunities/opp-1')).update.fields.funnelCountedStages.mapValue.fields.accepted.booleanValue, true);
});


test('candidate stage transitions reject illegal jumps and require role-appropriate evidence', async () => {
  installMock({
    'users/emp-1': { role: 'employer' },
    'opportunities/opp-1': { id: 'opp-1', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1', campaignId: 'camp-1', stage: 'invited' },
    'campaigns/camp-1': { id: 'camp-1', employerId: 'emp-1', funnel: {} },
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
    'opportunities/opp-1': { id: 'opp-1', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1', campaignId: 'camp-1', stage: 'offered', offerRecordId: 'offer-accept-1' },
    'offers/offer-accept-1': { id: 'offer-accept-1', opportunityId: 'opp-1', employerId: 'emp-1', studentId: 'stu-1', salaryLPA: 8, status: 'issued' },
    'campaigns/camp-1': { id: 'camp-1', employerId: 'emp-1', funnel: {} },
    'students/stu-1': { placementStatus: 'in_process', campaignConsents: { 'camp-1': { status: 'approved', employerId: 'emp-1' } } },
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


test('every published assessment rubric defines five observable scoring anchors per criterion', async () => {
  const catalog = await import('../src/lib/assessmentRubrics.js');
  for (const templateId of Object.keys(catalog.ASSESSMENT_RUBRICS)) {
    const rubric = catalog.getAssessmentRubric(templateId);
    assert.equal(rubric.version, '1.1.0');
    for (const criterion of rubric.criteria) {
      for (const score of [1, 2, 3, 4, 5] as const) {
        assert.equal(typeof criterion.anchors[score], 'string');
        assert.ok(criterion.anchors[score].trim().length >= 20, `${templateId}/${criterion.id} is missing score ${score} anchor`);
      }
    }
  }
});

test('canonical recruitment transition matrix accepts every permitted edge', async () => {
  const cases = [
    ['invited','assessment_pending','emp-1', { nextStage: 'assessment_pending' }],
    ['assessment_pending','assessment_completed','stu-1', { nextStage: 'assessment_completed', meta: { assessmentResponse: 'I would validate the requirements, identify constraints, propose a measurable solution, test the result, and document the evidence and trade-offs.', assessmentTemplateId: 'eng-mech' } }],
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
    const calls = installMock({
      [`users/${actorUid}`]: { role: actorUid.startsWith('stu-') ? 'student' : 'employer' },
      ...(actorUid.startsWith('stu-') ? {} : { 'employers/emp-1': { verificationStatus: 'verified' } }),
      'opportunities/opp-matrix': {
        id: 'opp-matrix', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1',
        campaignId: 'camp-1', stage: from,
        ...(from === 'assessment_completed' ? { assessmentStatus: 'reviewed', assessmentReviewDecision: 'pass' } : {}),
        consentedAt: '2026-12-21T12:00:00.000Z',
        ...(['accepted','joined'].includes(payload.nextStage) ? { offerRecordId: 'offer-matrix' } : {}),
      },
      'campaigns/camp-1': { id: 'camp-1', employerId: 'emp-1', funnel: {} },
      'students/stu-1': { campaignConsents: { 'camp-1': { status: 'approved', employerId: 'emp-1' } } },
      ...(['accepted','joined'].includes(payload.nextStage) ? {
        ...(payload.nextStage === 'joined' ? { 'students/stu-1': { placementStatus: 'in_process', campaignConsents: { 'camp-1': { status: 'approved', employerId: 'emp-1' } } } } : {}),
        'offers/offer-matrix': { id: 'offer-matrix', opportunityId: 'opp-matrix', employerId: 'emp-1', studentId: 'stu-1', salaryLPA: 8, status: payload.nextStage === 'joined' ? 'accepted' : 'issued' },
      } : {}),
    });
    await assert.doesNotReject(() => backend.executeRecruitmentTransition({
      actorUid, requestId: `matrix-${i.toString().padStart(2, '0')}`, action: 'ADVANCE_CANDIDATE_STAGE', payload: { opportunityId: 'opp-matrix', ...payload },
    }));
    if (payload.nextStage === 'assessment_completed') {
      const commit = calls.find(call => call.url.includes(':commit')); assert.ok(commit);
      const writes = JSON.parse(String(commit?.init?.body)).writes;
      const submission = writes.find((write: any) => String(write.update?.name || '').includes('/assessmentSubmissions/'));
      const snapshot = submission?.update?.fields?.rubricSnapshot?.mapValue?.fields;
      assert.equal(snapshot?.version?.stringValue, '1.1.0');
      assert.equal(snapshot?.criteria?.arrayValue?.values?.length, 3);
    }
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
  const calls = installMock({ 'users/stu-2': { role: 'student' } });
  await backend.executeTrustedProfileMutation({
    actorUid: 'stu-2', requestId: 'register-stu-2', action: 'REGISTER_INDEPENDENT_CANDIDATE',
    payload: { candidateData: { id: 'attacker-id', name: 'Candidate', email: 'candidate@example.com', program: 'B.Tech', branch: 'CSE', independentCredentials: { collegeName: 'College', state: 'MP', city: 'Indore', degree: 'B.Tech', branch: 'CSE', graduationYear: 2027, cgpa: 8.5 }, platformVerificationStatus: 'verified' } }
  });
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const studentWrite = body.writes.find((w: any) => w.update.name.endsWith('/students/stu-2'));
  assert.equal(studentWrite.update.fields.platformVerificationStatus.stringValue, 'pending');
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
    'opportunities/opp-fee': { id: 'opp-fee', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1', campaignId: 'camp-1', consentedAt: '2026-12-21T12:00:00.000Z', stage: 'accepted', employerName: 'Employer', salaryLPA: 7, offerRecordId: 'offer-fee' },
    'offers/offer-fee': { id: 'offer-fee', opportunityId: 'opp-fee', employerId: 'emp-1', studentId: 'stu-1', salaryLPA: 10, status: 'accepted' },
    'campaigns/camp-1': { id: 'camp-1', employerId: 'emp-1', funnel: {} },
    'students/stu-1': { placementStatus: 'in_process', campaignConsents: { 'camp-1': { status: 'approved', employerId: 'emp-1' } } },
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
  assert.equal(fee.update.fields.firstYearCompensationMinor.integerValue, '100000000');
  assert.equal(fee.update.fields.feeAmountMinor.integerValue, '5000000');
  assert.equal(fee.update.fields.joinedAt.stringValue.length > 0, true);
  const placedStudent = body.writes.find((w: any) => w.update.name.endsWith('/students/stu-1'));
  assert.equal(placedStudent.update.fields.placedSalaryLPA.integerValue, '10');
});


test('joining fails closed without a matching accepted offer and does not create a success fee', async () => {
  installMock({
    'users/emp-1': { role: 'employer' },
    'opportunities/opp-no-offer': { id: 'opp-no-offer', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1', campaignId: 'camp-1', consentedAt: '2026-12-21T12:00:00.000Z', stage: 'accepted', offerRecordId: 'offer-not-accepted' },
    'offers/offer-not-accepted': { id: 'offer-not-accepted', opportunityId: 'opp-no-offer', employerId: 'emp-1', studentId: 'stu-1', salaryLPA: 10, status: 'issued' },
    'campaigns/camp-1': { id: 'camp-1', employerId: 'emp-1', funnel: {} },
    'students/stu-1': { placementStatus: 'in_process', campaignConsents: { 'camp-1': { status: 'approved', employerId: 'emp-1' } } },
  });
  await assert.rejects(() => backend.executeRecruitmentTransition({
    actorUid: 'emp-1', requestId: 'joined-no-acceptance', action: 'ADVANCE_CANDIDATE_STAGE',
    payload: { opportunityId: 'opp-no-offer', nextStage: 'joined' },
  }), /matching accepted offer/);
});


test('joining fails closed when a legacy success fee does not match the accepted offer', async () => {
  installMock({
    'users/emp-1': { role: 'employer' },
    'opportunities/opp-legacy-fee': { id: 'opp-legacy-fee', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1', campaignId: 'camp-1', consentedAt: '2026-12-21T12:00:00.000Z', stage: 'accepted', offerRecordId: 'offer-legacy-fee' },
    'offers/offer-legacy-fee': { id: 'offer-legacy-fee', opportunityId: 'opp-legacy-fee', employerId: 'emp-1', studentId: 'stu-1', salaryLPA: 10, status: 'accepted' },
    'successFees/be13b4a9d27f720422d0731831e078cf0b10c5d70e1f35519fcc963c8d827fa8': { id: 'legacy-fee-id', compensationMinor: 1000000, feeRateBps: 500, feeAmountMinor: 50000, currency: 'INR' },
    'campaigns/camp-1': { id: 'camp-1', employerId: 'emp-1', funnel: {} },
    'students/stu-1': { placementStatus: 'in_process', campaignConsents: { 'camp-1': { status: 'approved', employerId: 'emp-1' } } },
  });
  await assert.rejects(() => backend.executeRecruitmentTransition({
    actorUid: 'emp-1', requestId: 'joined-legacy-fee', action: 'ADVANCE_CANDIDATE_STAGE',
    payload: { opportunityId: 'opp-legacy-fee', nextStage: 'joined' },
  }), /finance reconciliation is required/);
});

test('candidate projection exposes only current verified evidence and excludes expired or pending evidence', async () => {
  const calls = installMock({
    'users/emp-1': { role: 'employer' },
    'campaigns/camp-evidence': { employerId: 'emp-1', requirement: { role: 'Analyst' } },
    'students/stu-evidence': {
      name: 'Candidate',
      institutionId: 'inst-1',
      campaignConsents: {
        'camp-evidence': {
          status: 'approved',
          employerId: 'emp-1',
          skillBenchmarksShared: true,
          academicDataShared: false,
          projectReposShared: false,
          contactInfoShared: false,
        },
      },
      evidenceIds: ['ev-current', 'ev-expired', 'ev-pending', 'ev-education'],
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
    'careerEvidence/ev-education': {
      id: 'ev-education', studentId: 'stu-evidence', claimType: 'education',
      claimKey: 'degree', claimValue: 'Unshared degree record', sourceType: 'institution',
      status: 'verified', reviewedAt: '2026-10-08T00:00:00.000Z',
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


test('candidate projection excludes all evidence when skill consent is disabled and scrubs stale shared fields', async () => {
  const crypto = await import('node:crypto');
  const projectionId = crypto.createHash('sha256').update('emp-scope:camp-scope:stu-scope').digest('hex');
  const calls = installMock({
    [`candidateProfiles/${projectionId}`]: { studentId: 'stu-scope', employerId: 'emp-scope', campaignId: 'camp-scope', email: 'stale-private@example.com', verifiedEvidence: [{ id: 'old-education' }] },
    'users/emp-scope': { role: 'employer' },
    'campaigns/camp-scope': { employerId: 'emp-scope', requirement: { role: 'Analyst' } },
    'students/stu-scope': {
      name: 'Candidate',
      campaignConsents: {
        'camp-scope': {
          status: 'approved',
          employerId: 'emp-scope',
          skillBenchmarksShared: false,
          academicDataShared: false,
          projectReposShared: false,
          contactInfoShared: false,
        },
      },
      evidenceIds: ['ev-scope-skill', 'ev-scope-education'],
    },
    'careerEvidence/ev-scope-skill': {
      id: 'ev-scope-skill', studentId: 'stu-scope', claimType: 'skill',
      claimKey: 'sql', claimValue: 'Advanced SQL', sourceType: 'institution',
      status: 'verified', reviewedAt: '2026-10-08T00:00:00.000Z',
    },
    'careerEvidence/ev-scope-education': {
      id: 'ev-scope-education', studentId: 'stu-scope', claimType: 'education',
      claimKey: 'degree', claimValue: 'Private degree detail', sourceType: 'institution',
      status: 'verified', reviewedAt: '2026-10-08T00:00:00.000Z',
    },
  });
  await backend.provisionCandidateProjection({
    actorUid: 'emp-scope', campaignId: 'camp-scope', studentId: 'stu-scope',
    requestId: 'projection-scope-001',
  });
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const projectionWrite = body.writes.find((w: any) => w.update.name.includes('/candidateProfiles/'));
  assert.ok(projectionWrite);
  const fields = projectionWrite.update.fields;
  assert.equal(fields.verifiedEvidence, undefined);
  assert.equal(fields.verifiedSkills, undefined);
  assert.equal(fields.email, undefined);
  assert.ok(body.writes.some((w: any) => w.update?.name?.endsWith(`/candidateProfiles/${projectionId}`)), 'existing projection must be replaced to scrub stale consented fields');
});

test('consent decisions reject string and other non-boolean values', async () => {
  installMock({ 'users/stu-consent': { role: 'student' } });
  await assert.rejects(() => backend.executeRecruitmentTransition({
    actorUid: 'stu-consent', requestId: 'consent-submit-001', action: 'SUBMIT_CONSENT',
    payload: { opportunityId: 'opp-1', consented: 'false' },
  }), /explicit boolean/);

  installMock({ 'users/stu-consent': { role: 'student' } });
  await assert.rejects(() => backend.executeRecruitmentTransition({
    actorUid: 'stu-consent', requestId: 'consent-scope-001', action: 'UPDATE_CONSENT_SCOPE',
    payload: { campaignId: 'camp-1', scopeKey: 'contactInfoShared', value: 'false' },
  }), /explicit boolean/);

  installMock({ 'users/stu-consent': { role: 'student' } });
  await assert.rejects(() => backend.executeRecruitmentTransition({
    actorUid: 'stu-consent', requestId: 'consent-global-001', action: 'GLOBAL_CONSENT',
    payload: { campaignIds: ['camp-1'], approved: 'false' },
  }), /explicit boolean/);
});

test('commercial order reservation is persisted before any provider order can be created', async () => {
  const calls = installMock({
    'users/emp-pay': { role: 'employer' },
    'campaigns/camp-pay': { employerId: 'emp-pay', targetedInstitutionIds: ['inst-1', 'inst-2'], requirement: { role: 'Hiring campaign', vacancies: 30 } },
  });
  const input = { actorUid: 'emp-pay', requestId: 'payment-request-001', invoiceId: 'inv-payment-001', ownerUid: 'emp-pay', amountMinor: 450000, currency: 'INR', description: 'Hiring campaign', campaignId: 'camp-pay' };
  const result = await backend.reserveCommercialOrder(input);
  assert.equal(result.status, 'reserved');
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const reservation = body.writes.find((w: any) => w.update.name.includes('/commercialOrderRequests/'));
  assert.ok(reservation);
  assert.equal(reservation.update.fields.status.stringValue, 'creating');
  assert.equal(body.writes.some((w: any) => w.update.name.includes('/invoices/')), false);
});

test('commercial order request replay returns existing order and rejects changed payload', async () => {
  const { createHash } = await import('node:crypto');
  const requestHash = createHash('sha256').update(JSON.stringify({ ownerUid: 'emp-pay', amountMinor: 450000, currency: 'INR', description: 'Hiring campaign', campaignId: 'camp-pay' })).digest('hex');
  const id = createHash('sha256').update('emp-pay:payment-request-002:RAZORPAY_ORDER').digest('hex');
  const calls = installMock({
    'users/emp-pay': { role: 'employer' },
    'campaigns/camp-pay': { employerId: 'emp-pay', targetedInstitutionIds: ['inst-1', 'inst-2'], requirement: { role: 'Hiring campaign', vacancies: 30 } },
    [`commercialOrderRequests/${id}`]: { requestHash, invoiceId: 'inv-existing', status: 'created', providerOrderId: 'order-existing' },
  });
  const input = { actorUid: 'emp-pay', requestId: 'payment-request-002', invoiceId: 'inv-new-random', ownerUid: 'emp-pay', amountMinor: 450000, currency: 'INR', description: 'Hiring campaign', campaignId: 'camp-pay' };
  const replay = await backend.reserveCommercialOrder(input);
  assert.deepEqual(replay, { status: 'created', invoiceId: 'inv-existing', providerOrderId: 'order-existing' });
  assert.equal(calls.some(c => c.url.includes(':commit')), false);
  await assert.rejects(() => backend.reserveCommercialOrder({ ...input, amountMinor: 900000 }), /different commercial order/);
});

test('commercial order completion atomically writes invoice, request binding and order index', async () => {
  const { createHash } = await import('node:crypto');
  const requestHash = createHash('sha256').update(JSON.stringify({ ownerUid: 'emp-pay', amountMinor: 450000, currency: 'INR', description: 'Hiring campaign', campaignId: 'camp-pay' })).digest('hex');
  const id = createHash('sha256').update('emp-pay:payment-request-003:RAZORPAY_ORDER').digest('hex');
  const calls = installMock({
    'users/emp-pay': { role: 'employer' },
    'employers/emp-pay': { verificationStatus: 'verified' },
    'campaigns/camp-pay': { id: 'camp-pay', employerId: 'emp-pay' },
    [`commercialOrderRequests/${id}`]: { id, actorUid: 'emp-pay', ownerUid: 'emp-pay', requestId: 'payment-request-003', requestHash, invoiceId: 'inv-payment-003', amountMinor: 450000, currency: 'INR', description: 'Hiring campaign', campaignId: 'camp-pay', status: 'creating' },
  });
  const result = await backend.completeCommercialOrder({ actorUid: 'emp-pay', requestId: 'payment-request-003', invoiceId: 'inv-payment-003', ownerUid: 'emp-pay', amountMinor: 450000, currency: 'INR', description: 'Hiring campaign', campaignId: 'camp-pay', providerOrderId: 'order-payment-003' });
  assert.equal(result.replayed, false);
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  assert.ok(body.writes.some((w: any) => w.update.name.endsWith('/invoices/inv-payment-003')));
  assert.ok(body.writes.some((w: any) => w.update.name.includes('/razorpayOrderIndex/')));
  const request = body.writes.find((w: any) => w.update.name.endsWith(`/commercialOrderRequests/${id}`));
  assert.equal(request.update.fields.status.stringValue, 'created');
  assert.equal(request.update.fields.providerOrderId.stringValue, 'order-payment-003');
});

test('Razorpay webhook only updates an invoice when order, amount and currency match', async () => {
  const { createHash } = await import('node:crypto');
  const indexId = createHash('sha256').update('order-valid-1').digest('hex');
  const calls = installMock({
    [`razorpayOrderIndex/${indexId}`]: { providerOrderId: 'order-valid-1', invoiceId: 'inv-valid-1' },
    'invoices/inv-valid-1': { id: 'inv-valid-1', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: 'order-valid-1', amountMinor: 450000, currency: 'INR', status: 'issued', campaignId: 'camp-pay' },
    'campaignCharges/inv-valid-1': { id: 'inv-valid-1', status: 'pending' },
  });
  const result = await backend.recordRazorpayWebhook({ eventId: 'evt-valid-001', eventType: 'payment.captured', orderId: 'order-valid-1', paymentId: 'pay-valid-1', status: 'captured', amountMinor: 450000, currency: 'INR' });
  assert.deepEqual(result, { replayed: false, quarantined: false });
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const invoice = body.writes.find((w: any) => w.update.name.endsWith('/invoices/inv-valid-1'));
  assert.equal(invoice.update.fields.status.stringValue, 'paid');
});

test('Razorpay webhook mismatch is quarantined without changing invoice status', async () => {
  const { createHash } = await import('node:crypto');
  const indexId = createHash('sha256').update('order-valid-2').digest('hex');
  const calls = installMock({
    [`razorpayOrderIndex/${indexId}`]: { providerOrderId: 'order-valid-2', invoiceId: 'inv-valid-2' },
    'invoices/inv-valid-2': { id: 'inv-valid-2', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: 'order-valid-2', amountMinor: 450000, currency: 'INR', status: 'issued' },
  });
  const result = await backend.recordRazorpayWebhook({ eventId: 'evt-mismatch-001', eventType: 'payment.captured', orderId: 'order-valid-2', paymentId: 'pay-mismatch-1', invoiceId: 'inv-valid-2', status: 'captured', amountMinor: 1, currency: 'INR' });
  assert.deepEqual(result, { replayed: false, quarantined: true });
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  assert.equal(body.writes.some((w: any) => w.update.name.endsWith('/invoices/inv-valid-2')), false);
  const event = body.writes.find((w: any) => w.update.name.endsWith('/billingEvents/evt-mismatch-001'));
  assert.equal(event.update.fields.status.stringValue, 'quarantined_mismatch');
});


test('Razorpay webhook quarantines wrong order IDs and currency mismatches', async () => {
  const { createHash } = await import('node:crypto');
  const cases = [
    { eventId: 'evt-order-mismatch', orderId: 'order-attacker', amountMinor: 450000, currency: 'INR' },
    { eventId: 'evt-currency-mismatch', orderId: 'order-currency', amountMinor: 450000, currency: 'USD' },
  ];
  for (const item of cases) {
    const indexId = createHash('sha256').update(item.orderId).digest('hex');
    const calls = installMock({
      [`razorpayOrderIndex/${indexId}`]: { providerOrderId: item.orderId, invoiceId: 'inv-bound' },
      'invoices/inv-bound': { id: 'inv-bound', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: 'order-canonical', amountMinor: 450000, currency: 'INR', status: 'issued' },
    });
    const result = await backend.recordRazorpayWebhook({ eventId: item.eventId, eventType: 'payment.captured', orderId: item.orderId, status: 'captured', amountMinor: item.amountMinor, currency: item.currency });
    assert.deepEqual(result, { replayed: false, quarantined: true });
    const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
    const body = JSON.parse(String(commit?.init?.body));
    assert.equal(body.writes.some((w: any) => w.update.name.endsWith('/invoices/inv-bound')), false);
  }
});


test('delayed payment.authorized cannot downgrade a paid invoice or campaign charge', async () => {
  const { createHash } = await import('node:crypto');
  const orderId = 'order-stale-authorized';
  const indexId = createHash('sha256').update(orderId).digest('hex');
  const calls = installMock({
    [`razorpayOrderIndex/${indexId}`]: { providerOrderId: orderId, invoiceId: 'inv-stale-authorized' },
    'invoices/inv-stale-authorized': { id: 'inv-stale-authorized', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: orderId, amountMinor: 450000, currency: 'INR', status: 'paid', lastPaymentId: 'pay-captured', campaignId: 'camp-stale' },
    'campaignCharges/inv-stale-authorized': { id: 'inv-stale-authorized', status: 'paid' },
  });
  const result = await backend.recordRazorpayWebhook({ eventId: 'evt-stale-authorized', eventType: 'payment.authorized', orderId, paymentId: 'pay-captured', status: 'authorized', amountMinor: 450000, currency: 'INR' });
  assert.deepEqual(result, { replayed: false, quarantined: false });
  const body = JSON.parse(String(calls.find(c => c.url.includes(':commit'))?.init?.body));
  assert.equal(body.writes.some((w: any) => w.update.name.endsWith('/invoices/inv-stale-authorized')), false);
  assert.equal(body.writes.some((w: any) => w.update.name.endsWith('/campaignCharges/inv-stale-authorized')), false);
});

test('delayed payment.failed cannot downgrade a paid invoice', async () => {
  const { createHash } = await import('node:crypto');
  const orderId = 'order-stale-failed';
  const indexId = createHash('sha256').update(orderId).digest('hex');
  const calls = installMock({
    [`razorpayOrderIndex/${indexId}`]: { providerOrderId: orderId, invoiceId: 'inv-stale-failed' },
    'invoices/inv-stale-failed': { id: 'inv-stale-failed', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: orderId, amountMinor: 450000, currency: 'INR', status: 'paid' },
  });
  await backend.recordRazorpayWebhook({ eventId: 'evt-stale-failed', eventType: 'payment.failed', orderId, paymentId: 'pay-old-attempt', status: 'failed', amountMinor: 450000, currency: 'INR' });
  const body = JSON.parse(String(calls.find(c => c.url.includes(':commit'))?.init?.body));
  assert.equal(body.writes.some((w: any) => w.update.name.endsWith('/invoices/inv-stale-failed')), false);
});

test('late payment.captured cannot erase a completed refund', async () => {
  const { createHash } = await import('node:crypto');
  const orderId = 'order-late-capture-refunded';
  const indexId = createHash('sha256').update(orderId).digest('hex');
  const calls = installMock({
    [`razorpayOrderIndex/${indexId}`]: { providerOrderId: orderId, invoiceId: 'inv-late-capture-refunded' },
    'invoices/inv-late-capture-refunded': { id: 'inv-late-capture-refunded', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: orderId, amountMinor: 450000, currency: 'INR', status: 'refunded', refundedAmountMinor: 450000 },
  });
  await backend.recordRazorpayWebhook({ eventId: 'evt-late-capture-refunded', eventType: 'payment.captured', orderId, paymentId: 'pay-late-capture', status: 'captured', amountMinor: 450000, currency: 'INR' });
  const body = JSON.parse(String(calls.find(c => c.url.includes(':commit'))?.init?.body));
  assert.equal(body.writes.some((w: any) => w.update.name.endsWith('/invoices/inv-late-capture-refunded')), false);
});

test('unknown payment event is recorded without mutating invoice or campaign charge', async () => {
  const { createHash } = await import('node:crypto');
  const orderId = 'order-unknown-payment-event';
  const indexId = createHash('sha256').update(orderId).digest('hex');
  const calls = installMock({
    [`razorpayOrderIndex/${indexId}`]: { providerOrderId: orderId, invoiceId: 'inv-unknown-payment-event' },
    'invoices/inv-unknown-payment-event': { id: 'inv-unknown-payment-event', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: orderId, amountMinor: 450000, currency: 'INR', status: 'issued', campaignId: 'camp-unknown' },
    'campaignCharges/inv-unknown-payment-event': { id: 'inv-unknown-payment-event', status: 'pending' },
  });
  await backend.recordRazorpayWebhook({ eventId: 'evt-unknown-payment-event', eventType: 'payment.pending', orderId, paymentId: 'pay-pending', status: 'authorized', amountMinor: 450000, currency: 'INR' });
  const body = JSON.parse(String(calls.find(c => c.url.includes(':commit'))?.init?.body));
  assert.equal(body.writes.some((w: any) => w.update.name.endsWith('/invoices/inv-unknown-payment-event')), false);
  assert.equal(body.writes.some((w: any) => w.update.name.endsWith('/campaignCharges/inv-unknown-payment-event')), false);
});

test('verified refund webhook transitions a paid invoice to refunded', async () => {
  const { createHash } = await import('node:crypto');
  const indexId = createHash('sha256').update('order-refund-1').digest('hex');
  const calls = installMock({
    [`razorpayOrderIndex/${indexId}`]: { providerOrderId: 'order-refund-1', invoiceId: 'inv-refund-1' },
    'invoices/inv-refund-1': { id: 'inv-refund-1', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: 'order-refund-1', amountMinor: 450000, currency: 'INR', status: 'paid' },
  });
  const result = await backend.recordRazorpayWebhook({ eventId: 'evt-refund-001', eventType: 'refund.processed', orderId: 'order-refund-1', paymentId: 'pay-refund-1', refundId: 'rfnd-refund-1', refundAmountMinor: 450000, status: 'refunded', amountMinor: 450000, currency: 'INR' });
  assert.deepEqual(result, { replayed: false, quarantined: false });
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const invoice = body.writes.find((w: any) => w.update.name.endsWith('/invoices/inv-refund-1'));
  assert.equal(invoice.update.fields.status.stringValue, 'refunded');
});

test('partial Razorpay refunds accumulate without marking the invoice fully refunded early', async () => {
  const { createHash } = await import('node:crypto');
  const orderId = 'order-partial-refund';
  const indexId = createHash('sha256').update(orderId).digest('hex');
  const calls = installMock({
    [`razorpayOrderIndex/${indexId}`]: { providerOrderId: orderId, invoiceId: 'inv-partial-refund' },
    'invoices/inv-partial-refund': { id: 'inv-partial-refund', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: orderId, amountMinor: 450000, currency: 'INR', status: 'paid', refundedAmountMinor: 0 },
  });
  const result = await backend.recordRazorpayWebhook({ eventId: 'evt-partial-refund-001', eventType: 'refund.processed', orderId, paymentId: 'pay-partial-refund', refundId: 'rfnd-partial-1', refundAmountMinor: 100000, status: 'refunded', amountMinor: 450000, currency: 'INR' });
  assert.deepEqual(result, { replayed: false, quarantined: false });
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const invoice = body.writes.find((w: any) => w.update.name.endsWith('/invoices/inv-partial-refund'));
  assert.equal(invoice.update.fields.status.stringValue, 'partially_refunded');
  assert.equal(Number(invoice.update.fields.refundedAmountMinor.integerValue), 100000);
});

test('cumulative Razorpay refunds mark an invoice refunded only at its full amount', async () => {
  const { createHash } = await import('node:crypto');
  const orderId = 'order-cumulative-refund';
  const indexId = createHash('sha256').update(orderId).digest('hex');
  const calls = installMock({
    [`razorpayOrderIndex/${indexId}`]: { providerOrderId: orderId, invoiceId: 'inv-cumulative-refund' },
    'invoices/inv-cumulative-refund': { id: 'inv-cumulative-refund', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: orderId, amountMinor: 450000, currency: 'INR', status: 'partially_refunded', refundedAmountMinor: 100000 },
  });
  const result = await backend.recordRazorpayWebhook({ eventId: 'evt-cumulative-refund-002', eventType: 'refund.processed', orderId, paymentId: 'pay-cumulative-refund', refundId: 'rfnd-partial-2', refundAmountMinor: 350000, status: 'refunded', amountMinor: 450000, currency: 'INR' });
  assert.deepEqual(result, { replayed: false, quarantined: false });
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const invoice = body.writes.find((w: any) => w.update.name.endsWith('/invoices/inv-cumulative-refund'));
  assert.equal(invoice.update.fields.status.stringValue, 'refunded');
  assert.equal(Number(invoice.update.fields.refundedAmountMinor.integerValue), 450000);
});

test('failed Razorpay refund event does not change invoice payment status', async () => {
  const { createHash } = await import('node:crypto');
  const orderId = 'order-failed-refund';
  const indexId = createHash('sha256').update(orderId).digest('hex');
  const calls = installMock({
    [`razorpayOrderIndex/${indexId}`]: { providerOrderId: orderId, invoiceId: 'inv-failed-refund' },
    'invoices/inv-failed-refund': { id: 'inv-failed-refund', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: orderId, amountMinor: 450000, currency: 'INR', status: 'paid', refundedAmountMinor: 0 },
  });
  const result = await backend.recordRazorpayWebhook({ eventId: 'evt-failed-refund-003', eventType: 'refund.failed', orderId, paymentId: 'pay-failed-refund', refundId: 'rfnd-failed-1', refundAmountMinor: 100000, status: 'refund_failed', amountMinor: 450000, currency: 'INR' });
  assert.deepEqual(result, { replayed: false, quarantined: false });
  const commit = calls.find(c => c.url.includes(':commit')); assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  assert.equal(body.writes.some((w: any) => w.update.name.endsWith('/invoices/inv-failed-refund')), false);
});

test('Razorpay refund ID is idempotent across distinct webhook event IDs', async () => {
  const { createHash } = await import('node:crypto');
  const orderId = 'order-refund-dedupe';
  const refundId = 'rfnd-dedupe-1';
  const indexId = createHash('sha256').update(orderId).digest('hex');
  const refundIndexId = createHash('sha256').update(refundId).digest('hex');
  const calls = installMock({
    [`razorpayOrderIndex/${indexId}`]: { providerOrderId: orderId, invoiceId: 'inv-refund-dedupe' },
    [`razorpayRefundIndex/${refundIndexId}`]: { refundId, orderId, paymentId: 'pay-refund-dedupe', invoiceId: 'inv-refund-dedupe', refundAmountMinor: 100000 },
    'invoices/inv-refund-dedupe': { id: 'inv-refund-dedupe', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: orderId, amountMinor: 450000, currency: 'INR', status: 'partially_refunded', refundedAmountMinor: 100000 },
  });
  const result = await backend.recordRazorpayWebhook({ eventId: 'evt-refund-dedupe-second', eventType: 'refund.processed', orderId, paymentId: 'pay-refund-dedupe', refundId, refundAmountMinor: 100000, status: 'refunded', amountMinor: 450000, currency: 'INR' });
  assert.deepEqual(result, { replayed: true, quarantined: false });
  assert.equal(calls.filter(call => call.url.includes(':commit')).length, 0);
});

test('Razorpay refund ID reused with conflicting amount is quarantined without changing invoice', async () => {
  const { createHash } = await import('node:crypto');
  const orderId = 'order-refund-conflict';
  const refundId = 'rfnd-refund-conflict';
  const indexId = createHash('sha256').update(orderId).digest('hex');
  const refundIndexId = createHash('sha256').update(refundId).digest('hex');
  const calls = installMock({
    [`razorpayOrderIndex/${indexId}`]: { providerOrderId: orderId, invoiceId: 'inv-refund-conflict' },
    [`razorpayRefundIndex/${refundIndexId}`]: { refundId, orderId, paymentId: 'pay-refund-conflict', invoiceId: 'inv-refund-conflict', refundAmountMinor: 100000 },
    'invoices/inv-refund-conflict': { id: 'inv-refund-conflict', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: orderId, amountMinor: 450000, currency: 'INR', status: 'partially_refunded', refundedAmountMinor: 100000 },
  });
  const result = await backend.recordRazorpayWebhook({ eventId: 'evt-refund-conflict', eventType: 'refund.processed', orderId, paymentId: 'pay-refund-conflict', refundId, refundAmountMinor: 200000, status: 'refunded', amountMinor: 450000, currency: 'INR' });
  assert.deepEqual(result, { replayed: false, quarantined: true });
  const commit = calls.find(call => call.url.includes(':commit')); assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  assert.equal(writes.length, 1);
  assert.equal(writes[0].update.name.endsWith('/billingEvents/evt-refund-conflict'), true);
  assert.equal(writes[0].update.fields.status.stringValue, 'quarantined_mismatch');
});

test('concurrent duplicate Razorpay refund deliveries allow one commit and surface transaction abort for retry', async () => {
  const { createHash } = await import('node:crypto');
  const orderId = 'order-refund-concurrent';
  const refundId = 'rfnd-refund-concurrent';
  const indexId = createHash('sha256').update(orderId).digest('hex');
  const docs: Record<string, Doc> = {
    [`razorpayOrderIndex/${indexId}`]: { providerOrderId: orderId, invoiceId: 'inv-refund-concurrent' },
    'invoices/inv-refund-concurrent': { id: 'inv-refund-concurrent', ownerUid: 'emp-pay', provider: 'razorpay', providerOrderId: orderId, amountMinor: 450000, currency: 'INR', status: 'paid', refundedAmountMinor: 0 },
  };
  let commitCount = 0;
  let transactionSequence = 0;
  let releaseFirstCommit!: () => void;
  const secondCommitReached = new Promise<void>(resolve => { releaseFirstCommit = resolve; });
  (globalThis as any).fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith(':beginTransaction')) return new Response(JSON.stringify({ transaction: `concurrent-tx-${++transactionSequence}` }), { status: 200 });
    if (url.includes(':commit')) {
      commitCount += 1;
      if (commitCount === 1) {
        await secondCommitReached;
        return new Response(JSON.stringify({ commitTime: new Date().toISOString(), writeResults: [] }), { status: 200 });
      }
      releaseFirstCommit();
      return new Response(JSON.stringify({ error: { status: 'ABORTED', message: 'Concurrent transaction changed a document read by this transaction' } }), { status: 409 });
    }
    if (url.includes(':rollback')) return new Response('{}', { status: 200 });
    const documentsMarker = 'documents/';
    const documentsStart = url.indexOf(documentsMarker);
    const transactionQuery = url.indexOf('?transaction=', documentsStart);
    if (documentsStart < 0 || transactionQuery < 0) return new Response('{}', { status: 404 });
    const key = decodeURIComponent(url.slice(documentsStart + documentsMarker.length, transactionQuery));
    const data = docs[key];
    if (!data) return new Response(JSON.stringify({ error: { message: 'not found' } }), { status: 404 });
    return new Response(JSON.stringify(firestoreDoc(key, data)), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  const base = { eventType: 'refund.processed', orderId, paymentId: 'pay-refund-concurrent', refundId, refundAmountMinor: 100000, status: 'refunded', amountMinor: 450000, currency: 'INR' };
  const results = await Promise.allSettled([
    backend.recordRazorpayWebhook({ ...base, eventId: 'evt-refund-concurrent-a' }),
    backend.recordRazorpayWebhook({ ...base, eventId: 'evt-refund-concurrent-b' }),
  ]);
  assert.equal(commitCount, 2);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected').length, 1);
  const rejected = results.find(result => result.status === 'rejected') as PromiseRejectedResult;
  assert.match(String(rejected.reason), /Firestore trusted request failed \(409\)/);
});

test('Razorpay webhook event ID reuse with a conflicting payload is rejected', async () => {
  const { createHash } = await import('node:crypto');
  const payload = { amountMinor: 450000, currency: 'INR', eventType: 'payment.captured', invoiceId: '', orderId: 'order-event-reuse', paymentId: 'pay-original', refundAmountMinor: null, refundId: '', status: 'captured' };
  const fingerprint = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const calls = installMock({
    'billingEvents/evt-reused': { id: 'evt-reused', status: 'paid', payloadFingerprint: fingerprint },
  });
  await assert.rejects(
    () => backend.recordRazorpayWebhook({ eventId: 'evt-reused', eventType: 'payment.captured', orderId: 'order-event-reuse', paymentId: 'pay-changed', status: 'captured', amountMinor: 450000, currency: 'INR' }),
    /Webhook event identifier was reused with a conflicting or unverifiable payload/
  );
  assert.equal(calls.filter(call => call.url.includes(':commit')).length, 0);
});

test('commercial reconciliation proposal is super-admin only and records evidence hash', async () => {
 const { createHash } = await import('node:crypto');
 const requestId='payment-reconcile-001',reservationActorUid='employer-pay',invoiceId='inv-reconcile-001';
 const reservationId=createHash('sha256').update(`${reservationActorUid}:${requestId}:RAZORPAY_ORDER`).digest('hex');
 const evidence={providerOrderId:'order-reconcile-001',amountMinor:450000,currency:'INR',receipt:invoiceId.slice(0,40),notesInvoiceId:invoiceId,environment:'test' as const};
 const calls=installMock({'users/admin-proposer':{role:'super_admin'},[`commercialOrderRequests/${reservationId}`]:{actorUid:reservationActorUid,requestId,invoiceId,status:'creating',amountMinor:450000,currency:'INR'}});
 const result=await backend.proposeCommercialOrderReconciliation({actorUid:'admin-proposer',reservationActorUid,requestId,invoiceId,providerEvidence:evidence});
 assert.equal(result.status,'pending_approval');
 const commit=calls.find(c=>c.url.includes(':commit'));assert.ok(commit);const body=JSON.parse(String(commit?.init?.body));
 assert.equal(body.writes.some((w:any)=>w.update.name.includes('/commercialOrderReconciliations/')),true);
 assert.equal(body.writes.some((w:any)=>w.update.name.includes('/auditEvents/')),true);
 const unauthorized=installMock({'users/not-admin':{role:'employer'}});
 await assert.rejects(()=>backend.proposeCommercialOrderReconciliation({actorUid:'not-admin',reservationActorUid,requestId,invoiceId,providerEvidence:evidence}),/Super admin authorization/);
 assert.equal(unauthorized.some(c=>c.url.includes(':commit')),false);
});

test('commercial reconciliation approval requires a distinct super-admin and exact fresh provider evidence', async () => {
 const { createHash } = await import('node:crypto');
 const requestId='payment-reconcile-002',reservationActorUid='employer-pay',invoiceId='inv-reconcile-002';
 const reservationId=createHash('sha256').update(`${reservationActorUid}:${requestId}:RAZORPAY_ORDER`).digest('hex');
 const evidence={providerOrderId:'order-reconcile-002',amountMinor:450000,currency:'INR',receipt:invoiceId.slice(0,40),notesInvoiceId:invoiceId,environment:'test' as const};
 const proposalId=createHash('sha256').update(reservationId).digest('hex');
 const evidenceHash=createHash('sha256').update(JSON.stringify({...evidence,currency:evidence.currency.toUpperCase()})).digest('hex');
 const docs={
  'users/admin-approver':{role:'super_admin'},
  [`commercialOrderRequests/${reservationId}`]:{id:reservationId,actorUid:reservationActorUid,requestId,invoiceId,status:'creating',amountMinor:450000,currency:'INR',ownerUid:reservationActorUid,description:'Campaign',campaignId:'camp-pay'},
  [`commercialOrderReconciliations/${proposalId}`]:{id:proposalId,reservationId,reservationActorUid,actorUid:'admin-proposer',requestId,invoiceId,providerOrderId:evidence.providerOrderId,evidenceHash,status:'pending_approval'}
 };
 const calls=installMock(docs),result=await backend.approveCommercialOrderReconciliation({approverUid:'admin-approver',reservationActorUid,requestId,invoiceId,providerEvidence:evidence});
 assert.equal(result.replayed,false);const commit=calls.find(c=>c.url.includes(':commit'));assert.ok(commit);const body=JSON.parse(String(commit?.init?.body));
 assert.ok(body.writes.some((w:any)=>w.update.name.endsWith(`/invoices/${invoiceId}`)));
 assert.ok(body.writes.some((w:any)=>w.update.name.includes('/razorpayOrderIndex/')));
 assert.ok(body.writes.some((w:any)=>w.update.name.includes('/auditEvents/')));
 const selfCalls=installMock({...docs,'users/admin-proposer':{role:'super_admin'}});
 await assert.rejects(()=>backend.approveCommercialOrderReconciliation({approverUid:'admin-proposer',reservationActorUid,requestId,invoiceId,providerEvidence:evidence}),/different administrators/);
 assert.equal(selfCalls.some(c=>c.url.includes(':commit')),false);
 const mismatchCalls=installMock(docs);
 await assert.rejects(()=>backend.approveCommercialOrderReconciliation({approverUid:'admin-approver',reservationActorUid,requestId,invoiceId,providerEvidence:{...evidence,amountMinor:1}}),/does not match/);
 assert.equal(mismatchCalls.some(c=>c.url.includes(':commit')),false);
});


test('commercial reconciliation refuses a second candidate for the same reservation', async () => {
 const { createHash } = await import('node:crypto');
 const requestId='payment-reconcile-003',reservationActorUid='employer-pay',invoiceId='inv-reconcile-003';
 const reservationId=createHash('sha256').update(`${reservationActorUid}:${requestId}:RAZORPAY_ORDER`).digest('hex');
 const first={providerOrderId:'order-reconcile-first',amountMinor:450000,currency:'INR',receipt:invoiceId.slice(0,40),notesInvoiceId:invoiceId,environment:'test' as const};
 const proposalId=createHash('sha256').update(reservationId).digest('hex');
 const evidenceHash=createHash('sha256').update(JSON.stringify(first)).digest('hex');
 const calls=installMock({
  'users/admin-proposer':{role:'super_admin'},
  [`commercialOrderRequests/${reservationId}`]:{actorUid:reservationActorUid,requestId,invoiceId,status:'creating',amountMinor:450000,currency:'INR'},
  [`commercialOrderReconciliations/${proposalId}`]:{id:proposalId,reservationActorUid,invoiceId,providerOrderId:first.providerOrderId,evidenceHash,status:'pending_approval'}
 });
 await assert.rejects(()=>backend.proposeCommercialOrderReconciliation({
  actorUid:'admin-proposer',reservationActorUid,requestId,invoiceId,
  providerEvidence:{...first,providerOrderId:'order-reconcile-second'}
 }),/different reconciliation proposal already exists/);
 assert.equal(calls.some(c=>c.url.includes(':commit')),false);
});

test('approved commercial reconciliation replay is idempotent and performs no second write', async () => {
 const { createHash } = await import('node:crypto');
 const requestId='payment-reconcile-004',reservationActorUid='employer-pay',invoiceId='inv-reconcile-004';
 const reservationId=createHash('sha256').update(`${reservationActorUid}:${requestId}:RAZORPAY_ORDER`).digest('hex');
 const evidence={providerOrderId:'order-reconcile-replay',amountMinor:450000,currency:'INR',receipt:invoiceId.slice(0,40),notesInvoiceId:invoiceId,environment:'test' as const};
 const proposalId=createHash('sha256').update(reservationId).digest('hex');
 const evidenceHash=createHash('sha256').update(JSON.stringify(evidence)).digest('hex');
 const calls=installMock({
  'users/admin-reviewer':{role:'super_admin'},
  [`commercialOrderRequests/${reservationId}`]:{actorUid:reservationActorUid,requestId,invoiceId,status:'created',providerOrderId:evidence.providerOrderId,amountMinor:450000,currency:'INR'},
  [`commercialOrderReconciliations/${proposalId}`]:{id:proposalId,actorUid:'admin-proposer',status:'approved',providerOrderId:evidence.providerOrderId,evidenceHash,approvalEvidenceHash:evidenceHash}
 });
 const result=await backend.approveCommercialOrderReconciliation({approverUid:'admin-reviewer',reservationActorUid,requestId,invoiceId,providerEvidence:evidence});
 assert.deepEqual(result,{invoiceId,replayed:true});
 assert.equal(calls.some(c=>c.url.includes(':commit')),false);
});




test('identity role change proposal requires a super-admin and records dual-control intent', async () => {
  const calls = installMock({ 'users/admin-1': { role: 'super_admin' }, 'users/target-1': { role: 'student' } });
  const result = await backend.proposeUserRoleChange({ actorUid: 'admin-1', requestId: 'role-propose-001', targetUid: 'target-1', targetRole: 'employer' });
  assert.equal(result.status, 'pending_approval');
  assert.equal(result.replayed, false);
  const commit = calls.find(c => c.url.includes(':commit'));
  assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  assert.equal(writes.some((w: any) => w.update.name.includes('/adminIdentityLifecycleRequests/')), true);
  assert.equal(writes.some((w: any) => w.update.name.includes('/auditEvents/')), true);
});


test('identity role proposal records a seven-day approval expiry', async () => {
  const calls = installMock({ 'users/admin-1': { role: 'super_admin' }, 'users/target-1': { role: 'student' } });
  await backend.proposeUserRoleChange({ actorUid: 'admin-1', requestId: 'role-expiry-001', targetUid: 'target-1', targetRole: 'employer' });
  const commit = calls.find(c => c.url.includes(':commit'));
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const proposal = writes.find((w: any) => w.update.name.includes('/adminIdentityLifecycleRequests/'));
  const expiry = new Date(proposal.update.fields.expiresAt.stringValue).getTime();
  const created = new Date(proposal.update.fields.createdAt.stringValue).getTime();
  assert.ok(expiry > created);
  assert.ok(expiry - created >= 7 * 24 * 60 * 60 * 1000 - 1000);
  assert.ok(expiry - created <= 7 * 24 * 60 * 60 * 1000 + 1000);
});

test('expired identity role proposal is terminally expired and cannot be approved', async () => {
  const crypto = await import('node:crypto');
  const requestId = crypto.createHash('sha256').update('admin-1:role-expired-001').digest('hex');
  const calls = installMock({
    'users/admin-2': { role: 'super_admin' },
    ['adminIdentityLifecycleRequests/' + requestId]: { id: requestId, actorUid: 'admin-1', targetUid: 'target-1', previousRole: 'student', targetRole: 'employer', status: 'pending_approval', expiresAt: new Date(Date.now() - 1000).toISOString() },
  });
  const result = await backend.approveUserRoleChange({ approverUid: 'admin-2', requestId });
  assert.equal(result.status, 'expired');
  const commit = calls.filter(c => c.url.includes(':commit')).at(-1);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  assert.equal(writes.some((w: any) => w.update.name.includes('/adminIdentityLifecycleRequests/') && w.update.fields.status.stringValue === 'expired'), true);
  assert.equal(writes.some((w: any) => w.update.name.includes('/auditEvents/') && w.update.fields.action.stringValue === 'USER_ROLE_CHANGE_EXPIRED'), true);
  assert.equal(calls.some(c => c.url.endsWith('accounts:update')), false);
});

test('only the proposer can cancel a pending identity role proposal', async () => {
  const crypto = await import('node:crypto');
  const requestId = crypto.createHash('sha256').update('admin-1:role-cancel-001').digest('hex');
  const docs = {
    'users/admin-1': { role: 'super_admin' },
    'users/admin-2': { role: 'super_admin' },
    ['adminIdentityLifecycleRequests/' + requestId]: { id: requestId, actorUid: 'admin-1', targetUid: 'target-1', previousRole: 'student', targetRole: 'employer', status: 'pending_approval', expiresAt: new Date(Date.now() + 86400000).toISOString() },
  };
  const unauthorized = installMock(docs);
  await assert.rejects(() => backend.cancelUserRoleChangeProposal({ actorUid: 'admin-2', requestId }), /Only the proposing administrator/);
  assert.equal(unauthorized.some(c => c.url.includes(':commit')), false);
  const calls = installMock(docs);
  const result = await backend.cancelUserRoleChangeProposal({ actorUid: 'admin-1', requestId });
  assert.equal(result.status, 'cancelled');
  const commit = calls.find(c => c.url.includes(':commit'));
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  assert.equal(writes.some((w: any) => w.update.name.includes('/adminIdentityLifecycleRequests/') && w.update.fields.status.stringValue === 'cancelled'), true);
  assert.equal(writes.some((w: any) => w.update.name.includes('/auditEvents/') && w.update.fields.action.stringValue === 'USER_ROLE_CHANGE_CANCELLED'), true);
});

test('identity role proposal rejects requestId reuse with a changed target or role', async () => {
  const crypto = await import('node:crypto');
  const requestId = 'role-propose-reuse';
  const proposalId = crypto.createHash('sha256').update('admin-1:' + requestId).digest('hex');
  installMock({
    'users/admin-1': { role: 'super_admin' },
    'users/target-1': { role: 'student' },
    [`adminIdentityLifecycleRequests/${proposalId}`]: {
      id: proposalId, actorUid: 'admin-1', requestId, targetUid: 'target-1',
      previousRole: 'student', targetRole: 'institution', status: 'pending_approval'
    }
  });
  await assert.rejects(
    () => backend.proposeUserRoleChange({ actorUid: 'admin-1', requestId, targetUid: 'target-1', targetRole: 'employer' }),
    /request ID was already used/
  );
});

test('identity role change approval synchronizes Firebase claims and revokes refresh tokens', async () => {
  const crypto = await import('node:crypto');
  const requestId = crypto.createHash('sha256').update('admin-1:role-propose-002').digest('hex');
  const calls = installMock({
    'users/admin-2': { role: 'super_admin' },
    'users/target-1': { role: 'identity_change_pending', identityClaimsStatus: 'pending' },
    [`adminIdentityLifecycleRequests/${requestId}`]: {
      id: requestId, actorUid: 'admin-1', approverUid: 'admin-2', targetUid: 'target-1',
      previousRole: 'student', targetRole: 'employer', status: 'claims_pending'
    }
  });
  const result = await backend.approveUserRoleChange({ approverUid: 'admin-2', requestId });
  assert.equal(result.status, 'completed');
  const authUpdate = calls.find(c => c.url.endsWith('accounts:update'));
  assert.ok(authUpdate);
  const body = JSON.parse(String(authUpdate?.init?.body));
  assert.equal(JSON.parse(body.customAttributes).role, 'employer');
  assert.equal(JSON.parse(body.customAttributes).tenant, 'kept');
  assert.ok(Number(body.validSince) > 0);
  const commit = calls.filter(c => c.url.includes(':commit')).at(-1);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  assert.equal(writes.some((w: any) => w.update.name.includes('/adminIdentityLifecycleRequests/') && w.update.fields.status.stringValue === 'completed'), true);
  const userWrite = writes.find((w: any) => w.update.name.includes('/users/target-1'));
  assert.equal(userWrite?.update.fields.role.stringValue, 'employer');
  assert.equal(userWrite?.update.fields.identityClaimsStatus.stringValue, 'synchronized');
});

test('legacy role mutation fails closed for every role change', async () => {
  const ordinaryCalls = installMock({ 'users/admin-1': { role: 'super_admin' }, 'users/target-1': { role: 'student' } });
  await assert.rejects(() => backend.executeTrustedProfileMutation({
    actorUid: 'admin-1', requestId: 'role-ordinary-block-1', action: 'PROVISION_USER_ROLE',
    payload: { targetUid: 'target-1', targetRole: 'employer' }
  }), /Direct role mutation is disabled/);
  assert.equal(ordinaryCalls.some(c => c.url.includes(':commit')), false);

  const promotionCalls = installMock({ 'users/admin-1': { role: 'super_admin' }, 'users/target-2': { role: 'student' } });
  await assert.rejects(() => backend.executeTrustedProfileMutation({
    actorUid: 'admin-1', requestId: 'role-promote-block-1', action: 'PROVISION_USER_ROLE',
    payload: { targetUid: 'target-2', targetRole: 'super_admin' }
  }), /Direct role mutation is disabled/);
  assert.equal(promotionCalls.some(c => c.url.includes(':commit')), false);

  const demotionCalls = installMock({ 'users/admin-1': { role: 'super_admin' }, 'users/target-3': { role: 'super_admin' } });
  await assert.rejects(() => backend.executeTrustedProfileMutation({
    actorUid: 'admin-1', requestId: 'role-demote-block-1', action: 'PROVISION_USER_ROLE',
    payload: { targetUid: 'target-3', targetRole: 'student' }
  }), /Direct role mutation is disabled/);
  assert.equal(demotionCalls.some(c => c.url.includes(':commit')), false);
});


test('identity lifecycle fails closed when Firebase Auth account lookup fails', async () => {
  const crypto = await import('node:crypto');
  const requestId = crypto.createHash('sha256').update('admin-1:role-lookup-failure').digest('hex');
  const calls = installMock({
    'users/admin-2': { role: 'super_admin' },
    'users/target-1': { role: 'identity_change_pending', identityClaimsStatus: 'pending' },
    [`adminIdentityLifecycleRequests/${requestId}`]: {
      id: requestId, actorUid: 'admin-1', approverUid: 'admin-2', targetUid: 'target-1',
      previousRole: 'student', targetRole: 'institution', status: 'claims_pending'
    }
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).endsWith('accounts:lookup')) return new Response('{"error":"unavailable"}', { status: 503 });
    return originalFetch(input, init);
  };
  await assert.rejects(
    () => backend.approveUserRoleChange({ approverUid: 'admin-2', requestId }),
    /Firebase Auth account lookup failed/
  );
  assert.equal(calls.some(c => c.url.endsWith('accounts:update')), false);
  assert.equal(calls.some(c => c.url.includes(':commit') && String(c.init?.body).includes('"completed"')), false);
});

test('identity lifecycle rejects malformed existing Firebase custom claims without updating Auth', async () => {
  const crypto = await import('node:crypto');
  const requestId = crypto.createHash('sha256').update('admin-1:role-malformed-claims').digest('hex');
  installMock({
    'users/admin-2': { role: 'super_admin' },
    'users/target-1': { role: 'identity_change_pending', identityClaimsStatus: 'pending' },
    [`adminIdentityLifecycleRequests/${requestId}`]: {
      id: requestId, actorUid: 'admin-1', approverUid: 'admin-2', targetUid: 'target-1',
      previousRole: 'student', targetRole: 'institution', status: 'claims_pending'
    }
  });
  const originalFetch = globalThis.fetch;
  let authUpdateCalls = 0;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).endsWith('accounts:lookup')) return new Response(JSON.stringify({ users: [{ localId: 'target-1', customAttributes: '{invalid-json' }] }), { status: 200 });
    if (String(input).endsWith('accounts:update')) authUpdateCalls++;
    return originalFetch(input, init);
  };
  await assert.rejects(
    () => backend.approveUserRoleChange({ approverUid: 'admin-2', requestId }),
    /Existing Firebase custom claims are not valid JSON/
  );
  assert.equal(authUpdateCalls, 0);
});

test('identity lifecycle rejects oversized custom claims without updating Auth', async () => {
  const crypto = await import('node:crypto');
  const requestId = crypto.createHash('sha256').update('admin-1:role-oversized-claims').digest('hex');
  installMock({
    'users/admin-2': { role: 'super_admin' },
    'users/target-1': { role: 'identity_change_pending', identityClaimsStatus: 'pending' },
    [`adminIdentityLifecycleRequests/${requestId}`]: {
      id: requestId, actorUid: 'admin-1', approverUid: 'admin-2', targetUid: 'target-1',
      previousRole: 'student', targetRole: 'institution', status: 'claims_pending'
    }
  });
  const originalFetch = globalThis.fetch;
  let authUpdateCalls = 0;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).endsWith('accounts:lookup')) return new Response(JSON.stringify({ users: [{ localId: 'target-1', customAttributes: JSON.stringify({ large: 'x'.repeat(1100) }) }] }), { status: 200 });
    if (String(input).endsWith('accounts:update')) authUpdateCalls++;
    return originalFetch(input, init);
  };
  await assert.rejects(
    () => backend.approveUserRoleChange({ approverUid: 'admin-2', requestId }),
    /custom claims exceed the 1000-byte limit/
  );
  assert.equal(authUpdateCalls, 0);
});

test('identity lifecycle refuses completion when Firestore role changes during Auth synchronization', async () => {
  const crypto = await import('node:crypto');
  const requestId = crypto.createHash('sha256').update('admin-1:role-final-consistency').digest('hex');
  const docs: Record<string, Doc> = {
    'users/admin-2': { role: 'super_admin' },
    'users/target-1': { role: 'institution', identityClaimsStatus: 'pending' },
    [`adminIdentityLifecycleRequests/${requestId}`]: {
      id: requestId, actorUid: 'admin-1', approverUid: 'admin-2', targetUid: 'target-1',
      previousRole: 'student', targetRole: 'institution', status: 'claims_pending'
    }
  };
  const calls = installMock(docs);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).endsWith('accounts:update')) {
      docs['users/target-1'] = { ...docs['users/target-1'], role: 'student', identityClaimsStatus: 'synchronized' };
    }
    return originalFetch(input, init);
  };
  await assert.rejects(
    () => backend.approveUserRoleChange({ approverUid: 'admin-2', requestId }),
    /Identity lifecycle state changed during Firebase Auth synchronization/
  );
  assert.equal(calls.some(call => call.url.endsWith('accounts:update')), true);
  assert.equal(calls.some(call => call.url.includes(':commit') && String(call.init?.body).includes('"completed"')), false);
});

test('identity lifecycle keeps claims_pending after Auth update failure and allows an audited retry', async () => {
  const crypto = await import('node:crypto');
  const requestId = crypto.createHash('sha256').update('admin-1:role-retry-after-auth-failure').digest('hex');
  const docs = {
    'users/admin-2': { role: 'super_admin' },
    'users/target-1': { role: 'institution', identityClaimsStatus: 'pending' },
    [`adminIdentityLifecycleRequests/${requestId}`]: {
      id: requestId, actorUid: 'admin-1', approverUid: 'admin-2', targetUid: 'target-1',
      previousRole: 'student', targetRole: 'institution', status: 'claims_pending'
    }
  };
  const calls = installMock(docs);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).endsWith('accounts:update')) return new Response('{"error":"temporary failure"}', { status: 503 });
    return originalFetch(input, init);
  };
  await assert.rejects(
    () => backend.approveUserRoleChange({ approverUid: 'admin-2', requestId }),
    /claims update or refresh-token revocation failed/
  );
  assert.equal(calls.some(c => c.url.includes(':commit') && String(c.init?.body).includes('"completed"')), false);

  const retryCalls = installMock(docs);
  const retry = await backend.approveUserRoleChange({ approverUid: 'admin-2', requestId });
  assert.equal(retry.status, 'completed');
  assert.equal(retry.replayed, false);
  const authUpdate = retryCalls.find(c => c.url.endsWith('accounts:update'));
  assert.ok(authUpdate);
  const finalCommit = retryCalls.filter(c => c.url.includes(':commit')).at(-1);
  assert.ok(String(finalCommit?.init?.body).includes('"completed"'));
});


test('commercial campaign quote is derived from authoritative campaign records', async () => {
  installMock({
    'users/employer-authoritative': { role: 'employer' },
    'campaigns/campaign-authoritative': {
      employerId: 'employer-authoritative',
      title: 'Authoritative campaign',
      targetedInstitutionIds: ['institution-1', 'institution-2', 'institution-2'],
      requirement: { role: 'Backend Engineer', vacancies: 12 },
    },
  });
  const authorized = await backend.authorizeCommercialCampaign('employer-authoritative', 'campaign-authoritative');
  assert.equal(authorized.institutions, 2);
  assert.equal(authorized.vacancies, 12);
  assert.equal(authorized.description, 'Backend Engineer');
  assert.equal(authorized.quote.totalMinor, 250_000 + (2 * 25_000) + (12 * 5_000));
});

test('commercial campaign quote rejects missing or invalid authoritative quantities', async () => {
  installMock({
    'users/employer-invalid': { role: 'employer' },
    'campaigns/campaign-invalid': {
      employerId: 'employer-invalid',
      targetedInstitutionIds: ['institution-1'],
      requirement: { role: 'Analyst', vacancies: 0 },
    },
  });
  await assert.rejects(
    () => backend.authorizeCommercialCampaign('employer-invalid', 'campaign-invalid'),
    /valid authoritative institution or vacancy quantities/
  );
});

test('commercial order reservation rejects a caller-supplied amount that differs from the authoritative campaign quote', async () => {
  const calls = installMock({
    'users/employer-tamper': { role: 'employer' },
    'campaigns/campaign-tamper': {
      employerId: 'employer-tamper',
      targetedInstitutionIds: ['institution-1', 'institution-2'],
      requirement: { role: 'Engineer', vacancies: 20 },
    },
  });
  await assert.rejects(
    () => backend.reserveCommercialOrder({
      actorUid: 'employer-tamper', requestId: 'tamper-request-001', invoiceId: 'inv-tamper-001',
      ownerUid: 'employer-tamper', amountMinor: 1, currency: 'INR', description: 'Engineer',
      campaignId: 'campaign-tamper',
    }),
    /does not match the authoritative campaign quote/
  );
  assert.equal(calls.some(call => call.url.includes(':commit')), false);
});

test('commercial order reservation rejects a caller-supplied description or currency mismatch', async () => {
  const calls = installMock({
    'users/employer-tamper-2': { role: 'employer' },
    'campaigns/campaign-tamper-2': {
      employerId: 'employer-tamper-2',
      targetedInstitutionIds: ['institution-1'],
      requirement: { role: 'Data Engineer', vacancies: 5 },
    },
  });
  await assert.rejects(
    () => backend.reserveCommercialOrder({
      actorUid: 'employer-tamper-2', requestId: 'tamper-request-002', invoiceId: 'inv-tamper-002',
      ownerUid: 'employer-tamper-2', amountMinor: 2_800_000, currency: 'USD', description: 'Forged description',
      campaignId: 'campaign-tamper-2',
    }),
    /does not match the authoritative campaign quote/
  );
  assert.equal(calls.some(call => call.url.includes(':commit')), false);
});

test('unverified employers cannot create campaigns, dispatch calls, parse demand, or purchase campaigns', async () => {
  for (const status of ['pending', 'rejected', null] as const) {
    const calls = installMock({ 'users/employer-unverified': { role: 'employer' }, 'employers/employer-unverified': status === null ? null : { verificationStatus: status }, 'campaigns/campaign-unverified': { employerId: 'employer-unverified', targetedInstitutionIds: ['inst-1'], requirement: { role: 'Analyst', vacancies: 2 } } });
    await assert.rejects(() => backend.executeRecruitmentTransition({ actorUid: 'employer-unverified', requestId: `create-${status || 'missing'}-01`, action: 'CREATE_REQUIREMENT_CAMPAIGN', payload: { requirement: { id: 'req-unverified', employerId: 'employer-unverified' }, campaign: { id: 'camp-unverified', requirementId: 'req-unverified', employerId: 'employer-unverified' } } }), /Verified employer authorization is required/);
    await assert.rejects(() => backend.executeRecruitmentTransition({ actorUid: 'employer-unverified', requestId: `dispatch-${status || 'missing'}-01`, action: 'SEND_CALLS', payload: { campaignId: 'campaign-unverified', calls: [{ id: 'call-unverified', campaignId: 'campaign-unverified', employerId: 'employer-unverified', institutionId: 'inst-1' }] } }), /Verified employer authorization is required/);
    await assert.rejects(() => backend.authorizeCommercialCampaign('employer-unverified', 'campaign-unverified'), /Verified employer authorization is required/);
    await assert.rejects(() => backend.reserveCommercialOrder({ actorUid: 'employer-unverified', requestId: `reserve-${status || 'missing'}-01`, invoiceId: `invoice-${status || 'missing'}-01`, ownerUid: 'employer-unverified', amountMinor: 300000, currency: 'INR', description: 'Analyst', campaignId: 'campaign-unverified' }), /Verified employer authorization is required/);
    await assert.rejects(() => backend.authorizeEmployerDemandParsing('employer-unverified'), /Verified employer authorization is required/);
    assert.equal(calls.some(call => call.url.includes(':commit')), false);
  }
});

test('pending, rejected, or missing institutions cannot respond to calls or activate students', async () => {
  for (const status of ['pending', 'rejected', null] as const) {
    installMock({ 'users/institution-unverified': { role: 'institution' }, 'institutions/institution-unverified': status === null ? null : { empanelmentStatus: status } });
    await assert.rejects(() => backend.executeRecruitmentTransition({ actorUid: 'institution-unverified', requestId: `respond-${status || 'missing'}-01`, action: 'RESPOND_CALL', payload: { callId: 'call-12345678', status: 'accepted' } }), /Empanelled institution authorization is required/);
    await assert.rejects(() => backend.executeRecruitmentTransition({ actorUid: 'institution-unverified', requestId: `activate-${status || 'missing'}-01`, action: 'ACTIVATE_STUDENTS', payload: { callId: 'call-12345678', studentIds: ['student-12345678'] } }), /Empanelled institution authorization is required/);
    await assert.rejects(() => backend.executeTrustedProfileMutation({ actorUid: 'institution-unverified', requestId: `publish-${status || 'missing'}-01`, action: 'PUBLISH_INSTITUTION_AVAILABILITY', payload: { institutionId: 'institution-unverified', count: 10, batchYear: 2027, branch: 'CS', description: 'Available students' } }), /Empanelled institution authorization is required/);
  }
});

test('verified employer and empanelled institution remain eligible for their guarded actions', async () => {
  const employerCalls = installMock({ 'users/employer-verified': { role: 'employer' }, 'employers/employer-verified': { verificationStatus: 'verified' }, 'campaigns/campaign-verified': { employerId: 'employer-verified', targetedInstitutionIds: ['institution-verified'], requirement: { role: 'Engineer', vacancies: 4 } } });
  const quote = await backend.authorizeCommercialCampaign('employer-verified', 'campaign-verified');
  assert.equal(quote.vacancies, 4);
  assert.equal(employerCalls.some(call => call.url.includes(':commit')), false);
  const institutionCalls = installMock({ 'users/institution-verified': { role: 'institution' }, 'institutions/institution-verified': { empanelmentStatus: 'empanelled' }, 'employers/employer-verified': { verificationStatus: 'verified' }, 'calls/call-verified': { id: 'call-verified', campaignId: 'campaign-verified', employerId: 'employer-verified', institutionId: 'institution-verified', vacanciesRequested: 2, status: 'pending' }, 'campaigns/campaign-verified': { id: 'campaign-verified', employerId: 'employer-verified', funnel: { institutionsAccepted: 0 } } });
  const result = await backend.executeRecruitmentTransition({ actorUid: 'institution-verified', requestId: 'respond-verified-01', action: 'RESPOND_CALL', payload: { callId: 'call-verified', status: 'accepted' } });
  assert.equal(result.replayed, false);
  assert.equal(institutionCalls.some(call => call.url.includes(':commit')), true);
});


test('unverified employer cannot request candidate match insights', async () => {
  installMock({
    'users/employer-pending': { role: 'employer' },
    'employers/employer-pending': { verificationStatus: 'pending' },
    'campaigns/campaign-pending': { employerId: 'employer-pending', requirement: { role: 'Engineer' } },
    'students/student-consented': { campaignConsents: { 'campaign-pending': { status: 'approved', employerId: 'employer-pending' } } },
  });
  await assert.rejects(() => backend.getAuthorizedMatchInsightContext({ actorUid: 'employer-pending', campaignId: 'campaign-pending', studentId: 'student-consented' }), /Verified employer authorization is required/);
});


test('ACTIVATE_STUDENTS never copies pre-consent candidate identity into the employer-readable campaign document', async () => {
  const calls = installMock({
    'users/institution-activate': { role: 'institution' },
    'institutions/institution-activate': { empanelmentStatus: 'empanelled' },
    'users/employer-activate': { role: 'employer' },
    'employers/employer-activate': { verificationStatus: 'verified' },
    'calls/call-activate': {
      id: 'call-activate', campaignId: 'campaign-activate', institutionId: 'institution-activate', status: 'accepted',
      employerId: 'employer-activate', employerName: 'Employer', institutionName: 'Institution',
      role: 'Analyst', locations: ['Bhopal'], joiningWindow: '2027',
    },
    'campaigns/campaign-activate': {
      id: 'campaign-activate', employerId: 'employer-activate',
      requirement: { salaryMinLPA: 4 }, funnel: { studentsInvited: 0 },
      candidateOpportunities: [{ studentId: 'legacy-student', studentName: 'Legacy Private Name' }],
    },
    'students/student-activate': { id: 'student-activate', name: 'New Private Candidate', institutionId: 'institution-activate' },
  });
  await backend.executeRecruitmentTransition({
    actorUid: 'institution-activate', requestId: 'activate-privacy-001', action: 'ACTIVATE_STUDENTS',
    payload: { callId: 'call-activate', studentIds: ['student-activate'] },
  });
  const commit = calls.find(call => call.url.includes(':commit'));
  assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const campaignWrite = body.writes.find((write: any) => write.update?.name?.endsWith('/campaigns/campaign-activate'));
  const opportunityWrite = body.writes.find((write: any) => write.update?.name?.includes('/opportunities/'));
  assert.ok(campaignWrite);
  assert.equal(campaignWrite.update.fields.candidateOpportunities, undefined);
  assert.equal(campaignWrite.update.fields.funnel.mapValue.fields.studentsInvited.integerValue, '1');
  assert.ok(opportunityWrite);
  assert.equal(opportunityWrite.update.fields.studentName.stringValue, 'New Private Candidate', 'identity remains on the consent-gated opportunity record, not the employer-readable campaign document');
});

test('SUBMIT_CONSENT atomically records campaign-scoped consent for Firestore authorization', async () => {
  const calls = installMock({
    'users/student-consent-sync': { role: 'student' },
    'students/student-consent-sync': {
      id: 'student-consent-sync',
      campaignConsents: { 'campaign-consent-sync': { status: 'denied', employerId: 'old-employer' } },
    },
    'opportunities/opportunity-consent-sync': {
      id: 'opportunity-consent-sync', studentId: 'student-consent-sync',
      employerId: 'employer-consent-sync', campaignId: 'campaign-consent-sync', stage: 'invited',
    },
    'campaigns/campaign-consent-sync': { id: 'campaign-consent-sync', employerId: 'employer-consent-sync', funnel: { applicationsConsented: 0 } },
  });
  await backend.executeRecruitmentTransition({
    actorUid: 'student-consent-sync', requestId: 'consent-sync-001', action: 'SUBMIT_CONSENT',
    payload: { opportunityId: 'opportunity-consent-sync', consented: true },
  });
  const commit = calls.find(call => call.url.includes(':commit'));
  assert.ok(commit);
  const body = JSON.parse(String(commit?.init?.body));
  const studentWrite = body.writes.find((write: any) => write.update?.name?.endsWith('/students/student-consent-sync'));
  const opportunityWrite = body.writes.find((write: any) => write.update?.name?.endsWith('/opportunities/opportunity-consent-sync'));
  assert.equal(studentWrite.update.fields.campaignConsents.mapValue.fields['campaign-consent-sync'].mapValue.fields.status.stringValue, 'approved');
  assert.equal(studentWrite.update.fields.campaignConsents.mapValue.fields['campaign-consent-sync'].mapValue.fields.employerId.stringValue, 'employer-consent-sync');
  assert.equal(opportunityWrite.update.fields.stage.stringValue, 'assessment_pending');
  assert.equal(opportunityWrite.update.fields.consentedAt.stringValue.length > 0, true);
  const campaignWrite = body.writes.find((write: any) => write.update?.name?.endsWith('/campaigns/campaign-consent-sync'));
  assert.ok(campaignWrite, 'campaign funnel update must be part of the same atomic commit');
  assert.ok(body.writes.length >= 3, 'student consent, opportunity state and campaign funnel must commit atomically');
});


test('employer recruitment transitions fail closed without current campaign consent', async () => {
  const calls = installMock({
    'users/employer-consent-gate': { role: 'employer' },
    'employers/employer-consent-gate': { verificationStatus: 'verified' },
    'opportunities/opportunity-consent-gate': {
      id: 'opportunity-consent-gate', employerId: 'employer-consent-gate', studentId: 'student-consent-gate',
      institutionId: 'institution-consent-gate', campaignId: 'campaign-consent-gate', stage: 'shortlisted',
      consentedAt: '2026-12-21T12:00:00.000Z',
    },
    'students/student-consent-gate': {
      id: 'student-consent-gate',
      campaignConsents: { 'campaign-consent-gate': { status: 'denied', employerId: 'employer-consent-gate' } },
    },
    'campaigns/campaign-consent-gate': { id: 'campaign-consent-gate', employerId: 'employer-consent-gate', funnel: {} },
  });
  await assert.rejects(() => backend.executeRecruitmentTransition({
    actorUid: 'employer-consent-gate', requestId: 'consent-gate-denied-1', action: 'ADVANCE_CANDIDATE_STAGE',
    payload: { opportunityId: 'opportunity-consent-gate', nextStage: 'interviewing' },
  }), /Current explicit candidate consent is required/);
  assert.equal(calls.some(call => call.url.includes(':commit')), false);

  installMock({
    'users/employer-consent-gate': { role: 'employer' },
    'employers/employer-consent-gate': { verificationStatus: 'verified' },
    'opportunities/opportunity-consent-gate': {
      id: 'opportunity-consent-gate', employerId: 'employer-consent-gate', studentId: 'student-consent-gate',
      institutionId: 'institution-consent-gate', campaignId: 'campaign-consent-gate', stage: 'assessment_completed',
      assessmentStatus: 'reviewed', assessmentReviewDecision: 'pass',
      consentedAt: '2026-12-21T12:00:00.000Z',
    },
    'students/student-consent-gate': {
      id: 'student-consent-gate',
      campaignConsents: { 'campaign-consent-gate': { status: 'approved', employerId: 'employer-consent-gate' } },
    },
    'campaigns/campaign-consent-gate': { id: 'campaign-consent-gate', employerId: 'employer-consent-gate', funnel: {} },
  });
  await assert.doesNotReject(() => backend.executeRecruitmentTransition({
    actorUid: 'employer-consent-gate', requestId: 'consent-gate-approved-1', action: 'ADVANCE_CANDIDATE_STAGE',
    payload: { opportunityId: 'opportunity-consent-gate', nextStage: 'shortlisted' },
  }));
});


test('SUBMIT_CONSENT rejects an opportunity whose employer does not match its campaign', async () => {
  const calls = installMock({
    'users/student-consent-mismatch': { role: 'student' },
    'students/student-consent-mismatch': { id: 'student-consent-mismatch' },
    'opportunities/opportunity-consent-mismatch': {
      id: 'opportunity-consent-mismatch', studentId: 'student-consent-mismatch',
      employerId: 'employer-one', campaignId: 'campaign-consent-mismatch', stage: 'invited',
    },
    'campaigns/campaign-consent-mismatch': { id: 'campaign-consent-mismatch', employerId: 'employer-two', funnel: {} },
  });
  await assert.rejects(() => backend.executeRecruitmentTransition({
    actorUid: 'student-consent-mismatch', requestId: 'consent-mismatch-001', action: 'SUBMIT_CONSENT',
    payload: { opportunityId: 'opportunity-consent-mismatch', consented: true },
  }), /Opportunity employer does not match its campaign/);
  assert.equal(calls.some(call => call.url.includes(':commit')), false);
});


test('assessment submission rejects templates without an approved published rubric', async () => {
  installMock({
    'users/stu-1': { role: 'student' },
    'opportunities/opp-unapproved-rubric': { id: 'opp-unapproved-rubric', employerId: 'emp-1', institutionId: 'inst-1', studentId: 'stu-1', campaignId: 'camp-1', stage: 'assessment_pending', consentedAt: '2026-12-21T12:00:00.000Z' },
    'students/stu-1': { campaignConsents: { 'camp-1': { status: 'approved', employerId: 'emp-1' } } },
    'campaigns/camp-1': { id: 'camp-1', employerId: 'emp-1', funnel: {} },
  });
  await assert.rejects(() => backend.executeRecruitmentTransition({
    actorUid: 'stu-1', requestId: 'rubric-reject-1', action: 'ADVANCE_CANDIDATE_STAGE',
    payload: { opportunityId: 'opp-unapproved-rubric', nextStage: 'assessment_completed', meta: {
      assessmentResponse: 'I would validate requirements, identify constraints, propose a measurable solution, test it and document evidence and trade-offs.',
      assessmentTemplateId: 'unapproved-template',
    } },
  }), /Unsupported assessment template/);
});


test('assessment review requires every rubric criterion and computes the weighted score server-side', async () => {
  const crypto = await import('node:crypto');
  const responseHash = crypto.createHash('sha256').update('candidate response evidence').digest('hex');
  const submissionId = crypto.createHash('sha256').update('assessment:opp-rubric-review').digest('hex');
  const calls = installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'opportunities/opp-rubric-review': {
      id: 'opp-rubric-review', employerId: 'emp-1', studentId: 'stu-1', campaignId: 'camp-1',
      stage: 'assessment_completed', assessmentEvidenceHash: responseHash, consentedAt: '2026-12-21T12:00:00.000Z',
    },
    'students/stu-1': { campaignConsents: { 'camp-1': { status: 'approved', employerId: 'emp-1' } } },
    'campaigns/camp-1': { id: 'camp-1', employerId: 'emp-1' },
    'assessmentCalibrationSessions/cal-session-001': { id: 'cal-session-001', templateId: 'sample', rubricVersion: '1.1.0', participantUids: ['emp-1'], status: 'published' },
    'assessmentCalibrationAttendance/5996e2b1e3829a7dc0b44ab2613fc0cd30496b3c6a72f4013a2b57e22d2b4264': { id: '5996e2b1e3829a7dc0b44ab2613fc0cd30496b3c6a72f4013a2b57e22d2b4264', sessionId: 'cal-session-001', participantUid: 'emp-1', attestationType: 'participant_self_attestation' },
    'assessmentCalibrationExampleReviews/cal-session-001': { id: 'cal-session-001', templateId: 'sample', rubricVersion: '1.1.0', overallStatus: 'approved' },
    [`assessmentSubmissions/${submissionId}`]: {
      id: submissionId, opportunityId: 'opp-rubric-review', studentId: 'stu-1', employerId: 'emp-1',
      campaignId: 'camp-1', responseHash, status: 'pending_human_review',
      templateId: 'sample',
      rubricSnapshot: {
        templateId: 'sample', version: '1.1.0',
        criteria: [
          { id: 'a', label: 'Criterion A', weight: 60, anchors: { 1: 'No relevant evidence is provided for criterion A.', 2: 'Some relevant evidence is present but important gaps remain for criterion A.', 3: 'Criterion A is adequately addressed with a coherent but incomplete rationale.', 4: 'Criterion A is strongly addressed with relevant evidence and only minor gaps.', 5: 'Criterion A is addressed comprehensively with validated evidence and clear reasoning.' } },
          { id: 'b', label: 'Criterion B', weight: 40, anchors: { 1: 'No relevant evidence is provided for criterion B.', 2: 'Some relevant evidence is present but important gaps remain for criterion B.', 3: 'Criterion B is adequately addressed with a coherent but incomplete rationale.', 4: 'Criterion B is strongly addressed with relevant evidence and only minor gaps.', 5: 'Criterion B is addressed comprehensively with validated evidence and clear reasoning.' } },
        ],
      },
    },
  });
  await backend.executeRecruitmentTransition({
    actorUid: 'emp-1', requestId: 'rubric-review-1', action: 'REVIEW_ASSESSMENT',
    payload: { opportunityId: 'opp-rubric-review', decision: 'pass', notes: 'Overall evidence-based review and decision.', conflictDeclaration: 'none', calibrationAcknowledged: true, calibrationSessionId: 'cal-session-001', criterionScores: [
      { criterionId: 'a', score: 5, evidenceNotes: 'Response provides strong evidence for criterion A.' },
      { criterionId: 'b', score: 3, evidenceNotes: 'Response provides developing evidence for criterion B.' },
    ] },
  });
  const commit = calls.find(call => call.url.includes(':commit')); assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const opportunity = writes.find((write: any) => String(write.update?.name || '').endsWith('/opportunities/opp-rubric-review'));
  assert.equal(opportunity.update.fields.assessmentScore.integerValue, '84');
  assert.equal(opportunity.update.fields.assessmentCriterionScores.arrayValue.values.length, 2);
});

test('assessment review rejects missing criterion-level evidence', async () => {
  const crypto = await import('node:crypto');
  const responseHash = crypto.createHash('sha256').update('candidate response evidence').digest('hex');
  const submissionId = crypto.createHash('sha256').update('assessment:opp-rubric-incomplete').digest('hex');
  installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'opportunities/opp-rubric-incomplete': { id: 'opp-rubric-incomplete', employerId: 'emp-1', studentId: 'stu-1', campaignId: 'camp-1', stage: 'assessment_completed', assessmentEvidenceHash: responseHash, consentedAt: '2026-12-21T12:00:00.000Z' },
    'students/stu-1': { campaignConsents: { 'camp-1': { status: 'approved', employerId: 'emp-1' } } },
    'campaigns/camp-1': { id: 'camp-1', employerId: 'emp-1' },
    'assessmentCalibrationSessions/cal-session-001': { id: 'cal-session-001', templateId: 'sample', rubricVersion: '1.1.0', participantUids: ['emp-1'], status: 'published' },
    'assessmentCalibrationAttendance/5996e2b1e3829a7dc0b44ab2613fc0cd30496b3c6a72f4013a2b57e22d2b4264': { id: '5996e2b1e3829a7dc0b44ab2613fc0cd30496b3c6a72f4013a2b57e22d2b4264', sessionId: 'cal-session-001', participantUid: 'emp-1', attestationType: 'participant_self_attestation' },
    'assessmentCalibrationExampleReviews/cal-session-001': { id: 'cal-session-001', templateId: 'sample', rubricVersion: '1.1.0', overallStatus: 'approved' },
    [`assessmentSubmissions/${submissionId}`]: { id: submissionId, opportunityId: 'opp-rubric-incomplete', studentId: 'stu-1', employerId: 'emp-1', campaignId: 'camp-1', responseHash, status: 'pending_human_review', templateId: 'sample', rubricSnapshot: { version: '1.1.0', criteria: [{ id: 'a', weight: 100, anchors: { 1: 'No relevant evidence is provided for criterion A.', 2: 'Some relevant evidence is present but important gaps remain.', 3: 'Criterion A is adequately addressed with a coherent but incomplete rationale.', 4: 'Criterion A is strongly addressed with relevant evidence and only minor gaps.', 5: 'Criterion A is addressed comprehensively with validated evidence and clear reasoning.' } }] } },
  });
  await assert.rejects(() => backend.executeRecruitmentTransition({
    actorUid: 'emp-1', requestId: 'rubric-review-incomplete', action: 'REVIEW_ASSESSMENT',
    payload: { opportunityId: 'opp-rubric-incomplete', decision: 'pass', notes: 'Overall review note is sufficiently detailed.', conflictDeclaration: 'none', calibrationAcknowledged: true, calibrationSessionId: 'cal-session-001', criterionScores: [] },
  }), /Every published assessment criterion/);
});


test('only super admin can publish a calibration session for an exact rubric version and verified reviewers', async () => {
  const calls = installMock({
    'users/admin-1': { role: 'super_admin' },
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
  });
  await backend.executeRecruitmentTransition({
    actorUid: 'admin-1', requestId: 'publish-cal-001', action: 'PUBLISH_ASSESSMENT_CALIBRATION_SESSION',
    payload: { sessionId: 'cal-session-002', templateId: 'eng-mech', rubricVersion: '1.1.0', sharedExampleRefs: ['example-pack-v1'], participantUids: ['emp-1'] },
  });
  const commit = calls.find(call => call.url.includes(':commit')); assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const session = writes.find((write: any) => String(write.update?.name || '').endsWith('/assessmentCalibrationSessions/cal-session-002'));
  assert.equal(session.update.fields.status.stringValue, 'published');
  assert.equal(session.update.fields.rubricVersion.stringValue, '1.1.0');
});

test('calibration attendance is self-attested only by a listed verified employer participant', async () => {
  const crypto = await import('node:crypto');
  const sessionId = 'cal-session-attend';
  const attendanceId = crypto.createHash('sha256').update(`calibration-attendance:${sessionId}:emp-1`).digest('hex');
  const calls = installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    [`assessmentCalibrationSessions/${sessionId}`]: { id: sessionId, status: 'published', participantUids: ['emp-1'] },
  });
  await backend.executeRecruitmentTransition({ actorUid: 'emp-1', requestId: 'cal-attend-001', action: 'RECORD_CALIBRATION_ATTENDANCE', payload: { sessionId } });
  const commit = calls.find(call => call.url.includes(':commit')); assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const attendance = writes.find((write: any) => String(write.update?.name || '').endsWith(`/assessmentCalibrationAttendance/${attendanceId}`));
  assert.ok(attendance);
  assert.equal(attendance.update.fields.attestationType.stringValue, 'participant_self_attestation');
});

test('calibration facilitator cannot approve their own shared examples', async () => {
  installMock({
    'users/admin-1': { role: 'super_admin' },
    'assessmentCalibrationSessions/cal-session-self-review': { id: 'cal-session-self-review', status: 'published', facilitatorUid: 'admin-1', templateId: 'eng-mech', rubricVersion: '1.1.0', sharedExampleRefs: ['example-pack-v1'] },
  });
  await assert.rejects(
    () => backend.executeRecruitmentTransition({ actorUid: 'admin-1', requestId: 'cal-self-review-001', action: 'REVIEW_CALIBRATION_EXAMPLES', payload: { sessionId: 'cal-session-self-review', exampleReviews: [{ exampleRef: 'example-pack-v1', decision: 'accepted', notes: 'Evidence is representative and mapped to the published criterion anchors.' }] } }),
    /distinct reviewer who is not the session facilitator/
  );
});

test('calibration example review requires the exact complete reference set and records immutable decisions', async () => {
  const calls = installMock({
    'users/admin-1': { role: 'super_admin' },
    'assessmentCalibrationSessions/cal-session-quality': { id: 'cal-session-quality', status: 'published', facilitatorUid: 'admin-2', templateId: 'eng-mech', rubricVersion: '1.1.0', sharedExampleRefs: ['example-pack-v1', 'example-pack-v2'] },
  });
  await backend.executeRecruitmentTransition({ actorUid: 'admin-1', requestId: 'cal-quality-001', action: 'REVIEW_CALIBRATION_EXAMPLES', payload: { sessionId: 'cal-session-quality', exampleReviews: [{ exampleRef: 'example-pack-v1', decision: 'accepted', notes: 'Evidence is representative and mapped to the published criterion anchors.' }, { exampleRef: 'example-pack-v2', decision: 'accepted', notes: 'The sample response demonstrates the rubric anchor without irrelevant traits.' }] } });
  const commit = calls.find(call => call.url.includes(':commit')); assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const review = writes.find((write: any) => String(write.update?.name || '').endsWith('/assessmentCalibrationExampleReviews/cal-session-quality'));
  assert.ok(review);
  assert.equal(review.update.fields.overallStatus.stringValue, 'approved');
});

test('approved accommodation delivery is employer-attested and candidate-confirmed', async () => {
  const caseId = 'a'.repeat(64);
  const caseRecord = { id: caseId, requestType: 'accommodation', status: 'resolved', outcome: 'approved', opportunityId: 'opp-accommodation-delivery', studentId: 'stu-1', employerId: 'emp-1', rationale: 'The requested accessible format has been approved following review.' };
  const calls = installMock({
    'users/emp-1': { role: 'employer' }, 'employers/emp-1': { verificationStatus: 'verified' },
    'opportunities/opp-accommodation-delivery': { id: 'opp-accommodation-delivery', studentId: 'stu-1', employerId: 'emp-1', assessmentAccommodationCaseId: caseId },
    [`assessmentSafeguardCases/${caseId}`]: caseRecord,
  });
  await backend.executeRecruitmentTransition({ actorUid: 'emp-1', requestId: 'accommodation-delivery-1', action: 'RECORD_ASSESSMENT_ACCOMMODATION_FULFILMENT', payload: { caseId, fulfilmentDetails: 'Accessible assessment instructions and the approved alternative format were provided to the candidate.' } });
  const firstCommit = calls.find(call => call.url.includes(':commit')); assert.ok(firstCommit);
  const firstWrites = JSON.parse(String(firstCommit?.init?.body)).writes;
  assert.ok(firstWrites.some((write: any) => String(write.update?.name || '').endsWith(`/assessmentSafeguardCandidateReceipts/${caseId}`)));
  const candidateCalls = installMock({
    'users/stu-1': { role: 'student' },
    [`assessmentSafeguardCases/${caseId}`]: { ...caseRecord, fulfilment: { status: 'reported', employerUid: 'emp-1', details: 'Accessible assessment instructions and the approved alternative format were provided to the candidate.', reportedAt: '2026-12-22T00:00:00.000Z', attestationType: 'employer_delivery_attestation' } },
    'opportunities/opp-accommodation-delivery': { id: 'opp-accommodation-delivery', studentId: 'stu-1', employerId: 'emp-1', assessmentAccommodationCaseId: caseId },
  });
  await backend.executeRecruitmentTransition({ actorUid: 'stu-1', requestId: 'accommodation-confirm-1', action: 'CONFIRM_ASSESSMENT_ACCOMMODATION_FULFILMENT', payload: { caseId, confirmed: true, notes: 'The alternative format was received and works as described.' } });
  const candidateCommit = candidateCalls.find(call => call.url.includes(':commit')); assert.ok(candidateCommit);
  const candidateWrites = JSON.parse(String(candidateCommit?.init?.body)).writes;
  const candidateReceipt = candidateWrites.find((write: any) => String(write.update?.name || '').endsWith(`/assessmentSafeguardCandidateReceipts/${caseId}`));
  assert.equal(candidateReceipt.update.fields.fulfilment.mapValue.fields.status.stringValue, 'candidate_confirmed');
});

test('super admin adjudicates a candidate-disputed accommodation fulfilment and updates the candidate receipt', async () => {
  const crypto = await import('node:crypto');
  const caseId = crypto.createHash('sha256').update('assessment-safeguard:opp-accommodation-dispute:stu-1:accommodation:dispute-1').digest('hex');
  const calls = installMock({
    'users/admin-2': { role: 'super_admin' },
    'opportunities/opp-accommodation-dispute': { id: 'opp-accommodation-dispute', studentId: 'stu-1', employerId: 'emp-1', assessmentAccommodationCaseId: caseId },
    [`assessmentSafeguardCases/${caseId}`]: {
      id: caseId, requestType: 'accommodation', status: 'resolved', outcome: 'approved',
      opportunityId: 'opp-accommodation-dispute', studentId: 'stu-1', employerId: 'emp-1',
      fulfilment: { status: 'candidate_disputed', employerUid: 'emp-1', details: 'Employer delivery statement.', reportedAt: '2026-12-22T00:00:00.000Z', attestationType: 'employer_delivery_attestation', candidateUid: 'stu-1', candidateResponse: 'not_confirmed', candidateNotes: 'The approved alternative was not available.' },
    },
  });
  await backend.executeRecruitmentTransition({
    actorUid: 'admin-2', requestId: 'accommodation-dispute-1', action: 'RESOLVE_ASSESSMENT_ACCOMMODATION_DISPUTE',
    payload: { caseId, outcome: 'remediation_required', rationale: 'The candidate report and delivery record were reviewed independently; remediation and a documented follow-up are required.' },
  });
  const commit = calls.find(call => call.url.includes(':commit')); assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const caseWrite = writes.find((write: any) => String(write.update?.name || '').endsWith(`/assessmentSafeguardCases/${caseId}`));
  const receipt = writes.find((write: any) => String(write.update?.name || '').endsWith(`/assessmentSafeguardCandidateReceipts/${caseId}`));
  assert.equal(caseWrite.update.fields.fulfilment.mapValue.fields.disputeResolution.mapValue.fields.outcome.stringValue, 'remediation_required');
  assert.equal(receipt.update.fields.fulfilment.mapValue.fields.disputeResolution.mapValue.fields.adjudicatorUid.stringValue, 'admin-2');
});

test('original assessment reviewer cannot adjudicate the accommodation fulfilment dispute', async () => {
  const crypto = await import('node:crypto');
  const caseId = crypto.createHash('sha256').update('assessment-safeguard:opp-accommodation-dispute:stu-1:accommodation:dispute-1').digest('hex');
  installMock({
    'users/admin-2': { role: 'super_admin' },
    'opportunities/opp-accommodation-dispute': { id: 'opp-accommodation-dispute', studentId: 'stu-1', employerId: 'emp-1', assessmentAccommodationCaseId: caseId },
    [`assessmentSafeguardCases/${caseId}`]: {
      id: caseId, requestType: 'accommodation', status: 'resolved', outcome: 'approved',
      opportunityId: 'opp-accommodation-dispute', studentId: 'stu-1', employerId: 'emp-1', originalReviewerUid: 'admin-2',
      fulfilment: { status: 'candidate_disputed', employerUid: 'emp-1', candidateUid: 'stu-1', details: 'Delivery report.', reportedAt: '2026-12-22T00:00:00.000Z', attestationType: 'employer_delivery_attestation', candidateResponse: 'not_confirmed' },
    },
  });
  await assert.rejects(
    () => backend.executeRecruitmentTransition({ actorUid: 'admin-2', requestId: 'dispute-reviewer-denied-1', action: 'RESOLVE_ASSESSMENT_ACCOMMODATION_DISPUTE', payload: { caseId, outcome: 'remediation_required', rationale: 'This reviewer must not adjudicate their own assessment delivery dispute.' } }),
    /original assessment reviewer cannot adjudicate/
  );
});

test('only a super admin can adjudicate an accommodation dispute and an adjudication cannot be repeated', async () => {
  const crypto = await import('node:crypto');
  const caseId = crypto.createHash('sha256').update('assessment-safeguard:opp-accommodation-dispute:stu-1:accommodation:dispute-1').digest('hex');
  installMock({ 'users/emp-1': { role: 'employer' } });
  await assert.rejects(
    () => backend.executeRecruitmentTransition({ actorUid: 'emp-1', requestId: 'dispute-denied-1', action: 'RESOLVE_ASSESSMENT_ACCOMMODATION_DISPUTE', payload: { caseId, outcome: 'remediation_required', rationale: 'This review rationale is sufficiently long to pass the client-side length check.' } }),
    /not authorized/
  );
  const calls = installMock({
    'users/admin-2': { role: 'super_admin' },
    'opportunities/opp-accommodation-dispute': { id: 'opp-accommodation-dispute', studentId: 'stu-1', employerId: 'emp-1', assessmentAccommodationCaseId: caseId },
    [`assessmentSafeguardCases/${caseId}`]: {
      id: caseId, requestType: 'accommodation', status: 'resolved', outcome: 'approved',
      opportunityId: 'opp-accommodation-dispute', studentId: 'stu-1', employerId: 'emp-1',
      fulfilment: { status: 'candidate_disputed', employerUid: 'emp-1', candidateUid: 'stu-1', details: 'Delivery report.', reportedAt: '2026-12-22T00:00:00.000Z', attestationType: 'employer_delivery_attestation', candidateResponse: 'not_confirmed', disputeResolution: { outcome: 'remediation_required', rationale: 'Already reviewed.', adjudicatorUid: 'admin-1', adjudicatedAt: '2026-12-22T00:00:00.000Z', independentReview: true } },
    },
  });
  await assert.rejects(
    () => backend.executeRecruitmentTransition({ actorUid: 'admin-2', requestId: 'dispute-repeat-1', action: 'RESOLVE_ASSESSMENT_ACCOMMODATION_DISPUTE', payload: { caseId, outcome: 'delivery_confirmed', rationale: 'A second adjudication should not overwrite the first immutable outcome.' } }),
    /already been adjudicated/
  );
  assert.equal(calls.filter(call => call.url.includes(':commit')).length, 0);
});

test('original assessment reviewer cannot adjudicate a candidate accommodation delivery dispute', async () => {
  const crypto = await import('node:crypto');
  const caseId = crypto.createHash('sha256').update('assessment-safeguard:opp-reviewer-dispute:stu-1:accommodation:reviewer-dispute-1').digest('hex');
  installMock({
    'users/reviewer-1': { role: 'super_admin' },
    'opportunities/opp-reviewer-dispute': { id: 'opp-reviewer-dispute', studentId: 'stu-1', employerId: 'emp-1', assessmentAccommodationCaseId: caseId },
    [`assessmentSafeguardCases/${caseId}`]: {
      id: caseId, requestType: 'accommodation', status: 'resolved', outcome: 'approved',
      opportunityId: 'opp-reviewer-dispute', studentId: 'stu-1', employerId: 'emp-1', originalReviewerUid: 'reviewer-1',
      fulfilment: { status: 'candidate_disputed', employerUid: 'emp-1', candidateUid: 'stu-1', details: 'Delivery report.', candidateResponse: 'not_confirmed' },
    },
  });
  await assert.rejects(
    () => backend.executeRecruitmentTransition({ actorUid: 'reviewer-1', requestId: 'reviewer-dispute-1', action: 'RESOLVE_ASSESSMENT_ACCOMMODATION_DISPUTE', payload: { caseId, outcome: 'remediation_required', rationale: 'The adjudicator must be independent of the original assessment review.' } }),
    /original assessment reviewer cannot adjudicate/
  );
});

test('candidate accommodation and appeal requests are bound to their own opportunity', async () => {
  const calls = installMock({
    'users/stu-1': { role: 'student' },
    'opportunities/opp-accommodation': { id: 'opp-accommodation', studentId: 'stu-1', employerId: 'emp-1', campaignId: 'camp-1', stage: 'assessment_pending' },
  });
  await backend.executeRecruitmentTransition({
    actorUid: 'stu-1', requestId: 'accommodation-001', action: 'SUBMIT_ASSESSMENT_SAFEGUARD_REQUEST',
    payload: { opportunityId: 'opp-accommodation', requestType: 'accommodation', category: 'accessibility', details: 'Please provide an accessible alternative format for the assessment prompt.' },
  });
  const commit = calls.find(call => call.url.includes(':commit')); assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  assert.ok(writes.some((write: any) => String(write.update?.name || '').includes('/assessmentSafeguardCases/')));
  assert.equal(writes.find((write: any) => String(write.update?.name || '').endsWith('/opportunities/opp-accommodation')).update.fields.assessmentAccommodationStatus.stringValue, 'submitted');
});

test('assessment appeal resolution creates a candidate-owned rationale receipt', async () => {
  const crypto = await import('node:crypto');
  const caseId = crypto.createHash('sha256').update('assessment-safeguard:opp-appeal-receipt:stu-1:appeal:appeal-receipt-1').digest('hex');
  const calls = installMock({
    'users/admin-2': { role: 'super_admin' },
    'opportunities/opp-appeal-receipt': { id: 'opp-appeal-receipt', studentId: 'stu-1', employerId: 'emp-1', assessmentAppealCaseId: caseId },
    [`assessmentSafeguardCases/${caseId}`]: { id: caseId, requestType: 'appeal', status: 'submitted', opportunityId: 'opp-appeal-receipt', studentId: 'stu-1', employerId: 'emp-1', originalReviewerUid: 'emp-1' },
  });
  await backend.executeRecruitmentTransition({
    actorUid: 'admin-2', requestId: 'appeal-receipt-resolve-1', action: 'RESOLVE_ASSESSMENT_APPEAL',
    payload: { caseId, outcome: 'upheld', rationale: 'The original review is upheld after an independent review of the submitted evidence and process record.' },
  });
  const commit = calls.find(call => call.url.includes(':commit')); assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const receipt = writes.find((write: any) => String(write.update?.name || '').endsWith(`/assessmentSafeguardCandidateReceipts/${caseId}`));
  assert.ok(receipt, 'candidate receipt must be committed atomically with the case and opportunity');
  assert.equal(receipt.update.fields.studentId.stringValue, 'stu-1');
  assert.equal(receipt.update.fields.rationale.stringValue, 'The original review is upheld after an independent review of the submitted evidence and process record.');
});

test('assessment appeal adjudication requires a different super admin from the original reviewer', async () => {
  const crypto = await import('node:crypto');
  const caseId = crypto.createHash('sha256').update('assessment-safeguard:opp-appeal:stu-1:appeal:appeal-submit-1').digest('hex');
  const calls = installMock({
    'users/admin-2': { role: 'super_admin' },
    'opportunities/opp-appeal': { id: 'opp-appeal', studentId: 'stu-1', employerId: 'emp-1', assessmentAppealCaseId: caseId, assessmentReviewedBy: 'emp-1' },
    [`assessmentSafeguardCases/${caseId}`]: { id: caseId, requestType: 'appeal', status: 'submitted', opportunityId: 'opp-appeal', studentId: 'stu-1', employerId: 'emp-1', originalReviewerUid: 'emp-1' },
  });
  await backend.executeRecruitmentTransition({
    actorUid: 'admin-2', requestId: 'appeal-resolve-001', action: 'RESOLVE_ASSESSMENT_APPEAL',
    payload: { caseId, outcome: 'process_remediation_required', rationale: 'The review record requires an independent process check before the candidate outcome is relied upon.' },
  });
  const commit = calls.find(call => call.url.includes(':commit')); assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const appeal = writes.find((write: any) => String(write.update?.name || '').endsWith(`/assessmentSafeguardCases/${caseId}`));
  assert.equal(appeal.update.fields.independentOfOriginalReviewer.booleanValue, true);
});


test('assessment review blocks reviewers who declare a conflict of interest', async () => {
  const crypto = await import('node:crypto');
  const responseHash = crypto.createHash('sha256').update('candidate response evidence').digest('hex');
  const submissionId = crypto.createHash('sha256').update('assessment:opp-conflict-review').digest('hex');
  installMock({
    'users/emp-1': { role: 'employer' },
    'employers/emp-1': { verificationStatus: 'verified' },
    'opportunities/opp-conflict-review': { id: 'opp-conflict-review', employerId: 'emp-1', studentId: 'stu-1', campaignId: 'camp-1', stage: 'assessment_completed', assessmentEvidenceHash: responseHash, consentedAt: '2026-12-21T12:00:00.000Z' },
    'students/stu-1': { campaignConsents: { 'camp-1': { status: 'approved', employerId: 'emp-1' } } },
    'campaigns/camp-1': { id: 'camp-1', employerId: 'emp-1' },
    'assessmentCalibrationSessions/cal-session-001': { id: 'cal-session-001', templateId: 'sample', rubricVersion: '1.1.0', participantUids: ['emp-1'], status: 'published' },
    'assessmentCalibrationAttendance/5996e2b1e3829a7dc0b44ab2613fc0cd30496b3c6a72f4013a2b57e22d2b4264': { id: '5996e2b1e3829a7dc0b44ab2613fc0cd30496b3c6a72f4013a2b57e22d2b4264', sessionId: 'cal-session-001', participantUid: 'emp-1', attestationType: 'participant_self_attestation' },
    'assessmentCalibrationExampleReviews/cal-session-001': { id: 'cal-session-001', templateId: 'sample', rubricVersion: '1.1.0', overallStatus: 'approved' },
    [`assessmentSubmissions/${submissionId}`]: { id: submissionId, opportunityId: 'opp-conflict-review', studentId: 'stu-1', employerId: 'emp-1', campaignId: 'camp-1', responseHash, status: 'pending_human_review', rubricSnapshot: { templateId: 'sample', version: '1.0.0', criteria: [{ id: 'a', weight: 100 }] } },
  });
  await assert.rejects(() => backend.executeRecruitmentTransition({
    actorUid: 'emp-1', requestId: 'conflict-review-001', action: 'REVIEW_ASSESSMENT',
    payload: { opportunityId: 'opp-conflict-review', decision: 'pass', notes: 'Review notes with sufficient detail.', conflictDeclaration: 'conflict', calibrationAcknowledged: true, calibrationSessionId: 'cal-session-001', criterionScores: [{ criterionId: 'a', score: 5, evidenceNotes: 'Specific response evidence supports this rating.' }] },
  }), /conflicted reviewers must not assess/);
});


test('super admin can record an accommodation response against the original candidate case', async () => {
  const crypto = await import('node:crypto');
  const caseId = crypto.createHash('sha256').update('assessment-safeguard:opp-accommodation:stu-1:accommodation:accommodation-001').digest('hex');
  const calls = installMock({
    'users/admin-3': { role: 'super_admin' },
    'opportunities/opp-accommodation': { id: 'opp-accommodation', studentId: 'stu-1', employerId: 'emp-1', assessmentAccommodationCaseId: caseId },
    [`assessmentSafeguardCases/${caseId}`]: { id: caseId, requestType: 'accommodation', status: 'submitted', opportunityId: 'opp-accommodation', studentId: 'stu-1', employerId: 'emp-1' },
  });
  await backend.executeRecruitmentTransition({
    actorUid: 'admin-3', requestId: 'accommodation-resolve-001', action: 'RESOLVE_ASSESSMENT_ACCOMMODATION',
    payload: { caseId, outcome: 'alternative_offered', rationale: 'An equivalent accessible assessment format has been offered and the candidate can confirm the arrangement before proceeding.' },
  });
  const commit = calls.find(call => call.url.includes(':commit')); assert.ok(commit);
  const writes = JSON.parse(String(commit?.init?.body)).writes;
  const opportunity = writes.find((write: any) => String(write.update?.name || '').endsWith('/opportunities/opp-accommodation'));
  assert.equal(opportunity.update.fields.assessmentAccommodationStatus.stringValue, 'resolved');
  assert.equal(opportunity.update.fields.assessmentAccommodationOutcome.stringValue, 'alternative_offered');
});
