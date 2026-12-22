import React, { createContext, useContext, useState, useEffect } from 'react';
import { db } from '../lib/firebase';
import { getInstitutionMatchesForRequirement as getInstitutionMatches, getStudentMatchesForRequirement as getStudentMatches } from '../lib/matching';
import { OperationType, handleFirestoreError } from '../lib/firebaseUtils';
import { collection, onSnapshot, doc, setDoc, updateDoc, query, where, Timestamp, getDoc, limit, documentId } from 'firebase/firestore';
import { useAuth } from './AuthContext';
import { executeTrustedRecruitmentTransition, executeTrustedProfileMutation } from '../lib/trustedRecruitmentClient';
import {
  UserRole, Employer, Institution, StudentCareerPassport, HiringRequirement, RecruitmentCampaign, CallForTalent,
  StudentConsentOpportunity, InstitutionalReputationEntry, CallStatus, RecruitmentStage, InstitutionSupplyMatch,
  StudentCandidateMatch, CampaignConsentPermission, ConsentAuditRecord, StudentGlobalPrivacySettings,
} from '../types';

export interface AssessmentSafeguardFulfilment {
  status: 'reported' | 'candidate_confirmed' | 'candidate_disputed'; employerUid: string; details: string; evidenceRef?: string | null; reportedAt: string; attestationType: 'employer_delivery_attestation'; candidateUid?: string; candidateResponse?: 'confirmed' | 'not_confirmed'; candidateNotes?: string; respondedAt?: string; disputeResolution?: { outcome: 'delivery_confirmed' | 'remediation_required'; rationale: string; adjudicatorUid: string; adjudicatedAt: string; independentReview: true };
}
export interface AssessmentSafeguardCandidateReceipt {
  id: string; caseId: string; opportunityId: string; studentId: string;
  requestType: 'accommodation' | 'appeal'; outcome: string; rationale: string; resolvedAt: string; fulfilment?: AssessmentSafeguardFulfilment;
}

export interface AssessmentSafeguardCase {
  id: string; opportunityId: string; studentId: string; employerId: string; campaignId: string;
  requestType: 'accommodation' | 'appeal'; category: string; details: string;
  status: 'submitted' | 'resolved'; submittedAt: string; outcome?: string; rationale?: string;
  resolvedAt?: string; resolvedBy?: string; adjudicatorUid?: string; originalReviewerUid?: string; fulfilment?: AssessmentSafeguardFulfilment;
}

interface TalentNetworkContextType {
  selectedEmployerId: string; setSelectedEmployerId: (id: string) => void;
  selectedInstitutionId: string; setSelectedInstitutionId: (id: string) => void;
  selectedStudentId: string; setSelectedStudentId: (id: string) => void;
  currentEmployer: Employer; currentInstitution: Institution; currentStudent: StudentCareerPassport;
  employers: Employer[]; institutions: Institution[]; students: StudentCareerPassport[];
  requirements: HiringRequirement[]; campaigns: RecruitmentCampaign[]; callsForTalent: CallForTalent[];
  studentOpportunities: StudentConsentOpportunity[]; assessmentSafeguardCases: AssessmentSafeguardCase[]; assessmentSafeguardReceipts: AssessmentSafeguardCandidateReceipt[]; reputationMatrix: InstitutionalReputationEntry[];
  getInstitutionMatchesForRequirement: (req: HiringRequirement) => InstitutionSupplyMatch[];
  getStudentMatchesForRequirement: (req: HiringRequirement) => StudentCandidateMatch[];
  createRequirementAndCampaign: (reqData: Omit<HiringRequirement, 'id' | 'createdAt' | 'employerId' | 'employerName'>) => Promise<{ requirement: HiringRequirement; campaign: RecruitmentCampaign }>;
  sendCallForTalent: (campaignId: string, institutionIds: string[], vacanciesPerInst?: number) => Promise<void>;
  respondToCallForTalent: (callId: string, status: CallStatus, responseNotes: string, offeredCandidatesCount?: number, counterDaysExtension?: number) => Promise<void>;
  resolveCallCounter: (callId: string, decision: 'accepted' | 'declined') => Promise<void>;
  activateInstitutionStudents: (callId: string, studentIds: string[]) => Promise<void>;
  submitStudentConsent: (opportunityId: string, consented: boolean) => Promise<void>;
  studentConsentToOpportunity: (opportunityId: string) => Promise<void>; declineOpportunity: (opportunityId: string) => Promise<void>;
  toggleCampaignConsent: (campaignId: string, approved: boolean, reason?: string) => Promise<void>;
  updateCampaignConsentScope: (campaignId: string, scopeKey: keyof Pick<CampaignConsentPermission, 'academicDataShared' | 'skillBenchmarksShared' | 'projectReposShared' | 'contactInfoShared'>, value: boolean) => Promise<void>;
  updateGlobalPrivacySettings: (settings: Partial<StudentGlobalPrivacySettings>) => Promise<void>;
  grantAllCampaignConsents: () => Promise<void>; revokeAllCampaignConsents: () => Promise<void>;
  advanceCandidateStage: (opportunityId: string, nextStage: RecruitmentStage, meta?: { assessmentResponse?: string; assessmentTemplateId?: string; interviewFeedback?: string; offerLetterUrl?: string; offer?: { salaryLPA: number; terms?: string; offerLetterUrl?: string } }) => Promise<void>;
  publishAssessmentCalibrationSession: (sessionId: string, templateId: string, rubricVersion: string, sharedExampleRefs: string[], participantUids: string[]) => Promise<void>;
  recordCalibrationAttendance: (sessionId: string) => Promise<void>;
  reviewCalibrationExamples: (sessionId: string, exampleReviews: Array<{ exampleRef: string; decision: 'accepted' | 'rework_required'; notes: string }>) => Promise<void>;
  reviewCandidateAssessment: (opportunityId: string, criterionScores: Array<{ criterionId: string; score: number; evidenceNotes: string }>, decision: 'pass' | 'fail', notes: string, conflictDeclaration: 'none', calibrationAcknowledged: boolean, calibrationSessionId: string) => Promise<void>;
  submitAssessmentSafeguardRequest: (opportunityId: string, requestType: 'accommodation' | 'appeal', category: string, details: string) => Promise<void>;
  resolveAssessmentAppeal: (caseId: string, outcome: 'upheld' | 'process_remediation_required' | 'reassessment_offered', rationale: string) => Promise<void>;
  resolveAssessmentAccommodation: (caseId: string, outcome: 'approved' | 'alternative_offered' | 'not_supported', rationale: string) => Promise<void>;
  recordAssessmentAccommodationFulfilment: (caseId: string, fulfilmentDetails: string, evidenceRef?: string) => Promise<void>;
  confirmAssessmentAccommodationFulfilment: (caseId: string, confirmed: boolean, notes: string) => Promise<void>;
  resolveAssessmentAccommodationDispute: (caseId: string, outcome: 'delivery_confirmed' | 'remediation_required', rationale: string) => Promise<void>;
  publishInstitutionAvailability: (institutionId: string, batchYear: number, branch: string, count: number, description: string) => Promise<void>;
  updateStudentAvailability: (studentIdOrAvailability: string, maybeAvailability?: StudentCareerPassport['availability']) => Promise<void>;
  addVerifiedSkillToStudent: (studentId: string, skill: { name: string; category: any; score: number; badge: any; verifiedBy: string }) => Promise<void>;
  updateEmployerVerification: (employerId: string, status: 'pending' | 'verified' | 'rejected', notes?: string, verifiedByAdmin?: boolean) => Promise<void>;
  updateInstitutionEmpanelment: (institutionId: string, status: 'pending' | 'empanelled' | 'rejected', tier?: 'Tier-1 High Assurance' | 'Tier-2 Verified' | 'Tier-3 Provisional', notes?: string) => Promise<void>;
  updateStudentInstitutionVerification: (studentId: string, status: 'pending' | 'verified' | 'rejected', notes?: string) => Promise<void>;
  updateStudentPlatformVerification: (studentId: string, status: 'pending' | 'verified' | 'rejected', notes?: string) => Promise<void>;
  registerIndependentCandidate: (candidateData: Partial<StudentCareerPassport> & { name: string; email: string; program: string; branch: string; graduationYear: number; cgpa: number; state: string; independentCredentials: NonNullable<StudentCareerPassport['independentCredentials']> }) => Promise<StudentCareerPassport>;
  registeredUsers: Array<{ uid: string; email: string; role: UserRole; name: string; createdAt?: any; updatedAt?: any }>;
  provisionUserRole: (uid: string, targetRole: UserRole) => Promise<void>;
  resetDemoData: () => void; seedDatabase: () => Promise<void>;
}

const TalentNetworkContext = createContext<TalentNetworkContextType | undefined>(undefined);

export const TalentNetworkProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, userData, isSuperAdmin } = useAuth();
  const [selectedEmployerId, setSelectedEmployerId] = useState<string>('emp-1');
  const [selectedInstitutionId, setSelectedInstitutionId] = useState<string>('inst-1');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('stu-1');
  const [employers, setEmployers] = useState<Employer[]>([]);
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [students, setStudents] = useState<StudentCareerPassport[]>([]);
  const [requirements, setRequirements] = useState<HiringRequirement[]>([]);
  const [campaigns, setCampaigns] = useState<RecruitmentCampaign[]>([]);
  const [callsForTalent, setCallsForTalent] = useState<CallForTalent[]>([]);
  const [studentOpportunities, setStudentOpportunities] = useState<StudentConsentOpportunity[]>([]);
  const [assessmentSafeguardCases, setAssessmentSafeguardCases] = useState<AssessmentSafeguardCase[]>([]);
  const [assessmentSafeguardReceipts, setAssessmentSafeguardReceipts] = useState<AssessmentSafeguardCandidateReceipt[]>([]);
  const [reputationMatrix, setReputationMatrix] = useState<InstitutionalReputationEntry[]>([]);
  const [registeredUsers, setRegisteredUsers] = useState<Array<{ uid: string; email: string; role: UserRole; name: string; createdAt?: any; updatedAt?: any }>>([]);

  useEffect(() => {
    if (!user || !userData) { setEmployers([]); setInstitutions([]); setStudents([]); setRequirements([]); setCampaigns([]); setCallsForTalent([]); setStudentOpportunities([]); setAssessmentSafeguardCases([]); setAssessmentSafeguardReceipts([]); setRegisteredUsers([]); return; }
    let unsubUsers: (() => void) | undefined; let unsubEmployers: (() => void) | undefined; let unsubEmployerOwner: (() => void) | undefined; let unsubInstitutions: (() => void) | undefined; let unsubInstitutionOwner: (() => void) | undefined; let unsubStudents: (() => void) | undefined; let unsubRequirements: (() => void) | undefined; let unsubCampaigns: (() => void) | undefined; let unsubCalls: (() => void) | undefined; let unsubOpportunities: (() => void) | undefined; let unsubAssessmentSafeguardCases: (() => void) | undefined; let unsubAssessmentSafeguardReceipts: (() => void) | undefined;
    const mergeById = <T extends { id: string }>(base: T[], additions: T[]) => { const map = new Map(base.map(item => [item.id, item])); additions.forEach(item => map.set(item.id, item)); return Array.from(map.values()); };
    try {
      if (isSuperAdmin) {
        unsubEmployers = onSnapshot(query(collection(db, 'employers'), limit(100)), snapshot => setEmployers(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Employer))), err => handleFirestoreError(err, OperationType.LIST, 'employers'));
        unsubInstitutions = onSnapshot(query(collection(db, 'institutions'), limit(100)), snapshot => setInstitutions(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Institution))), err => handleFirestoreError(err, OperationType.LIST, 'institutions'));
        unsubRequirements = onSnapshot(query(collection(db, 'requirements'), limit(200)), snapshot => setRequirements(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as HiringRequirement))), err => handleFirestoreError(err, OperationType.LIST, 'requirements'));
        unsubCampaigns = onSnapshot(query(collection(db, 'campaigns'), limit(200)), snapshot => setCampaigns(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as RecruitmentCampaign))), err => handleFirestoreError(err, OperationType.LIST, 'campaigns'));
        unsubCalls = onSnapshot(query(collection(db, 'calls'), limit(200)), snapshot => setCallsForTalent(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as CallForTalent))), err => handleFirestoreError(err, OperationType.LIST, 'calls'));
      } else if (userData.role === 'employer') {
        unsubEmployers = onSnapshot(query(collection(db, 'employers'), where('verificationStatus', '==', 'verified'), limit(100)), snapshot => setEmployers(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Employer))), err => handleFirestoreError(err, OperationType.LIST, 'employers'));
        unsubEmployerOwner = onSnapshot(doc(db, 'employers', user.uid), ownerSnap => { if (!ownerSnap.exists()) return; setEmployers(prev => mergeById(prev, [{ id: ownerSnap.id, ...ownerSnap.data() } as Employer])); }, err => handleFirestoreError(err, OperationType.GET, `employers/${user.uid}`));
        unsubRequirements = onSnapshot(query(collection(db, 'requirements'), where('employerId', '==', user.uid), limit(200)), snapshot => setRequirements(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as HiringRequirement))), err => handleFirestoreError(err, OperationType.LIST, 'requirements'));
        unsubCampaigns = onSnapshot(query(collection(db, 'campaigns'), where('employerId', '==', user.uid), limit(200)), snapshot => setCampaigns(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as RecruitmentCampaign))), err => handleFirestoreError(err, OperationType.LIST, 'campaigns'));
        unsubCalls = onSnapshot(query(collection(db, 'calls'), where('employerId', '==', user.uid), limit(200)), snapshot => setCallsForTalent(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as CallForTalent))), err => handleFirestoreError(err, OperationType.LIST, 'calls'));
      } else if (userData.role === 'institution') {
        unsubEmployers = onSnapshot(query(collection(db, 'employers'), where('verificationStatus', '==', 'verified'), limit(100)), snapshot => setEmployers(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Employer))), err => handleFirestoreError(err, OperationType.LIST, 'employers'));
        unsubInstitutions = onSnapshot(query(collection(db, 'institutions'), where('empanelmentStatus', '==', 'empanelled'), limit(100)), snapshot => setInstitutions(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Institution))), err => handleFirestoreError(err, OperationType.LIST, 'institutions'));
        unsubInstitutionOwner = onSnapshot(doc(db, 'institutions', user.uid), ownerSnap => { if (!ownerSnap.exists()) return; setInstitutions(prev => mergeById(prev, [{ id: ownerSnap.id, ...ownerSnap.data() } as Institution])); }, err => handleFirestoreError(err, OperationType.GET, `institutions/${user.uid}`));
        unsubStudents = onSnapshot(query(collection(db, 'students'), where('institutionId', '==', user.uid), limit(500)), snapshot => setStudents(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as StudentCareerPassport))), err => handleFirestoreError(err, OperationType.LIST, 'students'));
        unsubCampaigns = onSnapshot(query(collection(db, 'campaigns'), where('targetedInstitutionIds', 'array-contains', user.uid), limit(200)), snapshot => setCampaigns(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as RecruitmentCampaign))), err => handleFirestoreError(err, OperationType.LIST, 'campaigns'));
        unsubCalls = onSnapshot(query(collection(db, 'calls'), where('institutionId', '==', user.uid), limit(200)), snapshot => setCallsForTalent(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as CallForTalent))), err => handleFirestoreError(err, OperationType.LIST, 'calls'));
      } else if (userData.role === 'student') {
        unsubStudents = onSnapshot(query(collection(db, 'students'), where(documentId(), '==', user.uid)), snapshot => setStudents(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as StudentCareerPassport))), err => handleFirestoreError(err, OperationType.LIST, 'students'));
      }
      let oppsQuery; if (isSuperAdmin) oppsQuery = query(collection(db, 'opportunities'), limit(200)); else if (userData.role === 'employer') oppsQuery = query(collection(db, 'opportunities'), where('employerId', '==', user.uid), limit(200)); else if (userData.role === 'institution') oppsQuery = query(collection(db, 'opportunities'), where('institutionId', '==', user.uid), limit(200)); else if (userData.role === 'student') oppsQuery = query(collection(db, 'opportunities'), where('studentId', '==', user.uid), limit(200));
      if (oppsQuery) unsubOpportunities = onSnapshot(oppsQuery, snapshot => setStudentOpportunities(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as StudentConsentOpportunity))), err => handleFirestoreError(err, OperationType.LIST, 'opportunities'));
      if (userData.role === 'student') unsubAssessmentSafeguardReceipts = onSnapshot(query(collection(db, 'assessmentSafeguardCandidateReceipts'), where('studentId', '==', user.uid), limit(100)), snapshot => setAssessmentSafeguardReceipts(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as AssessmentSafeguardCandidateReceipt))), err => handleFirestoreError(err, OperationType.LIST, 'assessmentSafeguardCandidateReceipts'));
      if (isSuperAdmin) unsubAssessmentSafeguardCases = onSnapshot(query(collection(db, 'assessmentSafeguardCases'), limit(200)), snapshot => setAssessmentSafeguardCases(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as AssessmentSafeguardCase))), err => handleFirestoreError(err, OperationType.LIST, 'assessmentSafeguardCases'));
      if (isSuperAdmin) unsubUsers = onSnapshot(query(collection(db, 'users'), limit(500)), snapshot => setRegisteredUsers(snapshot.docs.map(d => ({ uid: d.id, ...d.data() } as any))), err => handleFirestoreError(err, OperationType.LIST, 'users'));
    } catch (e) { console.warn('Firestore listener initialization notice:', e); }
    return () => { [unsubEmployers, unsubEmployerOwner, unsubInstitutions, unsubInstitutionOwner, unsubStudents, unsubRequirements, unsubCampaigns, unsubCalls, unsubOpportunities, unsubAssessmentSafeguardCases, unsubAssessmentSafeguardReceipts, unsubUsers].forEach(unsub => unsub?.()); };
  }, [user, userData, isSuperAdmin]);

  const activeUid = user?.uid || userData?.uid;
  const defaultEmployer: Employer = { id: activeUid || 'emp-user', name: userData?.role === 'employer' ? userData.name : 'Employer Organization', logo: '🏢', industry: 'Technology & Corporate Solutions', headquarters: 'India', openRequirementsCount: requirements.filter(r => r.employerId === (activeUid || 'emp-user')).length, totalHiresCount: 0, reputationScore: 0, verified: false, verificationStatus: 'pending', verificationDate: '', businessRegNumber: '', contactEmail: userData?.email || '' };
  const defaultInstitution: Institution = { id: activeUid || 'inst-user', name: userData?.role === 'institution' ? userData.name : 'Academic Institution', code: 'INST', type: 'Autonomous College', state: 'National', city: 'Campus', empanelmentStatus: 'pending_empanelment', tier: undefined, accreditation: 'Pending Verification', placementOfficerName: userData?.role === 'institution' ? userData.name : 'Placement Officer', placementOfficerEmail: userData?.email || '', placementOfficerPhone: '', totalStudentSupply: 0, responseRatePercent: 0, historicalOfferRatePercent: 0, historicalJoiningRatePercent: 0, overallRating: 0, specializations: ['Engineering & Technology'], batches: [] };
  const defaultStudent: StudentCareerPassport = { id: activeUid || 'stu-user', name: userData?.role === 'student' ? userData.name : 'Student Candidate', email: userData?.email || '', avatar: `https://api.dicebear.com/7.x/notionists/svg?seed=${activeUid || 'student'}`, isEmpanelledCampus: false, candidateType: 'independent_direct', institutionId: '', institutionName: '', institutionCode: '', program: '', branch: '', graduationYear: new Date().getFullYear(), cgpa: 0, state: '', platformVerificationStatus: 'pending', institutionVerificationStatus: 'pending', skills: [], projects: [], internships: [], assessments: [], preferences: { targetRoles: [], preferredLocations: [], minSalaryLPA: 0, employmentTypes: ['Full-Time'] }, availability: 'actively_seeking', placementStatus: 'in_process' };
  const currentEmployer = isSuperAdmin
    ? employers.find(e => e.id === selectedEmployerId) || employers[0] || defaultEmployer
    : (activeUid ? employers.find(e => e.id === activeUid) || defaultEmployer : employers.find(e => e.id === selectedEmployerId) || employers[0] || defaultEmployer);
  const currentInstitution = isSuperAdmin
    ? institutions.find(i => i.id === selectedInstitutionId) || institutions[0] || defaultInstitution
    : (activeUid ? institutions.find(i => i.id === activeUid) || defaultInstitution : institutions.find(i => i.id === selectedInstitutionId) || institutions[0] || defaultInstitution);
  const currentStudent = isSuperAdmin
    ? students.find(s => s.id === selectedStudentId) || students[0] || defaultStudent
    : (activeUid ? students.find(s => s.id === activeUid) || defaultStudent : students.find(s => s.id === selectedStudentId) || students[0] || defaultStudent);
  const getInstitutionMatchesForRequirement = (req: HiringRequirement) => getInstitutionMatches(req, institutions, reputationMatrix);
  const getStudentMatchesForRequirement = (req: HiringRequirement) => getStudentMatches(req, students, campaigns);

  const createRequirementAndCampaign = async (reqData: Omit<HiringRequirement, 'id' | 'createdAt' | 'employerId' | 'employerName'>): Promise<{ requirement: HiringRequirement; campaign: RecruitmentCampaign }> => {
    const newReqId = `req-${crypto.randomUUID()}`; const newCampId = `camp-${crypto.randomUUID()}`; const requestId = crypto.randomUUID();
    const newRequirement: HiringRequirement = { ...reqData, id: newReqId, employerId: currentEmployer.id, employerName: currentEmployer.name, createdAt: new Date().toISOString(), status: 'active' };
    const newCampaign: RecruitmentCampaign = { id: newCampId, requirementId: newReqId, requirement: newRequirement, title: `${newRequirement.role} - Campaign ${new Date().getFullYear()}`, employerId: currentEmployer.id, employerName: currentEmployer.name, createdAt: new Date().toISOString(), status: 'active', funnel: { requiredVacancies: newRequirement.vacancies, institutionsInvited: 0, institutionsAccepted: 0, studentsInvited: 0, applicationsConsented: 0, assessmentsCompleted: 0, shortlisted: 0, interviewed: 0, offersMade: 0, offersAccepted: 0, joined: 0 }, targetedInstitutionIds: [], callsSent: [], candidateOpportunities: [] };
    try {
      await executeTrustedRecruitmentTransition('CREATE_REQUIREMENT_CAMPAIGN', { requirement: newRequirement, campaign: newCampaign }, requestId);
      return { requirement: newRequirement, campaign: newCampaign };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'requirements/campaigns');
      throw err;
    }
  };

  const sendCallForTalent = async (campaignId: string, institutionIds: string[], vacanciesPerInst?: number) => {
    const campaign = campaigns.find(c => c.id === campaignId); if (!campaign) return;
    const newCalls: CallForTalent[] = institutionIds.map(instId => { const inst = institutions.find(i => i.id === instId); const allocatedVacancies = vacanciesPerInst || Math.ceil(campaign.requirement.vacancies / institutionIds.length); return { id: crypto.randomUUID(), campaignId, employerId: campaign.employerId, employerName: campaign.employerName, institutionId: instId, institutionName: inst ? inst.name : 'Partner Institution', role: campaign.requirement.role, vacanciesRequested: allocatedVacancies, salaryLPA: `₹${campaign.requirement.salaryMinLPA} - ${campaign.requirement.salaryMaxLPA} LPA`, locations: campaign.requirement.locations, joiningWindow: campaign.requirement.joiningWindow, deadline: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().split('T')[0], status: 'pending', createdAt: new Date().toISOString() }; });
    if (!newCalls.length) return;
    await executeTrustedRecruitmentTransition('SEND_CALLS', { campaignId, calls: newCalls }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `campaigns/${campaignId}`); throw err; });
  };

  const respondToCallForTalent = async (callId: string, status: CallStatus, responseNotes: string, offeredCandidatesCount?: number, counterDaysExtension?: number) => { await executeTrustedRecruitmentTransition('RESPOND_CALL', { callId, status, responseNotes, offeredCandidatesCount, counterDaysExtension }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `calls/${callId}`); throw err; }); };
  const resolveCallCounter = async (callId: string, decision: 'accepted' | 'declined') => { await executeTrustedRecruitmentTransition('RESOLVE_CALL_COUNTER', { callId, decision }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `calls/${callId}`); throw err; }); };
  const activateInstitutionStudents = async (callId: string, studentIds: string[]) => { await executeTrustedRecruitmentTransition('ACTIVATE_STUDENTS', { callId, studentIds: Array.from(new Set(studentIds)) }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `calls/${callId}`); throw err; }); };
  const submitStudentConsent = async (opportunityId: string, consented: boolean) => { await executeTrustedRecruitmentTransition('SUBMIT_CONSENT', { opportunityId, consented }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `opportunities/${opportunityId}`); throw err; }); };
  const studentConsentToOpportunity = async (opportunityId: string) => submitStudentConsent(opportunityId, true);
  const declineOpportunity = async (opportunityId: string) => submitStudentConsent(opportunityId, false);
  const toggleCampaignConsent = async (campaignId: string, approved: boolean, reason?: string) => { await executeTrustedRecruitmentTransition('GLOBAL_CONSENT', { approved, campaigns: campaigns.filter(c => c.id === campaignId), reason }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `students/${selectedStudentId}`); throw err; }); };
  const updateCampaignConsentScope = async (campaignId: string, scopeKey: keyof Pick<CampaignConsentPermission, 'academicDataShared' | 'skillBenchmarksShared' | 'projectReposShared' | 'contactInfoShared'>, value: boolean) => { await executeTrustedRecruitmentTransition('UPDATE_CONSENT_SCOPE', { campaignId, scopeKey, value }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `students/${selectedStudentId}`); throw err; }); };
  const updateGlobalPrivacySettings = async (settings: Partial<StudentGlobalPrivacySettings>) => { await executeTrustedProfileMutation('UPDATE_GLOBAL_PRIVACY', { settings }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `students/${selectedStudentId}`); throw err; }); };
  const grantAllCampaignConsents = async () => { await executeTrustedRecruitmentTransition('GLOBAL_CONSENT', { approved: true, campaigns }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `students/${selectedStudentId}`); throw err; }); };
  const revokeAllCampaignConsents = async () => { await executeTrustedRecruitmentTransition('GLOBAL_CONSENT', { approved: false, campaigns }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `students/${selectedStudentId}`); throw err; }); };
  const advanceCandidateStage = async (opportunityId: string, nextStage: RecruitmentStage, meta?: { assessmentResponse?: string; assessmentTemplateId?: string; interviewFeedback?: string; offerLetterUrl?: string; offer?: { salaryLPA: number; terms?: string; offerLetterUrl?: string } }) => { await executeTrustedRecruitmentTransition('ADVANCE_CANDIDATE_STAGE', { opportunityId, nextStage, meta }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `opportunities/${opportunityId}`); throw err; }); };
  const reviewCandidateAssessment = async (opportunityId: string, criterionScores: Array<{ criterionId: string; score: number; evidenceNotes: string }>, decision: 'pass' | 'fail', notes: string, conflictDeclaration: 'none', calibrationAcknowledged: boolean, calibrationSessionId: string) => { await executeTrustedRecruitmentTransition('REVIEW_ASSESSMENT', { opportunityId, criterionScores, decision, notes, conflictDeclaration, calibrationAcknowledged, calibrationSessionId }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `opportunities/${opportunityId}`); throw err; }); };

  const publishAssessmentCalibrationSession = async (sessionId: string, templateId: string, rubricVersion: string, sharedExampleRefs: string[], participantUids: string[]) => { await executeTrustedRecruitmentTransition('PUBLISH_ASSESSMENT_CALIBRATION_SESSION', { sessionId, templateId, rubricVersion, sharedExampleRefs, participantUids }); };
  const recordCalibrationAttendance = async (sessionId: string) => { await executeTrustedRecruitmentTransition('RECORD_CALIBRATION_ATTENDANCE', { sessionId }); };
  const reviewCalibrationExamples = async (sessionId: string, exampleReviews: Array<{ exampleRef: string; decision: 'accepted' | 'rework_required'; notes: string }>) => { await executeTrustedRecruitmentTransition('REVIEW_CALIBRATION_EXAMPLES', { sessionId, exampleReviews }); };
  const submitAssessmentSafeguardRequest = async (opportunityId: string, requestType: 'accommodation' | 'appeal', category: string, details: string) => { await executeTrustedRecruitmentTransition('SUBMIT_ASSESSMENT_SAFEGUARD_REQUEST', { opportunityId, requestType, category, details }); };
  const resolveAssessmentAppeal = async (caseId: string, outcome: 'upheld' | 'process_remediation_required' | 'reassessment_offered', rationale: string) => { await executeTrustedRecruitmentTransition('RESOLVE_ASSESSMENT_APPEAL', { caseId, outcome, rationale }); };
  const resolveAssessmentAccommodation = async (caseId: string, outcome: 'approved' | 'alternative_offered' | 'not_supported', rationale: string) => { await executeTrustedRecruitmentTransition('RESOLVE_ASSESSMENT_ACCOMMODATION', { caseId, outcome, rationale }); };
  const recordAssessmentAccommodationFulfilment = async (caseId: string, fulfilmentDetails: string, evidenceRef?: string) => { await executeTrustedRecruitmentTransition('RECORD_ASSESSMENT_ACCOMMODATION_FULFILMENT', { caseId, fulfilmentDetails, evidenceRef }); };
  const confirmAssessmentAccommodationFulfilment = async (caseId: string, confirmed: boolean, notes: string) => { await executeTrustedRecruitmentTransition('CONFIRM_ASSESSMENT_ACCOMMODATION_FULFILMENT', { caseId, confirmed, notes }); };
  const resolveAssessmentAccommodationDispute = async (caseId: string, outcome: 'delivery_confirmed' | 'remediation_required', rationale: string) => { await executeTrustedRecruitmentTransition('RESOLVE_ASSESSMENT_ACCOMMODATION_DISPUTE', { caseId, outcome, rationale }); };
  const publishInstitutionAvailability = async (institutionId: string, batchYear: number, branch: string, count: number, description: string) => { await executeTrustedProfileMutation('PUBLISH_INSTITUTION_AVAILABILITY', { institutionId, batchYear, branch, count, description }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `institutions/${institutionId}`); throw err; }); };
  const updateStudentAvailability = async (studentIdOrAvailability: string, maybeAvailability?: StudentCareerPassport['availability']) => { const studentId = maybeAvailability ? studentIdOrAvailability : selectedStudentId; const availability = maybeAvailability ?? (studentIdOrAvailability as StudentCareerPassport['availability']); await executeTrustedProfileMutation('UPDATE_STUDENT_AVAILABILITY', { studentId, availability }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `students/${studentId}`); throw err; }); };
  const addVerifiedSkillToStudent = async (studentId: string, skill: { name: string; category: any; score: number; badge: any; verifiedBy: string }) => { await executeTrustedProfileMutation('ADD_VERIFIED_SKILL', { studentId, skill }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `students/${studentId}`); throw err; }); };
  const updateEmployerVerification = async (employerId: string, status: 'pending' | 'verified' | 'rejected', notes?: string, verifiedByAdmin: boolean = true) => { await executeTrustedProfileMutation('UPDATE_EMPLOYER_VERIFICATION', { employerId, status, notes, verifiedByAdmin }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `employers/${employerId}`); throw err; }); };
  const updateInstitutionEmpanelment = async (institutionId: string, status: 'pending' | 'empanelled' | 'rejected', tier?: 'Tier-1 High Assurance' | 'Tier-2 Verified' | 'Tier-3 Provisional', notes?: string) => { await executeTrustedProfileMutation('UPDATE_INSTITUTION_EMPANELMENT', { institutionId, status, tier, notes }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `institutions/${institutionId}`); throw err; }); };
  const updateStudentInstitutionVerification = async (studentId: string, status: 'pending' | 'verified' | 'rejected', notes?: string) => { await executeTrustedProfileMutation('UPDATE_STUDENT_INSTITUTION_VERIFICATION', { studentId, status, notes }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `students/${studentId}`); throw err; }); };
  const updateStudentPlatformVerification = async (studentId: string, status: 'pending' | 'verified' | 'rejected', notes?: string) => { await executeTrustedProfileMutation('UPDATE_STUDENT_PLATFORM_VERIFICATION', { studentId, status, notes }).catch(err => { handleFirestoreError(err, OperationType.WRITE, `students/${studentId}`); throw err; }); };
  const registerIndependentCandidate = async (candidateData: Partial<StudentCareerPassport> & { name: string; email: string; program: string; branch: string; graduationYear: number; cgpa: number; state: string; independentCredentials: NonNullable<StudentCareerPassport['independentCredentials']> }): Promise<StudentCareerPassport> => { if (!user?.uid) throw new Error('Authentication is required to register an independent candidate.'); const newStudent: StudentCareerPassport = { id: user.uid, name: candidateData.name, email: candidateData.email, avatar: candidateData.avatar || '', isEmpanelledCampus: false, candidateType: 'independent_direct', institutionId: 'inst-independent', institutionName: candidateData.independentCredentials.collegeName ? `${candidateData.independentCredentials.collegeName} (Direct)` : 'Direct Independent Candidate', institutionCode: 'DIRECT-IND', rollNumber: candidateData.independentCredentials.rollNumber || candidateData.rollNumber, institutionVerificationStatus: 'not_applicable', platformVerificationStatus: 'pending', verificationNotes: 'Pending Platform Admin credential review.', independentCredentials: { ...candidateData.independentCredentials }, state: candidateData.state || candidateData.independentCredentials.state || 'India', program: candidateData.program || candidateData.independentCredentials.degree || 'B.Tech', branch: candidateData.branch || candidateData.independentCredentials.branch || 'Engineering & Technology', graduationYear: candidateData.graduationYear || candidateData.independentCredentials.graduationYear || 2027, cgpa: candidateData.cgpa || candidateData.independentCredentials.cgpa || 0, skills: candidateData.skills || [], projects: candidateData.projects || [], internships: candidateData.internships || [], assessments: candidateData.assessments || [], preferences: candidateData.preferences || { targetRoles: [], preferredLocations: [], minSalaryLPA: 0, employmentTypes: ['Full-Time'] }, availability: 'actively_seeking', placementStatus: 'unplaced', globalDataPrivacy: { allowUnsolicitedPings: true, anonymizeProfileUntilConsent: false, shareVerifiedBadgesGlobally: true, autoDeclineBelowMinSalary: false } }; await executeTrustedProfileMutation('REGISTER_INDEPENDENT_CANDIDATE', { candidateData: newStudent }); setStudents(prev => [newStudent, ...prev]); setSelectedStudentId(newStudent.id); return newStudent; };
  const provisionUserRole = async (targetUid: string, targetRole: UserRole) => { await executeTrustedProfileMutation('PROVISION_USER_ROLE', { targetUid, targetRole }); setRegisteredUsers(prev => prev.map(u => u.uid === targetUid ? { ...u, role: targetRole } : u)); };
  const seedDatabase = async () => {}; const resetDemoData = () => {};
  return <TalentNetworkContext.Provider value={{ selectedEmployerId, setSelectedEmployerId, selectedInstitutionId, setSelectedInstitutionId, selectedStudentId, setSelectedStudentId, currentEmployer, currentInstitution, currentStudent, employers, institutions, students, requirements, campaigns, callsForTalent, studentOpportunities, assessmentSafeguardCases, assessmentSafeguardReceipts, reputationMatrix, getInstitutionMatchesForRequirement, getStudentMatchesForRequirement, createRequirementAndCampaign, sendCallForTalent, respondToCallForTalent, resolveCallCounter, activateInstitutionStudents, submitStudentConsent, studentConsentToOpportunity, declineOpportunity, toggleCampaignConsent, updateCampaignConsentScope, updateGlobalPrivacySettings, grantAllCampaignConsents, revokeAllCampaignConsents, advanceCandidateStage, publishAssessmentCalibrationSession, recordCalibrationAttendance, reviewCalibrationExamples, reviewCandidateAssessment, submitAssessmentSafeguardRequest, resolveAssessmentAppeal, resolveAssessmentAccommodation, recordAssessmentAccommodationFulfilment, confirmAssessmentAccommodationFulfilment, resolveAssessmentAccommodationDispute, publishInstitutionAvailability, updateStudentAvailability, addVerifiedSkillToStudent, updateEmployerVerification, updateInstitutionEmpanelment, updateStudentInstitutionVerification, updateStudentPlatformVerification, registerIndependentCandidate, registeredUsers, provisionUserRole, resetDemoData, seedDatabase }}>{children}</TalentNetworkContext.Provider>;
};
export const useTalentNetwork = () => { const context = useContext(TalentNetworkContext); if (!context) throw new Error('useTalentNetwork must be used within a TalentNetworkProvider'); return context; };
