import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment, type RulesTestContext } from '@firebase/rules-unit-testing';
import { doc, getDocs, getDoc, collection, query, setDoc, updateDoc, where, orderBy, documentId, limit, startAfter } from 'firebase/firestore';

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

async function roleContext(uid: string, role: 'student' | 'institution' | 'employer' | 'super_admin'): Promise<RulesTestContext> {
  // Firestore rules deliberately ignore custom role claims; seed the current server-managed role record.
  const email = `${uid}@example.test`;
  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'users', uid), { uid, role, email });
  });
  return testEnv.authenticatedContext(uid, { email });
}

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

test('employer global discovery query is restricted to verified employers', async () => {
  const employer = await roleContext('employer-1', 'employer');
  await seed({
    'employers/employer-1': { id: 'employer-1', name: 'Owner Employer', verificationStatus: 'pending' },
    'employers/verified-employer': { id: 'verified-employer', name: 'Private Verified Employer', verificationStatus: 'verified', contactEmail: 'private@example.test', gstinOrCin: 'PRIVATE' },
    'publicEmployers/verified-employer': { id: 'verified-employer', name: 'Verified Employer', verificationStatus: 'verified', verified: true },
  });

  const db = employer.firestore();
  const verified = await assertSucceeds(getDocs(query(collection(db, 'publicEmployers'), where('verificationStatus', '==', 'verified'))));
  assert.equal(verified.size, 1);
  assert.equal(verified.docs[0].id, 'verified-employer');
  await assertFails(getDocs(query(collection(db, 'publicEmployers'))));
  await assertFails(getDoc(doc(db, 'employers', 'verified-employer')));
  await assertSucceeds(getDoc(doc(db, 'employers', 'employer-1')));
});

test('student cannot alter platform verification fields', async () => {
  const student = await roleContext('student-1', 'student');
  await seed({
    'students/student-1': {
      id: 'student-1', name: 'Student', institutionId: 'inst-1',
      platformVerificationStatus: 'pending', institutionVerificationStatus: 'pending', availability: 'actively_seeking',
    },
  });

  const db = student.firestore();
  await assertSucceeds(updateDoc(doc(db, 'students', 'student-1'), { name: 'Updated Student' }));
  await assertFails(updateDoc(doc(db, 'students', 'student-1'), { availability: 'not_currently_available' }));
  await assertFails(updateDoc(doc(db, 'students', 'student-1'), { platformVerificationStatus: 'verified' }));
  await assertFails(updateDoc(doc(db, 'students', 'student-1'), { skills: [{ name: 'React', badge: 'Gold', verifiedBy: 'Student' }] }));
  await assertFails(updateDoc(doc(db, 'students', 'student-1'), { placementStatus: 'placed', placedCompany: 'Fake Employer' }));
  await assertFails(updateDoc(doc(db, 'users', 'student-1'), { role: 'super_admin' }));
});

test('candidate projections are not client-writable', async () => {
  const student = await roleContext('student-2', 'student');
  const db = student.firestore();
  await assertFails(setDoc(doc(db, 'candidateProfiles', 'profile-student-2'), {
    studentId: 'student-2', employerId: 'employer-1', email: 'should-not-write@example.test',
  }));
});

test('institution query can read only its own students and targeted campaigns', async () => {
  const institution = await roleContext('institution-1', 'institution');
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
  const institution = await roleContext('institution-2', 'institution');
  await seed({
    'institutions/institution-2': { id: 'institution-2', name: 'Institution', empanelmentStatus: 'empanelled' },
    'campaigns/unrelated': { id: 'unrelated', employerId: 'employer-1', targetedInstitutionIds: ['other-institution'] },
  });

  await assertFails(getDoc(doc(institution.firestore(), 'campaigns', 'unrelated')));
});

after(async () => {
  await testEnv.cleanup();
});


test('candidate projection reads require matching current approved consent and scopes', async () => {
  const employer = await roleContext('employer-1', 'employer');
  const scope = { academicDataShared: false, skillBenchmarksShared: true, projectReposShared: false, contactInfoShared: false };
  await seed({
    'students/student-1': {
      id: 'student-1',
      campaignConsents: { 'campaign-1': { status: 'denied', employerId: 'employer-1', updatedAt: 'consent-v1', ...scope } },
    },
    'candidateProfiles/profile-1': {
      studentId: 'student-1', employerId: 'employer-1', campaignId: 'campaign-1',
      projectionVersion: 3, consentUpdatedAt: 'consent-v1', consentScope: scope,
    },
  });
  await assertFails(getDoc(doc(employer.firestore(), 'candidateProfiles', 'profile-1')));
  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'students', 'student-1'), {
      id: 'student-1',
      campaignConsents: { 'campaign-1': { status: 'approved', employerId: 'employer-1', updatedAt: 'consent-v1', ...scope } },
    });
  });
  await assertSucceeds(getDoc(doc(employer.firestore(), 'candidateProfiles', 'profile-1')));
  await testEnv.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), 'students', 'student-1'), {
      campaignConsents: { 'campaign-1': { status: 'approved', employerId: 'employer-1', updatedAt: 'consent-v2', ...scope, contactInfoShared: true } },
    });
  });
  await assertFails(getDoc(doc(employer.firestore(), 'candidateProfiles', 'profile-1')));
});

test('candidate projection consent must match the requesting employer', async () => {
  const employer = await roleContext('employer-1', 'employer');
  const scope = { academicDataShared: false, skillBenchmarksShared: false, projectReposShared: false, contactInfoShared: false };
  await seed({
    'students/student-2': { id: 'student-2', campaignConsents: { 'campaign-2': { status: 'approved', employerId: 'employer-2', updatedAt: 'consent-v1', ...scope } } },
    'candidateProfiles/profile-2': { studentId: 'student-2', employerId: 'employer-1', campaignId: 'campaign-2', projectionVersion: 3, consentUpdatedAt: 'consent-v1', consentScope: scope },
  });
  await assertFails(getDoc(doc(employer.firestore(), 'candidateProfiles', 'profile-2')));
});

test('clients cannot directly mutate recruitment workflow collections', async () => {
  const employer = await roleContext('employer-1', 'employer');
  const db = employer.firestore();
  await assertFails(setDoc(doc(db, 'requirements', 'req-1'), { id: 'req-1', employerId: 'employer-1' }));
  await assertFails(setDoc(doc(db, 'campaigns', 'camp-1'), { id: 'camp-1', employerId: 'employer-1' }));
  await assertFails(setDoc(doc(db, 'calls', 'call-1'), { id: 'call-1', employerId: 'employer-1', institutionId: 'inst-1' }));
  await assertFails(setDoc(doc(db, 'opportunities', 'opp-1'), { id: 'opp-1', employerId: 'employer-1', studentId: 'student-1' }));
});


test('Career Passport evidence is readable only by its student or super admin and is never client-writable', async () => {
  const student = await roleContext('student-evidence', 'student');
  const otherStudent = await roleContext('student-other', 'student');
  await seed({
    'careerEvidence/evidence-1': { id: 'evidence-1', studentId: 'student-evidence', status: 'submitted', claimType: 'education' },
  });
  await assertSucceeds(getDoc(doc(student.firestore(), 'careerEvidence', 'evidence-1')));
  await assertFails(getDoc(doc(otherStudent.firestore(), 'careerEvidence', 'evidence-1')));
  await assertFails(setDoc(doc(student.firestore(), 'careerEvidence', 'evidence-2'), { studentId: 'student-evidence', status: 'verified' }));
  await assertFails(updateDoc(doc(student.firestore(), 'careerEvidence', 'evidence-1'), { status: 'verified' }));
});


test('Career Passport evidence pagination is stable, duplicate-free, and exhaustive', async () => {
  const student = await roleContext('student-page', 'student');
  const rows: Record<string, Record<string, unknown>> = {};
  for (let index = 0; index < 123; index += 1) {
    const id = `evidence-${String(index).padStart(3, '0')}`;
    rows[`careerEvidence/${id}`] = {
      id,
      studentId: 'student-page',
      status: index % 2 === 0 ? 'submitted' : 'under_review',
      submittedAt: new Date(Date.UTC(2026, 0, Math.floor(index / 10) + 1)).toISOString(),
      claimType: 'education',
    };
  }
  await seed(rows);

  const db = student.firestore();
  const base = [where('studentId', '==', 'student-page'), orderBy('submittedAt', 'desc'), orderBy(documentId(), 'desc')];
  const first = await assertSucceeds(getDocs(query(collection(db, 'careerEvidence'), ...base, limit(50))));
  const second = await assertSucceeds(getDocs(query(collection(db, 'careerEvidence'), ...base, startAfter(first.docs[first.docs.length - 1]), limit(50))));
  const third = await assertSucceeds(getDocs(query(collection(db, 'careerEvidence'), ...base, startAfter(second.docs[second.docs.length - 1]), limit(50))));
  const exhausted = await assertSucceeds(getDocs(query(collection(db, 'careerEvidence'), ...base, startAfter(third.docs[third.docs.length - 1]), limit(50))));

  const ids = [...first.docs, ...second.docs, ...third.docs].map(snapshot => snapshot.id);
  assert.equal(first.size, 50);
  assert.equal(second.size, 50);
  assert.equal(third.size, 23);
  assert.equal(exhausted.size, 0);
  assert.equal(new Set(ids).size, 123);
  assert.equal(ids.length, 123);
  assert.deepEqual(ids, [...ids].sort((left, right) => {
    const a = rows[`careerEvidence/${left}`].submittedAt as string;
    const b = rows[`careerEvidence/${right}`].submittedAt as string;
    return b.localeCompare(a) || right.localeCompare(left);
  }));
});

test('Career Passport admin queue pagination filters statuses across the full queue', async () => {
  await testEnv.clearFirestore();
  const admin = await roleContext('admin-evidence-page', 'super_admin');
  const rows: Record<string, Record<string, unknown>> = {};
  for (let index = 0; index < 61; index += 1) {
    const id = `queue-${String(index).padStart(3, '0')}`;
    rows[`careerEvidence/${id}`] = {
      id,
      studentId: `student-${index % 3}`,
      status: index % 3 === 0 ? 'verified' : index % 2 === 0 ? 'submitted' : 'under_review',
      submittedAt: new Date(Date.UTC(2026, 1, index + 1)).toISOString(),
    };
  }
  await seed(rows);
  const db = admin.firestore();
  const base = [where('status', 'in', ['submitted', 'under_review']), orderBy('submittedAt', 'desc'), orderBy(documentId(), 'desc')];
  const first = await assertSucceeds(getDocs(query(collection(db, 'careerEvidence'), ...base, limit(25))));
  const second = await assertSucceeds(getDocs(query(collection(db, 'careerEvidence'), ...base, startAfter(first.docs[first.docs.length - 1]), limit(25))));
  const third = await assertSucceeds(getDocs(query(collection(db, 'careerEvidence'), ...base, startAfter(second.docs[second.docs.length - 1]), limit(25))));
  const ids = [...first.docs, ...second.docs, ...third.docs].map(snapshot => snapshot.id);
  assert.equal(ids.length, 40);
  assert.equal(new Set(ids).size, 40);
  assert.ok([...first.docs, ...second.docs, ...third.docs].every(snapshot => ['submitted', 'under_review'].includes(String(snapshot.data().status))));
  assert.deepEqual(ids, [...ids].sort((left, right) => {
    const a = rows[`careerEvidence/${left}`].submittedAt as string;
    const b = rows[`careerEvidence/${right}`].submittedAt as string;
    return b.localeCompare(a) || right.localeCompare(left);
  }));
});


test('new student profiles cannot self-assert trusted skills, verification, or placement', async () => {
  const student = await roleContext('student-create', 'student');
  const db = student.firestore();
  await assertFails(setDoc(doc(db, 'students', 'student-create'), {
    id: 'student-create', email: 'student-create@example.test', name: 'Student',
    candidateType: 'independent_direct', isEmpanelledCampus: false, institutionId: '',
    institutionName: 'Direct Candidate', institutionCode: 'DIRECT-IND',
    institutionVerificationStatus: 'not_applicable', platformVerificationStatus: 'verified',
    placementStatus: 'placed', availability: 'actively_seeking', skills: [{ name: 'React', badge: 'Gold', verifiedBy: 'Self' }],
  }));
  await assertSucceeds(setDoc(doc(db, 'students', 'student-create'), {
    id: 'student-create', email: 'student-create@example.test', name: 'Student',
    candidateType: 'independent_direct', isEmpanelledCampus: false, institutionId: '',
    institutionName: 'Direct Candidate', institutionCode: 'DIRECT-IND',
    institutionVerificationStatus: 'not_applicable', platformVerificationStatus: 'pending',
    placementStatus: 'in_process', availability: 'actively_seeking', skills: [],
    selfDeclaredSkills: ['React'], projects: [], internships: [], assessments: [],
  }));
});

test('employers and institutions cannot self-assert verification or empanelment', async () => {
  const employer = await roleContext('employer-create', 'employer');
  const institution = await roleContext('institution-create', 'institution');
  await assertFails(setDoc(doc(employer.firestore(), 'employers', 'employer-create'), {
    id: 'employer-create', name: 'Fake Verified Employer', verified: true, verificationStatus: 'verified',
    openRequirementsCount: 0, totalHiresCount: 0, reputationScore: 0,
  }));
  await assertSucceeds(setDoc(doc(employer.firestore(), 'employers', 'employer-create'), {
    id: 'employer-create', name: 'Pending Employer', verified: false, verificationStatus: 'pending',
    openRequirementsCount: 0, totalHiresCount: 0, reputationScore: 0,
  }));
  await assertFails(setDoc(doc(institution.firestore(), 'institutions', 'institution-create'), {
    id: 'institution-create', name: 'Fake Empanelled Institution', empanelmentStatus: 'empanelled',
    totalStudentSupply: 0, responseRatePercent: 0, historicalOfferRatePercent: 0,
    historicalJoiningRatePercent: 0, overallRating: 0,
  }));
  await assertSucceeds(setDoc(doc(institution.firestore(), 'institutions', 'institution-create'), {
    id: 'institution-create', name: 'Pending Institution', empanelmentStatus: 'pending_empanelment',
    totalStudentSupply: 0, responseRatePercent: 0, historicalOfferRatePercent: 0,
    historicalJoiningRatePercent: 0, overallRating: 0,
  }));
});

test('super admins cannot bypass dual-control role changes with direct Firestore writes', async () => {
  const admin = await roleContext('admin-role-test', 'super_admin');
  const target = await roleContext('target-role-test', 'student');
  await assertFails(updateDoc(doc(admin.firestore(), 'users', 'target-role-test'), { role: 'super_admin' }));
  await assertFails(updateDoc(doc(target.firestore(), 'users', 'target-role-test'), { role: 'employer' }));
});


test('employers cannot read candidate opportunities before explicit student consent', async () => {
  const employer = await roleContext('employer-consent-read', 'employer');
  await seed({
    'opportunities/opportunity-pending': {
      id: 'opportunity-pending', employerId: 'employer-consent-read', studentId: 'student-a',
      institutionId: 'institution-a', stage: 'invited', consentGranted: false, studentName: 'Private Student',
    },
    'opportunities/opportunity-consented': {
      id: 'opportunity-consented', employerId: 'employer-consent-read', studentId: 'student-b',
      institutionId: 'institution-a', stage: 'assessment_pending', consentGranted: true, studentName: 'Consenting Student',
    },
  });
  const db = employer.firestore();
  await assertFails(getDoc(doc(db, 'opportunities', 'opportunity-pending')));
  const visible = await assertSucceeds(getDocs(query(
    collection(db, 'opportunities'),
    where('employerId', '==', 'employer-consent-read'),
    where('consentGranted', '==', true),
  )));
  assert.deepEqual(visible.docs.map(d => d.id), ['opportunity-consented']);
});

test('campaigns containing embedded candidate records are hidden from tenant clients', async () => {
  const employer = await roleContext('employer-campaign-private', 'employer');
  const institution = await roleContext('institution-campaign-private', 'institution');
  await seed({
    'campaigns/legacy-private-campaign': {
      id: 'legacy-private-campaign', employerId: 'employer-campaign-private',
      targetedInstitutionIds: ['institution-campaign-private'],
      candidateOpportunities: [{ studentId: 'student-private', studentName: 'Private Student' }],
    },
    'campaigns/clean-campaign': {
      id: 'clean-campaign', employerId: 'employer-campaign-private',
      targetedInstitutionIds: ['institution-campaign-private'],
    },
  });
  await assertFails(getDoc(doc(employer.firestore(), 'campaigns', 'legacy-private-campaign')));
  await assertFails(getDoc(doc(institution.firestore(), 'campaigns', 'legacy-private-campaign')));
  await assertSucceeds(getDoc(doc(employer.firestore(), 'campaigns', 'clean-campaign')));
});


test('institution discovery exposes only curated public records', async () => {
  const institution = await roleContext('institution-discovery', 'institution');
  await seed({
    'institutions/institution-private': {
      id: 'institution-private', name: 'Private Institution', empanelmentStatus: 'empanelled',
      placementOfficerEmail: 'private@example.test', placementOfficerPhone: '+910000000000',
    },
    'publicInstitutions/institution-public': {
      id: 'institution-public', name: 'Public Institution', empanelmentStatus: 'empanelled', code: 'AISHE-1',
    },
  });
  const db = institution.firestore();
  const visible = await assertSucceeds(getDocs(query(collection(db, 'publicInstitutions'), where('empanelmentStatus', '==', 'empanelled'))));
  assert.equal(visible.size, 1);
  await assertFails(getDoc(doc(db, 'institutions', 'institution-private')));
});


test('employers may create only pending public discovery projections', async () => {
  const employer = await roleContext('employer-public-create', 'employer');
  const db = employer.firestore();
  await assertFails(setDoc(doc(db, 'publicEmployers', 'employer-public-create'), {
    id: 'employer-public-create', name: 'Forged Verified', verified: true, verificationStatus: 'verified',
  }));
  await assertSucceeds(setDoc(doc(db, 'publicEmployers', 'employer-public-create'), {
    id: 'employer-public-create', name: 'Pending Employer', industry: 'Technology',
    headquarters: 'India', verified: false, verificationStatus: 'pending',
  }));
  await assertFails(updateDoc(doc(db, 'publicEmployers', 'employer-public-create'), { verificationStatus: 'verified', verified: true }));
});


test('unverified employers and non-empanelled institutions cannot read active opportunity records', async () => {
  await seed({
    'users/employer-unverified': { role: 'employer' },
    'employers/employer-unverified': { verificationStatus: 'pending' },
    'users/institution-pending': { role: 'institution' },
    'institutions/institution-pending': { empanelmentStatus: 'pending_empanelment' },
    'opportunities/opportunity-private': {
      id: 'opportunity-private', employerId: 'employer-unverified', institutionId: 'institution-pending',
      studentId: 'student-1', consentGranted: true,
    },
  });
  const employer = await roleContext('employer-unverified', 'employer');
  const institution = await roleContext('institution-pending', 'institution');
  await assertFails(getDoc(doc(employer.firestore(), 'opportunities', 'opportunity-private')));
  await assertFails(getDoc(doc(institution.firestore(), 'opportunities', 'opportunity-private')));
});
