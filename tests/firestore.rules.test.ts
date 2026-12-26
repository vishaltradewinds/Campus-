import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment, type RulesTestContext } from '@firebase/rules-unit-testing';
import { doc, getDocs, getDoc, collection, query, setDoc, updateDoc, deleteDoc, where } from 'firebase/firestore';

const projectId = 'nexustalent-rules-test';
let testEnv: RulesTestEnvironment;

async function seed(data: Record<string, Record<string, unknown>>) {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    for (const [path, value] of Object.entries(data)) {
      const [collectionName, documentId] = path.split('/');
      await setDoc(doc(db, collectionName, documentId), value);
    }
  });
}

function roleContext(uid: string, role: 'student' | 'institution' | 'employer' | 'super_admin'): RulesTestContext {
  return testEnv.authenticatedContext(uid, { role });
}

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

test('employer global discovery query is restricted to verified employers', async () => {
  const employer = roleContext('employer-1', 'employer');
  await seed({
    'employers/employer-1': { id: 'employer-1', name: 'Owner Employer', verificationStatus: 'pending' },
    'employers/verified-employer': { id: 'verified-employer', name: 'Verified Employer', verificationStatus: 'verified' },
  });

  const db = employer.firestore();
  const verified = await assertSucceeds(getDocs(query(collection(db, 'employers'), where('verificationStatus', '==', 'verified'))));
  assert.equal(verified.size, 1);
  assert.equal(verified.docs[0].id, 'verified-employer');
  await assertFails(getDocs(query(collection(db, 'employers'))));
});

test('student cannot alter platform verification fields', async () => {
  const student = roleContext('student-1', 'student');
  await seed({
    'students/student-1': {
      id: 'student-1', name: 'Student', institutionId: 'inst-1',
      platformVerificationStatus: 'pending', institutionVerificationStatus: 'pending', availability: 'actively_seeking',
    },
  });

  const db = student.firestore();
  await assertSucceeds(updateDoc(doc(db, 'students', 'student-1'), { availability: 'not_currently_available' }));
  await assertFails(updateDoc(doc(db, 'students', 'student-1'), { platformVerificationStatus: 'verified' }));
});

test('candidate projections are not client-writable', async () => {
  const student = roleContext('student-2', 'student');
  const db = student.firestore();
  await assertFails(setDoc(doc(db, 'candidateProfiles', 'profile-student-2'), {
    studentId: 'student-2', employerId: 'employer-1', email: 'should-not-write@example.test',
  }));
});

test('institution query can read only its own students and targeted campaigns', async () => {
  const institution = roleContext('institution-1', 'institution');
  await seed({
    'institutions/institution-1': { id: 'institution-1', name: 'Institution', empanelmentStatus: 'empanelled' },
    'students/student-owned': { id: 'student-owned', name: 'Owned Student', institutionId: 'institution-1' },
    'students/student-other': { id: 'student-other', name: 'Other Student', institutionId: 'other-institution' },
    'campaigns/campaign-targeted': { id: 'campaign-targeted', employerId: 'employer-1', targetedInstitutionIds: ['institution-1'] },
    'campaigns/campaign-other': { id: 'campaign-other', employerId: 'employer-2', targetedInstitutionIds: ['other-institution'] },
  });

  const db = institution.firestore();
  const students = await assertSucceeds(getDocs(query(collection(db, 'students'), where('institutionId', '==', 'institution-1'))));
  assert.deepEqual(students.docs.map(d => d.id), ['student-owned']);

  const campaigns = await assertSucceeds(getDocs(query(collection(db, 'campaigns'), where('targetedInstitutionIds', 'array-contains', 'institution-1'))));
  assert.deepEqual(campaigns.docs.map(d => d.id), ['campaign-targeted']);
});

test('institution cannot read an unrelated campaign by direct lookup', async () => {
  const institution = roleContext('institution-2', 'institution');
  await seed({
    'institutions/institution-2': { id: 'institution-2', name: 'Institution', empanelmentStatus: 'empanelled' },
    'campaigns/unrelated': { id: 'unrelated', employerId: 'employer-1', targetedInstitutionIds: ['other-institution'] },
  });

  await assertFails(getDoc(doc(institution.firestore(), 'campaigns', 'unrelated')));
});

after(async () => {
  await testEnv.cleanup();
});


test('candidate projection reads require current approved consent', async () => {
  const employer = roleContext('employer-1', 'employer');
  await seed({
    'employers/employer-1': { id: 'employer-1', verificationStatus: 'verified' },
    'students/student-1': {
      id: 'student-1',
      campaignConsents: { 'campaign-1': { status: 'denied' } },
    },
    'candidateProfiles/profile-1': {
      studentId: 'student-1',
      employerId: 'employer-1',
      campaignId: 'campaign-1',
    },
  });
  await assertFails(getDoc(doc(employer.firestore(), 'candidateProfiles', 'profile-1')));
  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'students', 'student-1'), {
      id: 'student-1',
      campaignConsents: { 'campaign-1': { status: 'approved', employerId: 'employer-1', updatedAt: '2026-12-25T00:00:00.000Z' } },
    });
  });
  await testEnv.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), 'candidateProfiles', 'profile-1'), {
      consentUpdatedAt: '2026-12-25T00:00:00.000Z',
    });
  });
  await assertSucceeds(getDoc(doc(employer.firestore(), 'candidateProfiles', 'profile-1')));
});


test('candidate projection reads reject consent granted to a different employer', async () => {
  const employer = roleContext('employer-1', 'employer');
  await seed({
    'employers/employer-1': { id: 'employer-1', verificationStatus: 'verified' },
    'students/student-cross-employer': {
      id: 'student-cross-employer',
      campaignConsents: { 'campaign-1': { status: 'approved', employerId: 'employer-2' } },
    },
    'candidateProfiles/profile-cross-employer': {
      studentId: 'student-cross-employer',
      employerId: 'employer-1',
      campaignId: 'campaign-1',
    },
  });
  await assertFails(getDoc(doc(employer.firestore(), 'candidateProfiles', 'profile-cross-employer')));
});

test('clients cannot directly mutate recruitment workflow collections', async () => {
  const employer = roleContext('employer-1', 'employer');
  const db = employer.firestore();
  await assertFails(setDoc(doc(db, 'requirements', 'req-1'), { id: 'req-1', employerId: 'employer-1' }));
  await assertFails(setDoc(doc(db, 'campaigns', 'camp-1'), { id: 'camp-1', employerId: 'employer-1' }));
  await assertFails(setDoc(doc(db, 'calls', 'call-1'), { id: 'call-1', employerId: 'employer-1', institutionId: 'inst-1' }));
  await assertFails(setDoc(doc(db, 'opportunities', 'opp-1'), { id: 'opp-1', employerId: 'employer-1', studentId: 'student-1' }));
});


test('Career Passport evidence is readable only by its student or super admin and is never client-writable', async () => {
  const student = roleContext('student-evidence', 'student');
  const otherStudent = roleContext('student-other', 'student');
  await seed({
    'careerEvidence/evidence-1': { id: 'evidence-1', studentId: 'student-evidence', status: 'submitted', claimType: 'education' },
  });
  await assertSucceeds(getDoc(doc(student.firestore(), 'careerEvidence', 'evidence-1')));
  await assertFails(getDoc(doc(otherStudent.firestore(), 'careerEvidence', 'evidence-1')));
  await assertFails(setDoc(doc(student.firestore(), 'careerEvidence', 'evidence-2'), { studentId: 'student-evidence', status: 'verified' }));
  await assertFails(updateDoc(doc(student.firestore(), 'careerEvidence', 'evidence-1'), { status: 'verified' }));
});


test('authoritative Firestore role grants admin access without a token claim', async () => {
  await seed({
    'users/stored-admin': { role: 'super_admin' },
    'users/target-user': { role: 'student' },
    'system/restricted': { value: 'protected' },
  });

  const storedRoleOnly = testEnv.authenticatedContext('stored-admin').firestore();
  await assertSucceeds(getDoc(doc(storedRoleOnly, 'system', 'restricted')));
  await assertFails(updateDoc(doc(storedRoleOnly, 'users', 'target-user'), { role: 'super_admin' }));

  const claimAndStoredRole = roleContext('stored-admin', 'super_admin').firestore();
  await assertSucceeds(getDoc(doc(claimAndStoredRole, 'system', 'restricted')));
  await assertFails(updateDoc(doc(claimAndStoredRole, 'users', 'target-user'), { role: 'super_admin' }));
});

test('stale super_admin token loses access immediately after authoritative role demotion', async () => {
  await seed({
    'users/demoted-admin': { role: 'employer' },
    'system/restricted-after-demotion': { value: 'protected' },
  });
  const staleAdminToken = testEnv.authenticatedContext('demoted-admin', { role: 'super_admin' }).firestore();
  await assertFails(getDoc(doc(staleAdminToken, 'system', 'restricted-after-demotion')));
});

test('users cannot forge role or Firebase identity synchronization status', async () => {
  await seed({ 'users/self-role': { role: 'student', identityClaimsStatus: 'pending' } });
  const self = testEnv.authenticatedContext('self-role', { role: 'student' }).firestore();
  await assertFails(updateDoc(doc(self, 'users', 'self-role'), { role: 'employer' }));
  await assertFails(updateDoc(doc(self, 'users', 'self-role'), { identityClaimsStatus: 'synchronized' }));
});

test('stored ordinary role can satisfy hasRole when token role claim is absent', async () => {
  await seed({
    'users/stored-employer': { role: 'employer' },
  });
  const storedRoleOnly = testEnv.authenticatedContext('stored-employer').firestore();
  await assertSucceeds(setDoc(doc(storedRoleOnly, 'employers', 'stored-employer'), {
    id: 'stored-employer',
    name: 'Stored-role employer',
  }));
});



test('super-admin cannot bypass the audited role lifecycle with direct Firestore writes', async () => {
  await seed({ 'users/root-admin': { role: 'super_admin' }, 'users/target-role': { role: 'student' } });
  const admin = roleContext('root-admin', 'super_admin').firestore();
  await assertFails(updateDoc(doc(admin, 'users', 'target-role'), { role: 'super_admin' }));
  await assertFails(updateDoc(doc(admin, 'users', 'target-role'), { role: 'employer' }));
});

test('employer self-enrollment cannot forge verification or tier fields', async () => {
  const pending = roleContext('employer-pending', 'employer').firestore();
  await assertSucceeds(setDoc(doc(pending, 'employers', 'employer-pending'), { id: 'employer-pending', name: 'Pending employer', verificationStatus: 'pending' }));
  const verified = roleContext('employer-forged', 'employer').firestore();
  await assertFails(setDoc(doc(verified, 'employers', 'employer-forged'), { name: 'Forged employer', verificationStatus: 'verified' }));
  const tiered = roleContext('employer-tier', 'employer').firestore();
  await assertFails(setDoc(doc(tiered, 'employers', 'employer-tier'), { name: 'Forged tier', verificationStatus: 'pending', tier: 'Tier-1' }));
  const adminFlag = roleContext('employer-admin', 'employer').firestore();
  await assertFails(setDoc(doc(adminFlag, 'employers', 'employer-admin'), { name: 'Forged admin', verifiedByAdmin: true }));
});

test('institution self-enrollment cannot forge empanelment or tier fields', async () => {
  const pending = roleContext('institution-pending', 'institution').firestore();
  await assertSucceeds(setDoc(doc(pending, 'institutions', 'institution-pending'), { id: 'institution-pending', name: 'Pending institution', empanelmentStatus: 'pending' }));
  const empanelled = roleContext('institution-forged', 'institution').firestore();
  await assertFails(setDoc(doc(empanelled, 'institutions', 'institution-forged'), { name: 'Forged institution', empanelmentStatus: 'empanelled' }));
  const tiered = roleContext('institution-tier', 'institution').firestore();
  await assertFails(setDoc(doc(tiered, 'institutions', 'institution-tier'), { name: 'Forged tier', empanelmentStatus: 'pending', tier: 'Tier-1' }));
  const adminFlag = roleContext('institution-admin', 'institution').firestore();
  await assertFails(setDoc(doc(adminFlag, 'institutions', 'institution-admin'), { name: 'Forged admin', verifiedByAdmin: true }));
});

test('student cannot seed protected verification, consent, evidence or placement state on create', async () => {
  const safe = roleContext('student-safe', 'student').firestore();
  await assertSucceeds(setDoc(doc(safe, 'students', 'student-safe'), { name: 'Safe student', availability: 'actively_seeking' }));
  const verified = roleContext('student-verified', 'student').firestore();
  await assertFails(setDoc(doc(verified, 'students', 'student-verified'), { name: 'Forged verification', platformVerificationStatus: 'verified' }));
  const consent = roleContext('student-consent', 'student').firestore();
  await assertFails(setDoc(doc(consent, 'students', 'student-consent'), { name: 'Forged consent', campaignConsents: { 'camp-1': { status: 'approved', employerId: 'employer-1' } } }));
  const evidence = roleContext('student-evidence', 'student').firestore();
  await assertFails(setDoc(doc(evidence, 'students', 'student-evidence'), { name: 'Forged evidence', evidenceIds: ['evidence-forged'] }));
  const placement = roleContext('student-placement', 'student').firestore();
  await assertFails(setDoc(doc(placement, 'students', 'student-placement'), { name: 'Forged placement', placementStatus: 'placed', placedCompany: 'Fake Corp', placedSalaryLPA: 30 }));
});


test('only empanelled institutions can read associated student and recruitment records', async () => {
  const uid = 'institution-read-boundary';
  await seed({
    'students/student-owned-by-institution': { id: 'student-owned-by-institution', institutionId: uid },
    'students/student-offer-owned-by-institution': {
      id: 'student-offer-owned-by-institution',
      campaignConsents: { 'campaign-offer-institution': { status: 'approved', employerId: 'employer-offer' } },
    },
    'offers/offer-owned-by-institution': {
      id: 'offer-owned-by-institution', institutionId: uid, employerId: 'employer-offer',
      studentId: 'student-offer-owned-by-institution', campaignId: 'campaign-offer-institution',
    },
    'campaigns/campaign-targeted-to-institution': { id: 'campaign-targeted-to-institution', targetedInstitutionIds: [uid] },
    'campaigns/campaign-with-candidate-privacy-leak': { id: 'campaign-with-candidate-privacy-leak', targetedInstitutionIds: [uid], candidateOpportunities: [{ studentName: 'Private Candidate' }] },
    'calls/call-owned-by-institution': { id: 'call-owned-by-institution', institutionId: uid },
    'opportunities/opportunity-owned-by-institution': { id: 'opportunity-owned-by-institution', institutionId: uid, employerId: 'employer-1', studentId: 'student-1', stage: 'invited' },
  });
  const paths = [
    ['students', 'student-owned-by-institution'],
    ['offers', 'offer-owned-by-institution'],
    ['campaigns', 'campaign-targeted-to-institution'],
    ['campaigns', 'campaign-with-candidate-privacy-leak'],
    ['calls', 'call-owned-by-institution'],
    ['opportunities', 'opportunity-owned-by-institution'],
  ] as const;

  for (const status of ['pending', 'rejected'] as const) {
    await seed({ [`institutions/${uid}`]: { id: uid, empanelmentStatus: status } });
    const db = roleContext(uid, 'institution').firestore();
    for (const [collectionName, documentId] of paths) {
      await assertFails(getDoc(doc(db, collectionName, documentId)));
    }
    await assertFails(getDocs(query(collection(db, 'students'), where('institutionId', '==', uid))));
    await assertFails(getDocs(query(collection(db, 'campaigns'), where('targetedInstitutionIds', 'array-contains', uid))));
  }

  await testEnv.withSecurityRulesDisabled(async context => {
    await deleteDoc(doc(context.firestore(), 'institutions', uid));
  });
  const missingDb = roleContext(uid, 'institution').firestore();
  for (const [collectionName, documentId] of paths) {
    await assertFails(getDoc(doc(missingDb, collectionName, documentId)));
  }
  await assertFails(getDocs(query(collection(missingDb, 'students'), where('institutionId', '==', uid))));
  await assertFails(getDocs(query(collection(missingDb, 'campaigns'), where('targetedInstitutionIds', 'array-contains', uid))));

  await seed({ [`institutions/${uid}`]: { id: uid, empanelmentStatus: 'empanelled' } });
  const empanelledDb = roleContext(uid, 'institution').firestore();
  for (const [collectionName, documentId] of paths) {
    if (collectionName === 'campaigns' && documentId === 'campaign-with-candidate-privacy-leak') {
      await assertFails(getDoc(doc(empanelledDb, collectionName, documentId)));
    } else {
      await assertSucceeds(getDoc(doc(empanelledDb, collectionName, documentId)));
    }
  }
  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'campaigns', 'campaign-with-candidate-privacy-leak'), {
      id: 'campaign-with-candidate-privacy-leak', targetedInstitutionIds: [uid], title: 'Scrubbed campaign',
    });
  });
  await assertSucceeds(getDoc(doc(empanelledDb, 'campaigns', 'campaign-with-candidate-privacy-leak')));
  await assertSucceeds(getDocs(query(collection(empanelledDb, 'students'), where('institutionId', '==', uid))));
  await assertSucceeds(getDocs(query(collection(empanelledDb, 'campaigns'), where('targetedInstitutionIds', 'array-contains', uid))));
});

test('institution student verification writes require current empanelment and remain field-limited', async () => {
  const uid = 'institution-write-boundary';
  await seed({
    'students/student-verification-target': { id: 'student-verification-target', institutionId: uid, institutionVerificationStatus: 'pending' },
  });
  for (const status of ['pending', 'rejected'] as const) {
    await seed({ [`institutions/${uid}`]: { id: uid, empanelmentStatus: status } });
    const db = roleContext(uid, 'institution').firestore();
    await assertFails(updateDoc(doc(db, 'students', 'student-verification-target'), { institutionVerificationStatus: 'verified', verificationNotes: 'reviewed' }));
  }
  await testEnv.withSecurityRulesDisabled(async context => {
    await deleteDoc(doc(context.firestore(), 'institutions', uid));
  });
  const missingDb = roleContext(uid, 'institution').firestore();
  await assertFails(updateDoc(doc(missingDb, 'students', 'student-verification-target'), { institutionVerificationStatus: 'verified' }));

  await seed({ [`institutions/${uid}`]: { id: uid, empanelmentStatus: 'empanelled' } });
  const empanelledDb = roleContext(uid, 'institution').firestore();
  await assertSucceeds(updateDoc(doc(empanelledDb, 'students', 'student-verification-target'), { institutionVerificationStatus: 'verified', verificationNotes: 'reviewed' }));
  await assertFails(updateDoc(doc(empanelledDb, 'students', 'student-verification-target'), { institutionVerificationStatus: 'verified', platformVerificationStatus: 'verified' }));
});

test('candidate profile reads require a verified employer and current campaign consent', async () => {
  const uid = 'employer-profile-boundary';
  await seed({
    'students/student-profile-boundary': {
      id: 'student-profile-boundary',
      campaignConsents: { 'campaign-profile-boundary': { status: 'approved', employerId: uid, updatedAt: '2026-12-25T00:00:00.000Z' } },
    },
    'candidateProfiles/profile-boundary': { studentId: 'student-profile-boundary', employerId: uid, campaignId: 'campaign-profile-boundary', consentUpdatedAt: '2026-12-25T00:00:00.000Z', name: 'Candidate' },
    'offers/offer-profile-boundary': { id: 'offer-profile-boundary', studentId: 'student-profile-boundary', employerId: uid, campaignId: 'campaign-profile-boundary', salaryLPA: 9 },
  });

  for (const status of ['pending', 'rejected'] as const) {
    await seed({ [`employers/${uid}`]: { id: uid, verificationStatus: status } });
    const db = roleContext(uid, 'employer').firestore();
    await assertFails(getDoc(doc(db, 'candidateProfiles', 'profile-boundary')));
    await assertFails(getDocs(query(collection(db, 'candidateProfiles'), where('employerId', '==', uid), where('studentId', '==', 'student-profile-boundary'))));
    await assertFails(getDoc(doc(db, 'offers', 'offer-profile-boundary')));
  }
  await testEnv.withSecurityRulesDisabled(async context => {
    await deleteDoc(doc(context.firestore(), 'employers', uid));
  });
  const pendingDb = roleContext(uid, 'employer').firestore();
  await assertFails(getDoc(doc(pendingDb, 'candidateProfiles', 'profile-boundary')));
  await assertFails(getDocs(query(collection(pendingDb, 'candidateProfiles'), where('employerId', '==', uid))));
  await assertFails(getDoc(doc(pendingDb, 'offers', 'offer-profile-boundary')));

  await seed({ [`employers/${uid}`]: { id: uid, verificationStatus: 'verified' } });
  const verifiedDb = roleContext(uid, 'employer').firestore();
  await assertSucceeds(getDoc(doc(verifiedDb, 'candidateProfiles', 'profile-boundary')));
  await assertSucceeds(getDoc(doc(verifiedDb, 'offers', 'offer-profile-boundary')));
  const visible = await assertSucceeds(getDocs(query(collection(verifiedDb, 'candidateProfiles'), where('employerId', '==', uid), where('studentId', '==', 'student-profile-boundary'), where('campaignId', '==', 'campaign-profile-boundary'), where('consentUpdatedAt', '==', '2026-12-25T00:00:00.000Z'))));
  assert.equal(visible.size, 1);

  await testEnv.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), 'students', 'student-profile-boundary'), {
      campaignConsents: { 'campaign-profile-boundary': { status: 'denied', employerId: uid } },
    });
  });
  await assertFails(getDoc(doc(verifiedDb, 'candidateProfiles', 'profile-boundary')));
  await assertFails(getDoc(doc(verifiedDb, 'offers', 'offer-profile-boundary')));
});

test('employer opportunity reads are blocked until the student explicitly consents', async () => {
  const uid = 'employer-opportunity-boundary';
  await seed({
    [`employers/${uid}`]: { id: uid, verificationStatus: 'verified' },
    'students/student-opportunity-boundary': { id: 'student-opportunity-boundary', institutionId: 'institution-opp' },
    'campaigns/campaign-with-legacy-candidate-data': {
      id: 'campaign-with-legacy-candidate-data', employerId: uid,
      candidateOpportunities: [{ studentId: 'student-opportunity-boundary', studentName: 'Private Candidate' }],
    },
    'opportunities/opportunity-pre-consent': {
      id: 'opportunity-pre-consent', employerId: uid, studentId: 'student-opportunity-boundary',
      institutionId: 'institution-opp', campaignId: 'campaign-opp', stage: 'invited',
    },
  });
  const employerDb = roleContext(uid, 'employer').firestore();
  await assertFails(getDoc(doc(employerDb, 'campaigns', 'campaign-with-legacy-candidate-data')));
  await assertFails(getDoc(doc(employerDb, 'opportunities', 'opportunity-pre-consent')));
  await assertFails(getDocs(query(collection(employerDb, 'opportunities'), where('employerId', '==', uid), where('studentId', '==', 'student-opportunity-boundary'))));

  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'campaigns', 'campaign-with-legacy-candidate-data'), {
      id: 'campaign-with-legacy-candidate-data', employerId: uid, title: 'Safe campaign after legacy PII scrub',
    });
    await updateDoc(doc(context.firestore(), 'students', 'student-opportunity-boundary'), {
      campaignConsents: { 'campaign-opp': { status: 'approved', employerId: uid } },
    });
    await updateDoc(doc(context.firestore(), 'opportunities', 'opportunity-pre-consent'), {
      stage: 'assessment_pending', consentedAt: '2026-12-21T12:00:00.000Z',
    });
  });
  await assertSucceeds(getDoc(doc(employerDb, 'campaigns', 'campaign-with-legacy-candidate-data')));
  await assertSucceeds(getDoc(doc(employerDb, 'opportunities', 'opportunity-pre-consent')));
  const visible = await assertSucceeds(getDocs(query(collection(employerDb, 'opportunities'), where('employerId', '==', uid), where('studentId', '==', 'student-opportunity-boundary'), where('campaignId', '==', 'campaign-opp'), where('consentedAt', '!=', null), where('stage', 'in', ['assessment_pending', 'assessment_completed', 'shortlisted', 'interviewing', 'offered', 'accepted', 'joined']))));
  assert.equal(visible.size, 1);

  await testEnv.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), 'students', 'student-opportunity-boundary'), {
      campaignConsents: { 'campaign-opp': { status: 'denied', employerId: uid } },
    });
  });
  await assertFails(getDoc(doc(employerDb, 'opportunities', 'opportunity-pre-consent')));
  await assertFails(getDocs(query(collection(employerDb, 'opportunities'), where('employerId', '==', uid))));
});

test('pending, rejected, and missing employers cannot read their own requirements or calls', async () => {
  const uid = 'employer-owned-read-boundary';
  await seed({
    [`requirements/requirement-owned-by-employer`]: { id: 'requirement-owned-by-employer', employerId: uid, title: 'Private draft requirement' },
    [`calls/call-owned-by-employer`]: { id: 'call-owned-by-employer', employerId: uid, institutionId: 'institution-1', role: 'Engineer' },
  });

  for (const status of ['pending', 'rejected'] as const) {
    await seed({ [`employers/${uid}`]: { id: uid, verificationStatus: status } });
    const db = roleContext(uid, 'employer').firestore();
    await assertFails(getDoc(doc(db, 'requirements', 'requirement-owned-by-employer')));
    await assertFails(getDoc(doc(db, 'calls', 'call-owned-by-employer')));
    await assertFails(getDocs(query(collection(db, 'requirements'), where('employerId', '==', uid))));
    await assertFails(getDocs(query(collection(db, 'calls'), where('employerId', '==', uid))));
  }

  await testEnv.withSecurityRulesDisabled(async context => {
    await deleteDoc(doc(context.firestore(), 'employers', uid));
  });
  const missingDb = roleContext(uid, 'employer').firestore();
  await assertFails(getDoc(doc(missingDb, 'requirements', 'requirement-owned-by-employer')));
  await assertFails(getDoc(doc(missingDb, 'calls', 'call-owned-by-employer')));
  await assertFails(getDocs(query(collection(missingDb, 'requirements'), where('employerId', '==', uid))));
  await assertFails(getDocs(query(collection(missingDb, 'calls'), where('employerId', '==', uid))));

  await seed({ [`employers/${uid}`]: { id: uid, verificationStatus: 'verified' } });
  const verifiedDb = roleContext(uid, 'employer').firestore();
  await assertSucceeds(getDoc(doc(verifiedDb, 'requirements', 'requirement-owned-by-employer')));
  await assertSucceeds(getDoc(doc(verifiedDb, 'calls', 'call-owned-by-employer')));
  const requirements = await assertSucceeds(getDocs(query(collection(verifiedDb, 'requirements'), where('employerId', '==', uid))));
  const calls = await assertSucceeds(getDocs(query(collection(verifiedDb, 'calls'), where('employerId', '==', uid))));
  assert.equal(requirements.size, 1);
  assert.equal(calls.size, 1);
});



test('assessment safeguard cases are readable only by the subject candidate and super admins', async () => {
  await seed({
    'assessmentSafeguardCases/case-privacy-001': { id: 'case-privacy-001', studentId: 'student-case-owner', employerId: 'employer-case-owner', requestType: 'appeal', status: 'submitted' },
    'employers/employer-case-owner': { id: 'employer-case-owner', verificationStatus: 'verified' },
    'users/admin-case-owner': { id: 'admin-case-owner', role: 'super_admin' },
  });
  const studentDb = roleContext('student-case-owner', 'student').firestore();
  const otherStudentDb = roleContext('student-case-other', 'student').firestore();
  const employerDb = roleContext('employer-case-owner', 'employer').firestore();
  const adminDb = roleContext('admin-case-owner', 'super_admin').firestore();
  await assertSucceeds(getDoc(doc(studentDb, 'assessmentSafeguardCases', 'case-privacy-001')));
  await assertFails(getDoc(doc(otherStudentDb, 'assessmentSafeguardCases', 'case-privacy-001')));
  await assertFails(getDoc(doc(employerDb, 'assessmentSafeguardCases', 'case-privacy-001')));
  await assertSucceeds(getDoc(doc(adminDb, 'assessmentSafeguardCases', 'case-privacy-001')));
  await assertFails(setDoc(doc(studentDb, 'assessmentSafeguardCases', 'forged-case'), { studentId: 'student-case-owner' }));
});

test('calibration attendance and shared-example reviews are restricted to listed verified participants and super admins', async () => {
  await seed({
    'assessmentCalibrationSessions/calibration-access-001': { id: 'calibration-access-001', participantUids: ['calibration-access-participant'], status: 'published' },
    'assessmentCalibrationAttendance/attendance-access-001': { id: 'attendance-access-001', sessionId: 'calibration-access-001', participantUid: 'calibration-access-participant', attestationType: 'participant_self_attestation' },
    'assessmentCalibrationExampleReviews/calibration-access-001': { id: 'calibration-access-001', sessionId: 'calibration-access-001', overallStatus: 'approved' },
    'employers/calibration-access-participant': { id: 'calibration-access-participant', verificationStatus: 'verified' },
    'employers/calibration-access-outsider': { id: 'calibration-access-outsider', verificationStatus: 'verified' },
    'users/calibration-access-admin': { id: 'calibration-access-admin', role: 'super_admin' },
  });
  const participantDb = roleContext('calibration-access-participant', 'employer').firestore();
  const outsiderDb = roleContext('calibration-access-outsider', 'employer').firestore();
  const adminDb = roleContext('calibration-access-admin', 'super_admin').firestore();
  await assertSucceeds(getDoc(doc(participantDb, 'assessmentCalibrationAttendance', 'attendance-access-001')));
  await assertFails(getDoc(doc(outsiderDb, 'assessmentCalibrationAttendance', 'attendance-access-001')));
  await assertSucceeds(getDoc(doc(adminDb, 'assessmentCalibrationAttendance', 'attendance-access-001')));
  await assertSucceeds(getDoc(doc(participantDb, 'assessmentCalibrationExampleReviews', 'calibration-access-001')));
  await assertFails(getDoc(doc(outsiderDb, 'assessmentCalibrationExampleReviews', 'calibration-access-001')));
  await assertSucceeds(getDoc(doc(adminDb, 'assessmentCalibrationExampleReviews', 'calibration-access-001')));
  await assertFails(setDoc(doc(participantDb, 'assessmentCalibrationAttendance', 'forged-attendance'), { participantUid: 'calibration-access-participant' }));
  await assertFails(setDoc(doc(adminDb, 'assessmentCalibrationExampleReviews', 'forged-review'), { overallStatus: 'approved' }));
});

test('assessment safeguard resolution receipts are readable only by their subject candidate', async () => {
  await seed({
    'assessmentSafeguardCandidateReceipts/receipt-owner-001': { id: 'receipt-owner-001', studentId: 'student-receipt-owner', opportunityId: 'opportunity-receipt-owner', requestType: 'appeal', outcome: 'upheld', rationale: 'The decision was independently reviewed.', resolvedAt: '2026-12-22T00:00:00.000Z' },
  });
  const ownerDb = roleContext('student-receipt-owner', 'student').firestore();
  const otherDb = roleContext('student-receipt-other', 'student').firestore();
  const employerDb = roleContext('receipt-employer', 'employer').firestore();
  const adminDb = roleContext('receipt-admin', 'super_admin').firestore();
  await assertSucceeds(getDoc(doc(ownerDb, 'assessmentSafeguardCandidateReceipts', 'receipt-owner-001')));
  const owned = await assertSucceeds(getDocs(query(collection(ownerDb, 'assessmentSafeguardCandidateReceipts'), where('studentId', '==', 'student-receipt-owner'))));
  assert.equal(owned.size, 1);
  await assertFails(getDoc(doc(otherDb, 'assessmentSafeguardCandidateReceipts', 'receipt-owner-001')));
  await assertFails(getDoc(doc(employerDb, 'assessmentSafeguardCandidateReceipts', 'receipt-owner-001')));
  await assertFails(getDoc(doc(adminDb, 'assessmentSafeguardCandidateReceipts', 'receipt-owner-001')));
  await assertFails(setDoc(doc(ownerDb, 'assessmentSafeguardCandidateReceipts', 'forged-receipt'), { studentId: 'student-receipt-owner' }));
});

test('identity claims pending denies role-based Firestore authorization until synchronized', async () => {
  await seed({
    'users/pending-employer': { id: 'pending-employer', role: 'identity_change_pending', identityClaimsStatus: 'pending' },
    'employers/pending-employer': { id: 'pending-employer', verificationStatus: 'verified' },
    'requirements/pending-role-requirement': { id: 'pending-role-requirement', employerId: 'pending-employer', status: 'open' },
  });
  const pendingEmployerDb = roleContext('pending-employer', 'employer').firestore();
  await assertFails(getDoc(doc(pendingEmployerDb, 'requirements', 'pending-role-requirement')));
  await assertFails(getDocs(query(collection(pendingEmployerDb, 'requirements'), where('employerId', '==', 'pending-employer'))));
});

test('calibration sessions are readable only by verified listed employer participants and super admins', async () => {
  await seed({
    'assessmentCalibrationSessions/calibration-privacy-001': { id: 'calibration-privacy-001', participantUids: ['calibration-participant'], status: 'published' },
    'employers/calibration-participant': { id: 'calibration-participant', verificationStatus: 'verified' },
    'employers/calibration-outsider': { id: 'calibration-outsider', verificationStatus: 'verified' },
    'users/calibration-admin': { id: 'calibration-admin', role: 'super_admin' },
  });
  const participantDb = roleContext('calibration-participant', 'employer').firestore();
  const outsiderDb = roleContext('calibration-outsider', 'employer').firestore();
  const adminDb = roleContext('calibration-admin', 'super_admin').firestore();
  await assertSucceeds(getDoc(doc(participantDb, 'assessmentCalibrationSessions', 'calibration-privacy-001')));
  await assertFails(getDoc(doc(outsiderDb, 'assessmentCalibrationSessions', 'calibration-privacy-001')));
  await assertSucceeds(getDoc(doc(adminDb, 'assessmentCalibrationSessions', 'calibration-privacy-001')));
  await assertFails(setDoc(doc(participantDb, 'assessmentCalibrationSessions', 'forged-calibration'), { participantUids: ['calibration-participant'] }));
});
