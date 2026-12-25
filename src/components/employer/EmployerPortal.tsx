import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useTalentNetwork } from '../../context/TalentNetworkContext';
import {
  Briefcase,
  Building2,
  Users,
  Plus,
  Send,
  Sparkles,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  TrendingUp,
  Award,
  ExternalLink,
  ChevronRight,
  ShieldCheck,
  MapPin,
  IndianRupee,
  Layers,
  BarChart3,
  HelpCircle,
  CheckSquare,
  Square,
  Star,
  FileSpreadsheet,
  FileText,
  X,
} from 'lucide-react';
import { DemandCreatorModal } from './DemandCreatorModal';
import { CommercialCampaignCheckout } from './CommercialCampaignCheckout';
import { CallStatusBadge, StageBadge } from '../common/StatusBadge';
import { HiringRequirement, InstitutionSupplyMatch, StudentCandidateMatch } from '../../types';

export const EmployerPortal: React.FC = () => {
  const {
    currentEmployer,
    requirements,
    campaigns,
    callsForTalent,
    institutions,
    students,
    studentOpportunities,
    reputationMatrix,
    getInstitutionMatchesForRequirement,
    getStudentMatchesForRequirement,
    sendCallForTalent,
    resolveCallCounter,
    reviewCandidateAssessment,
    recordCalibrationAttendance,
    recordAssessmentAccommodationFulfilment,
    advanceCandidateStage,
  } = useTalentNetwork();

  const [activeTab, setActiveTab] = useState<
    'campaigns' | 'level1_institutions' | 'level2_students' | 'reputation_matrix' | 'market_graph'
  >('campaigns');

  const [isDemandModalOpen, setIsDemandModalOpen] = useState(false);
  const [selectedReqId, setSelectedReqId] = useState<string>(
    requirements[0]?.id || ''
  );
  const [selectedInstIds, setSelectedInstIds] = useState<string[]>([]);
  const [callSuccessMessage, setCallSuccessMessage] = useState<string | null>(null);
  const [studentSearchQuery, setStudentSearchQuery] = useState('');
  const [selectedCandidateDetail, setSelectedCandidateDetail] = useState<StudentCandidateMatch | null>(null);
  const [aiInsightLoadingKey, setAiInsightLoadingKey] = useState<string | null>(null);
  const [aiInsightResults, setAiInsightResults] = useState<Record<string, { score: number; topMatchingStrengths: string[]; areasForRampUp: string[]; recommendation: string }>>({});
  const [aiInsightErrors, setAiInsightErrors] = useState<Record<string, string>>({});
  const { user } = useAuth();
  
  // Bulk Candidate Operations State
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<string[]>([]);
  
  // Structured Interview Rubric & Scorecard State
  const [activeScorecardCandidate, setActiveScorecardCandidate] = useState<{
    opportunity: any;
    studentName: string;
    institutionName: string;
    role: string;
  } | null>(null);
  const [scorecardRatings, setScorecardRatings] = useState({
    technicalRigor: 0,
    problemSolving: 0,
    communication: 0,
    roleSpecificJudgment: 0,
    recommendation: '' as '' | 'strong_hire' | 'hire' | 'no_hire',
    notes: '',
  });
  const [scorecardSuccessToast, setScorecardSuccessToast] = useState<string | null>(null);
  const [scorecardError, setScorecardError] = useState<string | null>(null);
  const [assessmentReviewCandidate, setAssessmentReviewCandidate] = useState<{ opportunity: any; studentName: string; institutionName: string; role: string } | null>(null);
  const [assessmentCriterionScores, setAssessmentCriterionScores] = useState<Record<string, { score: number; evidenceNotes: string }>>({});
  const [assessmentReviewDecision, setAssessmentReviewDecision] = useState<'' | 'pass' | 'fail'>('');
  const [assessmentReviewNotes, setAssessmentReviewNotes] = useState('');
  const [assessmentConflictDeclaration, setAssessmentConflictDeclaration] = useState<'unanswered' | 'none' | 'conflict'>('unanswered');
  const [assessmentCalibrationAcknowledged, setAssessmentCalibrationAcknowledged] = useState(false);
  const [assessmentCalibrationSessionId, setAssessmentCalibrationSessionId] = useState('');
  const [assessmentReviewError, setAssessmentReviewError] = useState<string | null>(null);
  const [assessmentSubmission, setAssessmentSubmission] = useState<{ templateId: string; rubricSnapshot?: { version: string; title: string; criteria: Array<{ id: string; label: string; weight: number; anchors: { 1: string; 3: string; 5: string } }> } | null; responseText: string; submittedAt: string; responseHash: string } | null>(null);
  const [assessmentSubmissionLoading, setAssessmentSubmissionLoading] = useState(false);
  const [accommodationFulfilmentDetails, setAccommodationFulfilmentDetails] = useState<Record<string, string>>({});
  const [accommodationFulfilmentBusy, setAccommodationFulfilmentBusy] = useState<string | null>(null);

  const activeRequirement =
    requirements.find((r) => r.id === selectedReqId) || requirements[0] || null;
  const activeCampaign =
    campaigns.find((c) => c.requirementId === activeRequirement?.id) || campaigns[0] || null;
  const billableCampaign = activeCampaign;

  // Compute matches
  const institutionMatches: InstitutionSupplyMatch[] = activeRequirement
    ? getInstitutionMatchesForRequirement(activeRequirement)
    : [];

  const studentMatches: StudentCandidateMatch[] = activeRequirement
    ? getStudentMatchesForRequirement(activeRequirement).filter((m) =>
        m.student.name.toLowerCase().includes(studentSearchQuery.toLowerCase()) ||
        m.student.institutionName.toLowerCase().includes(studentSearchQuery.toLowerCase()) ||
        m.student.skills.some((s) => s.name.toLowerCase().includes(studentSearchQuery.toLowerCase()))
      )
    : [];

  const handleRequestAiInsights = async (studentId: string) => {
    if (!user || !activeCampaign) return;
    const campaignId = activeCampaign.id;
    const key = `${campaignId}:${studentId}`;
    setAiInsightLoadingKey(key);
    setAiInsightErrors((current) => ({ ...current, [key]: '' }));
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/gemini/match-insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ campaignId, studentId }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success || !payload?.data) {
        throw new Error(typeof payload?.error === 'string' ? payload.error : 'AI insights are unavailable. Review the candidate evidence manually.');
      }
      setAiInsightResults((current) => ({ ...current, [key]: payload.data }));
    } catch (error) {
      setAiInsightErrors((current) => ({ ...current, [key]: error instanceof Error ? error.message : 'AI insights are unavailable. Review the candidate evidence manually.' }));
    } finally {
      setAiInsightLoadingKey(null);
    }
  };

  const handleToggleInstitutionSelect = (id: string) => {
    setSelectedInstIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllInstitutions = () => {
    if (selectedInstIds.length === institutionMatches.length) {
      setSelectedInstIds([]);
    } else {
      setSelectedInstIds(institutionMatches.map((m) => m.institution.id));
    }
  };

  const handleDispatchCallForTalent = () => {
    if (!activeCampaign || selectedInstIds.length === 0) return;
    sendCallForTalent(activeCampaign.id, selectedInstIds);
    setCallSuccessMessage(
      `Sent hiring drive invitations to ${selectedInstIds.length} colleges for ${activeRequirement?.vacancies} openings!`
    );
    setSelectedInstIds([]);
    setTimeout(() => setCallSuccessMessage(null), 5000);
  };

  // Bulk Candidate Operations Handlers
  const handleToggleCandidateSelect = (studentId: string) => {
    setSelectedCandidateIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const handleSelectAllVisibleCandidates = () => {
    const selectableIds = studentMatches
      .filter((m) => !m.visibilityDenied)
      .map((m) => m.student.id);
    if (selectedCandidateIds.length === selectableIds.length) {
      setSelectedCandidateIds([]);
    } else {
      setSelectedCandidateIds(selectableIds);
    }
  };

  const handleResolveCallCounter = async (callId: string, decision: 'accepted' | 'declined') => {
    try {
      await resolveCallCounter(callId, decision);
      setCallSuccessMessage(decision === 'accepted' ? 'Institution counteroffer accepted. The agreed extension is now active.' : 'Institution counteroffer declined.');
    } catch (error) {
      console.error('Counteroffer resolution failed', error);
      setCallSuccessMessage('Counteroffer could not be resolved. Refresh the call and try again.');
    }
  };

  const handleSelectTopMatches = () => {
    const topIds = studentMatches
      .filter((m) => !m.visibilityDenied && m.candidateFitScore >= 85)
      .map((m) => m.student.id);
    setSelectedCandidateIds(topIds);
  };

  const handleBatchAdvanceCandidates = async (targetStage: 'shortlisted' | 'interviewing' | 'offered') => {
    if (selectedCandidateIds.length === 0) return;
    const tasks = selectedCandidateIds.map(async (studentId) => {
      const opp = studentOpportunities.find(
        (o) => o.studentId === studentId && (o.campaignId === activeCampaign?.id || !o.campaignId)
      );
      if (!opp) return false;
      await advanceCandidateStage(opp.id, targetStage, targetStage === 'offered' ? { offer: { salaryLPA: Number(activeRequirement?.salaryMinLPA || 0), terms: `Campus offer for ${activeRequirement?.role || opp.role || 'the selected role'}.` } } : undefined);
      return true;
    });
    const results = await Promise.allSettled(tasks);
    const succeeded = results.filter(result => result.status === 'fulfilled' && result.value).length;
    const failed = selectedCandidateIds.length - succeeded;
    setCallSuccessMessage(`Batch ${targetStage.toUpperCase()}: ${succeeded} completed; ${failed} not advanced. Review consent and assessment gates for failures.`);
    setSelectedCandidateIds([]);
    setTimeout(() => setCallSuccessMessage(null), 7000);
  };

  const handleOpenAssessmentReview = async (candidate: { opportunity: any; studentName: string; institutionName: string; role: string }) => {
    setAssessmentReviewCandidate(candidate);
    setAssessmentCriterionScores({});
    setAssessmentReviewDecision('');
    setAssessmentReviewNotes('');
    setAssessmentConflictDeclaration('unanswered');
    setAssessmentCalibrationAcknowledged(false);
    setAssessmentCalibrationSessionId('');
    setAssessmentReviewError(null);
    setAssessmentSubmission(null);
    setAssessmentSubmissionLoading(true);
    try {
      if (!user) throw new Error('Authentication is required');
      const token = await user.getIdToken();
      const response = await fetch(`/api/recruitment/assessment-submissions/${encodeURIComponent(candidate.opportunity.id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error(`Assessment retrieval failed (${response.status})`);
      const result = await response.json();
      setAssessmentSubmission(result.submission);
      setAssessmentCriterionScores(Object.fromEntries((result.submission?.rubricSnapshot?.criteria || []).map((criterion: { id: string }) => [criterion.id, { score: 0, evidenceNotes: '' }])));
    } catch (error) {
      console.error('Assessment submission retrieval failed', error);
      setAssessmentReviewError('The assessment response could not be retrieved. Confirm current candidate consent and retry.');
    } finally {
      setAssessmentSubmissionLoading(false);
    }
  };

  const handleSubmitAssessmentReview = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!assessmentReviewCandidate || !assessmentSubmission?.rubricSnapshot || assessmentSubmissionLoading || !assessmentReviewDecision || assessmentReviewNotes.trim().length < 10 || assessmentConflictDeclaration !== 'none' || !assessmentCalibrationAcknowledged || assessmentCalibrationSessionId.trim().length < 8) {
      setAssessmentReviewError('A published rubric, pass/fail decision and meaningful review notes are required.');
      return;
    }
    const criterionScores = assessmentSubmission.rubricSnapshot.criteria.map((criterion) => ({
      criterionId: criterion.id,
      score: assessmentCriterionScores[criterion.id]?.score || 0,
      evidenceNotes: assessmentCriterionScores[criterion.id]?.evidenceNotes || '',
    }));
    if (criterionScores.some((entry) => entry.score < 1 || entry.score > 5 || entry.evidenceNotes.trim().length < 10)) {
      setAssessmentReviewError('Score every criterion from 1 to 5 and record at least 10 characters of criterion-specific evidence.');
      return;
    }
    try {
      await reviewCandidateAssessment(assessmentReviewCandidate.opportunity.id, criterionScores, assessmentReviewDecision, assessmentReviewNotes.trim(), 'none', assessmentCalibrationAcknowledged, assessmentCalibrationSessionId.trim());
      setAssessmentReviewCandidate(null);
      setCallSuccessMessage(assessmentReviewDecision === 'pass' ? 'Assessment review passed. The candidate is now eligible for shortlisting.' : 'Assessment review recorded as not passed.');
    } catch (error) {
      console.error('Assessment review failed', error);
      setAssessmentReviewError('Assessment review could not be saved. Refresh the opportunity and retry.');
    }
  };

  const handleReportAccommodationFulfilment = async (opportunity: any) => {
    const caseId = String(opportunity.assessmentAccommodationCaseId || '');
    const details = String(accommodationFulfilmentDetails[caseId] || '').trim();
    if (!caseId || details.length < 20 || details.length > 1000) return;
    setAccommodationFulfilmentBusy(caseId);
    try {
      await recordAssessmentAccommodationFulfilment(caseId, details);
      setAccommodationFulfilmentDetails(prev => ({ ...prev, [caseId]: '' }));
      setCallSuccessMessage('Accommodation delivery attestation recorded. Candidate confirmation is still required.');
    } catch {
      setCallSuccessMessage('Accommodation delivery attestation could not be recorded. Confirm case status and employer authorization.');
    } finally { setAccommodationFulfilmentBusy(null); }
  };

  const handleAttestCalibrationAttendance = async () => {
    const sessionId = assessmentCalibrationSessionId.trim();
    if (sessionId.length < 8) { setAssessmentReviewError('Enter a valid published calibration session ID first.'); return; }
    try {
      await recordCalibrationAttendance(sessionId);
      setAssessmentReviewError(null);
      setCallSuccessMessage('Calibration attendance self-attestation recorded. This is not independent proof of attendance.');
    } catch {
      setAssessmentReviewError('Attendance could not be recorded. Confirm that you are a listed participant in this published session.');
    }
  };

  const handleOpenScorecard = (candidate: {
    opportunity: any;
    studentName: string;
    institutionName: string;
    role: string;
  }) => {
    setActiveScorecardCandidate(candidate);
    setScorecardError(null);
    setScorecardRatings({
      technicalRigor: 0,
      problemSolving: 0,
      communication: 0,
      roleSpecificJudgment: 0,
      recommendation: '',
      notes: '',
    });
  };

  const handleSubmitScorecard = async () => {
    if (!activeScorecardCandidate) return;
    if ([scorecardRatings.technicalRigor, scorecardRatings.problemSolving, scorecardRatings.communication, scorecardRatings.roleSpecificJudgment].some(value => value < 1) || !scorecardRatings.recommendation || scorecardRatings.notes.trim().length < 10) {
      setScorecardError('Complete all four ratings, choose a hiring recommendation, and provide at least 10 characters of evidence-based notes.');
      return;
    }
    setScorecardError(null);
    const opp = activeScorecardCandidate.opportunity;
    const overallRating = Math.round(
      (scorecardRatings.technicalRigor +
        scorecardRatings.problemSolving +
        scorecardRatings.communication +
        scorecardRatings.roleSpecificJudgment) / 4
    );

    const formattedFeedback = `[RUBRIC EVALUATION] Rigor: ${scorecardRatings.technicalRigor}/5, Logic: ${scorecardRatings.problemSolving}/5, Comms: ${scorecardRatings.communication}/5, Role-specific judgment: ${scorecardRatings.roleSpecificJudgment}/5. Verdict: ${scorecardRatings.recommendation.toUpperCase()}. Notes: ${scorecardRatings.notes || 'Meets campus hiring baseline.'}`;

    if (opp?.id) {
      const nextStage = scorecardRatings.recommendation === 'no_hire' ? 'rejected' : 'offered';
      try {
        await advanceCandidateStage(opp.id, nextStage, nextStage === 'offered' ? {
          interviewFeedback: formattedFeedback,
          offer: { salaryLPA: Number(opp.salaryLPA || activeRequirement?.salaryMinLPA || 0), terms: `Offer issued after employer scorecard approval for ${opp.role || activeRequirement?.role || 'the selected role'}.` },
        } : {
          interviewFeedback: formattedFeedback,
        });
      } catch (error) {
        console.error('Interview scorecard transition failed', error);
        setScorecardSuccessToast('Scorecard transition was not saved. Refresh the opportunity and retry.');
        return;
      }
    }

    setScorecardSuccessToast(`Evaluation scorecard recorded for ${activeScorecardCandidate.studentName}. Verdict: ${scorecardRatings.recommendation.toUpperCase()} (Rating: ${overallRating}/5)`);
    setActiveScorecardCandidate(null);
    setTimeout(() => setScorecardSuccessToast(null), 5000);
  };

  // Display only persisted campaign activity; never substitute illustrative figures for live metrics.
  const funnel = {
    requiredVacancies: Number(activeCampaign?.funnel?.requiredVacancies ?? activeCampaign?.requirement?.vacancies ?? 0),
    institutionsInvited: Number(activeCampaign?.funnel?.institutionsInvited ?? 0),
    institutionsAccepted: Number(activeCampaign?.funnel?.institutionsAccepted ?? 0),
    studentsInvited: Number(activeCampaign?.funnel?.studentsInvited ?? 0),
    applicationsConsented: Number(activeCampaign?.funnel?.applicationsConsented ?? 0),
    assessmentsCompleted: Number(activeCampaign?.funnel?.assessmentsCompleted ?? 0),
    shortlisted: Number(activeCampaign?.funnel?.shortlisted ?? 0),
    interviewed: Number(activeCampaign?.funnel?.interviewed ?? 0),
    offersMade: Number(activeCampaign?.funnel?.offersMade ?? 0),
    offersAccepted: Number(activeCampaign?.funnel?.offersAccepted ?? 0),
    joined: Number(activeCampaign?.funnel?.joined ?? 0),
  };
  const hireCompletionPct = funnel.requiredVacancies > 0
    ? Math.min(100, Math.round((funnel.joined / funnel.requiredVacancies) * 100))
    : 0;
  const optedInPct = funnel.studentsInvited > 0
    ? Math.min(100, Math.round((funnel.applicationsConsented / funnel.studentsInvited) * 100))
    : 0;

  return (
    <div className="space-y-6 pb-12 font-sans text-slate-900">
      {billableCampaign && <CommercialCampaignCheckout campaignId={billableCampaign.id} defaultVacancies={billableCampaign.requirement.vacancies || 1} defaultInstitutions={Math.max(1, billableCampaign.targetedInstitutionIds?.length || 1)} />}
      {/* Employer Banner Header */}
      <div className="bg-white p-6 border border-slate-300 shadow-2xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-4">
            <div className="w-14 h-14 bg-white border border-slate-300 flex items-center justify-center text-3xl">
              {currentEmployer.logo}
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h1 className="text-2xl font-black uppercase italic tracking-tight text-slate-900">{currentEmployer.name}</h1>
                <span className={`inline-flex items-center px-2 py-0.5 text-[10px] font-mono font-bold uppercase border border-slate-300 ${currentEmployer.verificationStatus === 'verified' ? 'bg-slate-100 text-indigo-600' : 'bg-amber-50 text-amber-700'}`}>
                  <ShieldCheck className="w-3 h-3 mr-1" />
                  {currentEmployer.verificationStatus === 'verified' ? 'VERIFIED EMPLOYER' : currentEmployer.verificationStatus === 'rejected' ? 'VERIFICATION REJECTED' : 'VERIFICATION PENDING'}
                </span>
              </div>
              <p className="text-xs font-mono text-slate-500 mt-1 flex items-center space-x-3">
                <span className="uppercase">{currentEmployer.industry}</span>
                <span>//</span>
                <span className="flex items-center">
                  <MapPin className="w-3 h-3 mr-1 text-slate-500" />
                  {currentEmployer.headquarters}
                </span>
                <span>//</span>
                <span>TOTAL HIRES: <strong className="text-indigo-600">{currentEmployer.totalHiresCount}</strong></span>
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-3">
            <button
              id="create-demand-btn"
              onClick={() => setIsDemandModalOpen(true)}
              disabled={currentEmployer.verificationStatus !== 'verified'}
              title={currentEmployer.verificationStatus !== 'verified' ? 'Employer verification is required before posting a hiring requirement.' : undefined}
              className="inline-flex items-center space-x-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-mono font-black uppercase text-xs tracking-wider transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Plus className="w-4 h-4" />
              <span>POST NEW JOB OPENING</span>
            </button>
          </div>
        </div>

        {/* Sub Navigation Bar for Employer Views */}
        <div className="mt-6 pt-4 border-t border-slate-200 flex flex-wrap gap-2">
          <button
            id="tab-campaigns"
            onClick={() => setActiveTab('campaigns')}
            className={`px-3.5 py-1.5 text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer ${
              activeTab === 'campaigns'
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-500 hover:text-slate-900 border border-slate-200'
            }`}
          >
            Hiring Pipeline
          </button>
          <button
            id="tab-level1"
            onClick={() => setActiveTab('level1_institutions')}
            className={`px-3.5 py-1.5 text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer flex items-center space-x-1.5 ${
              activeTab === 'level1_institutions'
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-500 hover:text-slate-900 border border-slate-200'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Colleges & Universities</span>
          </button>
          <button
            id="tab-level2"
            onClick={() => setActiveTab('level2_students')}
            className={`px-3.5 py-1.5 text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer flex items-center space-x-1.5 ${
              activeTab === 'level2_students'
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-500 hover:text-slate-900 border border-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Matched Candidates</span>
          </button>
          <button
            id="tab-reputation"
            onClick={() => setActiveTab('reputation_matrix')}
            className={`px-3.5 py-1.5 text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer flex items-center space-x-1.5 ${
              activeTab === 'reputation_matrix'
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-500 hover:text-slate-900 border border-slate-200'
            }`}
          >
            <Award className="w-3.5 h-3.5" />
            <span>College Track Record</span>
          </button>
          <button
            id="tab-market-graph"
            onClick={() => setActiveTab('market_graph')}
            className={`px-3.5 py-1.5 text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer flex items-center space-x-1.5 ${
              activeTab === 'market_graph'
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-500 hover:text-slate-900 border border-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Student Pool Overview</span>
          </button>
        </div>
      </div>

      {/* Success Notification */}
      {callSuccessMessage && (
        <div className="bg-white border-l-4 border-indigo-600 border-y border-r border-slate-300 text-slate-900 px-4 py-3 flex items-center justify-between shadow-sm">
          <div className="flex items-center space-x-2 text-xs font-mono font-bold">
            <CheckCircle2 className="w-4 h-4 text-indigo-600" />
            <span>{callSuccessMessage}</span>
          </div>
          <button
            onClick={() => setCallSuccessMessage(null)}
            className="text-[10px] font-mono uppercase text-slate-500 hover:text-slate-900 hover:underline cursor-pointer"
          >
            DISMISS
          </button>
        </div>
      )}

      {/* Requirement Selector if multiple exist */}
      {requirements.length > 1 && (
        <div className="bg-white p-4 border border-slate-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <span className="text-[10px] font-mono font-bold text-indigo-600 uppercase tracking-wider">
              SELECT JOB OPENING:
            </span>
            <select
              value={selectedReqId}
              onChange={(e) => setSelectedReqId(e.target.value)}
              aria-label="Select Active Hiring Campaign"
              className="text-xs font-mono font-bold text-slate-900 bg-white border border-slate-300 px-3 py-1.5 focus:border-indigo-600 focus:outline-none"
            >
              {requirements.map((req) => (
                <option key={req.id} value={req.id}>
                  {req.role} ({req.vacancies} Openings) - {req.joiningWindow}
                </option>
              ))}
            </select>
          </div>
          <div className="text-xs font-mono text-slate-500">
            LOCATIONS: <strong className="text-slate-900">{activeRequirement?.locations.join(', ')}</strong> // SALARY: <strong className="text-indigo-600">₹{activeRequirement?.salaryMinLPA} - {activeRequirement?.salaryMaxLPA} LPA</strong>
          </div>
        </div>
      )}

      {/* TAB 1: CAMPAIGNS & HIRING PIPELINE */}
      {activeTab === 'campaigns' && (
        <div className="space-y-6">
          {/* Active Requirement Card */}
          {activeRequirement && (
            <div className="bg-white p-6 border border-slate-300">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-white text-indigo-600 border border-slate-300">
                      JOB OPENING #{activeRequirement.id.slice(-4)}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">POSTED ON {new Date(activeRequirement.createdAt).toLocaleDateString()}</span>
                  </div>
                  <h2 className="text-xl font-black uppercase tracking-tight text-slate-900 mt-1">{activeRequirement.role}</h2>
                  <p className="text-xs text-slate-500 mt-1 max-w-3xl font-sans">
                    {activeRequirement.candidateProfileSummary}
                  </p>
                </div>

                <div className="flex flex-wrap gap-3 text-xs">
                  <div className="bg-white p-3 border border-slate-300 min-w-[120px]">
                    <span className="text-[10px] font-mono uppercase text-slate-500 block">Openings</span>
                    <span className="text-xl font-mono font-black text-indigo-600">{activeRequirement.vacancies}</span>
                  </div>
                  <div className="bg-white p-3 border border-slate-300 min-w-[140px]">
                    <span className="text-[10px] font-mono uppercase text-slate-500 block">Salary Package</span>
                    <span className="text-sm font-mono font-bold text-slate-900">₹{activeRequirement.salaryMinLPA} - {activeRequirement.salaryMaxLPA} LPA</span>
                  </div>
                  <div className="bg-white p-3 border border-slate-300 min-w-[130px]">
                    <span className="text-[10px] font-mono uppercase text-slate-500 block">Joining Date</span>
                    <span className="text-xs font-mono font-bold text-slate-900">{activeRequirement.joiningWindow}</span>
                  </div>
                </div>
              </div>

              {/* Skills & Branches Required */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[10px] uppercase text-slate-500 mr-1">Required Skills:</span>
                  {activeRequirement.requiredSkills.map((sk, idx) => (
                    <span key={idx} className="px-2 py-0.5 bg-white font-mono text-[10px] text-slate-900 border border-slate-300">
                      {sk}
                    </span>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[10px] uppercase text-slate-500 mr-1">Target Degrees / Branches:</span>
                  {activeRequirement.branches.map((br, idx) => (
                    <span key={idx} className="px-2 py-0.5 bg-white font-mono text-[10px] text-indigo-600 border border-slate-300">
                      {br}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Unified Recruitment Funnel */}
          <div className="bg-white p-6 border border-slate-300">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-indigo-600">
                  HIRING STAGES & PROGRESS
                </div>
                <h3 className="text-xl font-black uppercase italic tracking-tight text-slate-900 flex items-center space-x-2">
                  <span>Candidate Hiring Funnel</span>
                </h3>
              </div>
              <span className="text-xs font-mono font-bold px-3 py-1 bg-white text-indigo-600 border border-slate-300">
                TARGET: {funnel.requiredVacancies} HIRES ({hireCompletionPct}% COMPLETED)
              </span>
            </div>

            {/* Funnel Stage Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
              <div className="bg-white p-3 border border-slate-200 text-center">
                <span className="text-[9px] font-mono uppercase text-slate-500 block">Colleges</span>
                <span className="text-lg font-mono font-black text-slate-900">{funnel.institutionsInvited}</span>
                <span className="text-[9px] font-mono text-indigo-600 block mt-0.5">
                  {funnel.institutionsAccepted} Accepted
                </span>
              </div>

              <div className="bg-white p-3 border border-slate-200 text-center">
                <span className="text-[9px] font-mono uppercase text-slate-500 block">Eligible Pool</span>
                <span className="text-lg font-mono font-black text-slate-900">{funnel.studentsInvited.toLocaleString()}</span>
                <span className="text-[9px] font-mono text-slate-500 block mt-0.5">Total Students</span>
              </div>

              <div className="bg-white p-3 border border-slate-200 text-center">
                <span className="text-[9px] font-mono uppercase text-slate-500 block">Applied</span>
                <span className="text-lg font-mono font-black text-slate-900">{funnel.applicationsConsented.toLocaleString()}</span>
                <span className="text-[9px] font-mono text-indigo-600 block mt-0.5">
                  {optedInPct}% Opted In
                </span>
              </div>

              <div className="bg-white p-3 border border-slate-200 text-center">
                <span className="text-[9px] font-mono uppercase text-slate-500 block">Assessments Submitted</span>
                <span className="text-lg font-mono font-black text-slate-900">{funnel.assessmentsCompleted.toLocaleString()}</span>
                <span className="text-[9px] font-mono text-slate-500 block mt-0.5">Submitted for review</span>
              </div>

              <div className="bg-white p-3 border border-slate-200 text-center">
                <span className="text-[9px] font-mono uppercase text-slate-500 block">Shortlisted</span>
                <span className="text-lg font-mono font-black text-slate-900">{funnel.shortlisted.toLocaleString()}</span>
                <span className="text-[9px] font-mono text-indigo-600 block mt-0.5">Employer reviewed</span>
              </div>

              <div className="bg-white p-3 border border-slate-200 text-center">
                <span className="text-[9px] font-mono uppercase text-slate-500 block">Interviewed</span>
                <span className="text-lg font-mono font-black text-slate-900">{funnel.interviewed.toLocaleString()}</span>
                <span className="text-[9px] font-mono text-slate-500 block mt-0.5">Technical & HR</span>
              </div>

              <div className="bg-white p-3 border border-slate-200 text-center">
                <span className="text-[9px] font-mono uppercase text-slate-500 block">Offers Made</span>
                <span className="text-lg font-mono font-black text-slate-900">{funnel.offersMade}</span>
                <span className="text-[9px] font-mono text-indigo-600 block mt-0.5">{funnel.offersAccepted} Accepted</span>
              </div>

              <div className="bg-slate-100 p-3 border border-indigo-600 text-center">
                <span className="text-[9px] font-mono uppercase font-black text-indigo-600 block">Joined</span>
                <span className="text-2xl font-mono font-black text-indigo-600">{funnel.joined}</span>
                <span className="text-[9px] font-mono uppercase text-slate-900 block mt-0.5">Hired</span>
              </div>
            </div>

            {/* Visual Funnel Conversion Bar */}
            <div className="mt-6">
              <div className="flex justify-between text-[11px] font-mono text-slate-500 mb-1.5">
                <span>RECRUITMENT CONVERSION FLOW</span>
                <span className="text-indigo-600">{funnel.joined} / {funnel.requiredVacancies} POSITIONS FILLED</span>
              </div>
              <div className="w-full h-3 bg-white border border-slate-300 overflow-hidden" aria-label={`${hireCompletionPct}% of hiring target completed`}>
                <div className="bg-indigo-600 h-full transition-all" style={{ width: `${hireCompletionPct}%` }} title={`${funnel.joined} of ${funnel.requiredVacancies} positions filled`} />
              </div>
            </div>
          </div>

          {/* Active Invitations Sent */}
          <div className="bg-white p-6 border border-slate-300">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-indigo-600">
                  COLLEGE INVITATIONS
                </div>
                <h3 className="text-xl font-black uppercase italic tracking-tight text-slate-900 flex items-center space-x-2">
                  <span>Invitations Sent to Colleges</span>
                </h3>
              </div>
              <button
                onClick={() => setActiveTab('level1_institutions')}
                className="text-xs font-mono font-bold uppercase text-indigo-600 hover:underline flex items-center space-x-1 cursor-pointer"
              >
                <span>INVITE MORE COLLEGES</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-300 bg-white text-slate-500 uppercase tracking-wider font-bold text-[10px]">
                    <th className="py-3 px-3">College Name</th>
                    <th className="py-3 px-3">Job Role</th>
                    <th className="py-3 px-3 text-center">Openings Requested</th>
                    <th className="py-3 px-3 text-center">Status</th>
                    <th className="py-3 px-3">Placement Officer Response & Notes</th>
                    <th className="py-3 px-3 text-right">Available Students</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-900">
                  {callsForTalent.map((call) => (
                    <tr key={call.id} className="hover:bg-white transition-colors">
                      <td className="py-3 px-3 font-bold text-slate-900 flex items-center space-x-2">
                        <Building2 className="w-4 h-4 text-indigo-600 shrink-0" />
                        <span>{call.institutionName}</span>
                      </td>
                      <td className="py-3 px-3 text-slate-600">{call.role}</td>
                      <td className="py-3 px-3 text-center font-bold text-indigo-600">{call.vacanciesRequested}</td>
                      <td className="py-3 px-3 text-center">
                        <CallStatusBadge status={call.status} />
                      </td>
                      <td className="py-3 px-3 text-slate-500 max-w-xs truncate font-sans">
                        {call.responseNotes || <span className="text-slate-500 italic">Waiting for Placement Officer review...</span>}
                      </td>
                      <td className="py-3 px-3 text-right">
                        {call.offeredCandidatesCount ? (
                          <span className="font-bold text-indigo-600 bg-slate-100 px-2 py-0.5 border border-slate-300">
                            {call.offeredCandidatesCount} students
                          </span>
                        ) : (
                          <span className="text-slate-500">-</span>
                        )}
                        {call.status === 'counter' && (
                          <div className="mt-2 flex justify-end gap-2">
                            <button type="button" onClick={() => void handleResolveCallCounter(call.id, 'accepted')} className="px-2 py-1 text-[10px] font-mono font-bold uppercase bg-indigo-600 text-white hover:bg-indigo-700">Accept counter</button>
                            <button type="button" onClick={() => void handleResolveCallCounter(call.id, 'declined')} className="px-2 py-1 text-[10px] font-mono font-bold uppercase border border-slate-300 text-slate-600 hover:bg-slate-100">Decline</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LEVEL 1 — COLLEGES & UNIVERSITIES */}
      {activeTab === 'level1_institutions' && (
        <div className="space-y-6">
          <div className="bg-white p-6 border border-slate-300">
            <div className="max-w-3xl">
              <div className="font-mono text-[10px] uppercase tracking-wider text-indigo-600">
                CAMPUS OUTREACH
              </div>
              <h2 className="text-2xl font-black uppercase italic tracking-tight text-slate-900 mt-1">Discover Partner Colleges</h2>
              <p className="text-xs text-slate-500 mt-1 font-sans">
                Review colleges matching your criteria, see past hiring success rates, and send invitations directly to their placement offices.
              </p>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
              <div className="text-xs font-mono text-slate-500">
                JOB OPENING: <strong className="text-slate-900">{activeRequirement?.role}</strong> ({activeRequirement?.vacancies} openings)
              </div>
              <div className="flex items-center space-x-3">
                <button
                  onClick={handleSelectAllInstitutions}
                  className="px-3 py-1.5 text-xs font-mono font-bold uppercase bg-white text-slate-600 hover:text-slate-900 border border-slate-300 transition-colors cursor-pointer"
                >
                  {selectedInstIds.length === institutionMatches.length ? 'DESELECT ALL' : 'SELECT ALL COLLEGES'}
                </button>
                <button
                  id="dispatch-call-btn"
                  onClick={handleDispatchCallForTalent}
                  disabled={selectedInstIds.length === 0}
                  className="inline-flex items-center space-x-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-mono font-black uppercase tracking-tight transition-all cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>SEND INVITATION ({selectedInstIds.length})</span>
                </button>
              </div>
            </div>
          </div>

          {/* Institutional Match Table */}
          <div className="bg-white p-6 border border-slate-300">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-300 bg-white text-slate-500 uppercase tracking-wider font-bold text-[10px]">
                    <th className="py-3 px-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={selectedInstIds.length === institutionMatches.length && institutionMatches.length > 0}
                        onChange={handleSelectAllInstitutions}
                        className="cursor-pointer accent-indigo-600"
                      />
                    </th>
                    <th className="py-3 px-3">College & Location</th>
                    <th className="py-3 px-3 text-center">Match Score</th>
                    <th className="py-3 px-3 text-center">Total Students</th>
                    <th className="py-3 px-3 text-center">Top Matches</th>
                    <th className="py-3 px-3 text-center">Looking for Jobs</th>
                    <th className="py-3 px-3 text-center">Past Offer Rate</th>
                    <th className="py-3 px-3 text-center">Joining Rate</th>
                    <th className="py-3 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-900">
                  {institutionMatches.map(({ institution, fitScore, eligibleStudentsCount, strongMatchCount, availableSeekingCount, reasons, historicalPerformance }) => {
                    const isSelected = selectedInstIds.includes(institution.id);
                    const existingCall = callsForTalent.find(
                      (c) => c.institutionId === institution.id && c.campaignId === activeCampaign?.id
                    );

                    return (
                      <tr
                        key={institution.id}
                        className={`hover:bg-white transition-colors ${isSelected ? 'bg-white border-l-2 border-indigo-600' : ''}`}
                      >
                        <td className="py-3.5 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleInstitutionSelect(institution.id)}
                            className="cursor-pointer accent-indigo-600"
                          />
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-slate-900 flex items-center space-x-2">
                            <Building2 className="w-4 h-4 text-indigo-600 shrink-0" />
                            <span>{institution.name}</span>
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            {institution.city}, {institution.state} // {institution.type}
                          </div>
                          <div className="text-[10px] text-indigo-600 mt-1 font-sans">
                            {reasons[0]}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          <span className="inline-flex items-center px-2 py-0.5 text-xs font-mono font-black bg-slate-100 text-indigo-600 border border-slate-300">
                            {fitScore}%
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-center font-bold text-slate-900">{eligibleStudentsCount.toLocaleString()}</td>
                        <td className="py-3.5 px-3 text-center font-bold text-indigo-600">{strongMatchCount.toLocaleString()}</td>
                        <td className="py-3.5 px-3 text-center font-bold text-slate-900">{availableSeekingCount.toLocaleString()}</td>
                        <td className="py-3.5 px-3 text-center font-semibold text-slate-600">
                          {historicalPerformance.offerRatePercent}%
                        </td>
                        <td className="py-3.5 px-3 text-center font-semibold text-indigo-600">
                          {historicalPerformance.joiningRatePercent}%
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          {existingCall ? (
                            <CallStatusBadge status={existingCall.status} />
                          ) : (
                            <button
                              onClick={() => {
                                handleToggleInstitutionSelect(institution.id);
                                if (!isSelected) {
                                  sendCallForTalent(activeCampaign!.id, [institution.id]);
                                  setCallSuccessMessage(`Sent invitation to ${institution.name}`);
                                }
                              }}
                              className="px-3 py-1.5 text-xs font-mono font-bold uppercase bg-indigo-600 hover:bg-indigo-700 text-white transition-all cursor-pointer"
                            >
                              INVITE
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: LEVEL 2 — MATCHED CANDIDATES */}
      {activeTab === 'level2_students' && (
        <div className="space-y-6">
          <div className="bg-white p-6 border border-slate-300">
            <div className="max-w-3xl">
              <div className="font-mono text-[10px] uppercase tracking-wider text-indigo-600">
                STUDENT CANDIDATES
              </div>
              <h2 className="text-2xl font-black uppercase italic tracking-tight text-slate-900 mt-1">Search & Filter Matched Candidates</h2>
              <p className="text-xs text-slate-500 mt-1 font-sans">
                Browse verified student candidates across all partner campuses. Match scores are based on verified domain skills, subject test benchmarks, and academic records.
              </p>
            </div>

            <div className="mt-4 pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="relative w-full max-w-md">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={studentSearchQuery}
                  onChange={(e) => setStudentSearchQuery(e.target.value)}
                  placeholder="Filter by student name, domain skill, branch, or college..."
                  className="w-full pl-9 pr-4 py-2 bg-white text-slate-900 text-xs font-mono border border-slate-300 focus:border-indigo-600 focus:outline-none placeholder-slate-400"
                />
              </div>
              <span className="text-xs font-mono text-slate-500">
                FOUND <strong className="text-indigo-600">{studentMatches.length}</strong> MATCHING CANDIDATES
              </span>
            </div>

            {/* Batch Selection & Fast Filter Controls */}
            <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
              <div className="flex items-center space-x-2">
                <span className="text-slate-500 uppercase font-bold text-[10px]">Batch Actions:</span>
                <button
                  onClick={handleSelectAllVisibleCandidates}
                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold uppercase text-[10px] border border-slate-300 transition-colors cursor-pointer flex items-center space-x-1"
                >
                  <CheckSquare className="w-3 h-3 text-indigo-600" />
                  <span>Select All Visible</span>
                </button>
                <button
                  onClick={handleSelectTopMatches}
                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold uppercase text-[10px] border border-slate-300 transition-colors cursor-pointer flex items-center space-x-1"
                >
                  <Star className="w-3 h-3 text-amber-500" />
                  <span>Select &gt;85% Matches</span>
                </button>
                {selectedCandidateIds.length > 0 && (
                  <button
                    onClick={() => setSelectedCandidateIds([])}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-500 font-bold uppercase text-[10px] border border-slate-300 transition-colors cursor-pointer"
                  >
                    Clear ({selectedCandidateIds.length})
                  </button>
                )}
              </div>

              {selectedCandidateIds.length > 0 && (
                <div className="flex items-center space-x-2">
                  <span className="text-[11px] font-bold text-indigo-600">
                    {selectedCandidateIds.length} Candidates Selected
                  </span>
                  <button
                    onClick={() => handleBatchAdvanceCandidates('shortlisted')}
                    className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold uppercase text-[10px] cursor-pointer shadow-sm"
                  >
                    Batch Shortlist
                  </button>
                  <button
                    onClick={() => handleBatchAdvanceCandidates('interviewing')}
                    className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold uppercase text-[10px] cursor-pointer shadow-sm"
                  >
                    Batch Interview
                  </button>
                  <button
                    onClick={() => handleBatchAdvanceCandidates('offered')}
                    className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold uppercase text-[10px] cursor-pointer shadow-sm"
                  >
                    Batch Make Offers
                  </button>
                </div>
              )}
            </div>
          </div>

          {scorecardSuccessToast && (
            <div className="p-3 bg-emerald-50 border-l-4 border-emerald-600 text-emerald-900 text-xs font-mono font-bold flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{scorecardSuccessToast}</span>
              </div>
              <button
                onClick={() => setScorecardSuccessToast(null)}
                className="text-[10px] text-emerald-700 uppercase hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Candidate Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {studentMatches.map(({ student, candidateFitScore, matchedSkills, alignmentPoints, aiRecommendation, visibilityDenied, visibilityStatus, redactedReason }) => {
              const activeOpp = studentOpportunities.find(
                (o) => o.studentId === student.id && o.campaignId === activeCampaign?.id
              );

              return (
                <div
                  key={student.id}
                  className={`p-5 border transition-all flex flex-col justify-between ${
                    visibilityDenied
                      ? 'bg-slate-50 border-rose-950/60 opacity-80'
                      : selectedCandidateIds.includes(student.id)
                      ? 'bg-indigo-50/20 border-indigo-600 shadow-md ring-1 ring-indigo-600'
                      : 'bg-white border-slate-300 hover:border-slate-400'
                  }`}
                >
                  <div>
                    {/* Header with Selection Checkbox, Avatar & Fit Score */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center space-x-2.5">
                        {!visibilityDenied && (
                          <button
                            type="button"
                            onClick={() => handleToggleCandidateSelect(student.id)}
                            className="text-slate-400 hover:text-indigo-600 p-0.5 cursor-pointer shrink-0"
                            title={selectedCandidateIds.includes(student.id) ? "Deselect candidate" : "Select for batch action"}
                          >
                            {selectedCandidateIds.includes(student.id) ? (
                              <CheckSquare className="w-4 h-4 text-indigo-600" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-400" />
                            )}
                          </button>
                        )}
                        <img
                          src={student.avatar}
                          alt={student.name}
                          className={`w-11 h-11 object-cover border ${
                            visibilityDenied ? 'border-rose-900 filter grayscale' : 'border-slate-300'
                          }`}
                        />
                        <div>
                          <h3 className="font-bold text-slate-900 text-sm flex items-center space-x-1.5">
                            <span>{student.name}</span>
                            {visibilityDenied ? (
                              <span className="text-[10px] font-mono font-bold text-rose-400 bg-rose-950 px-1.5 py-0.2 border border-rose-800">
                                🔒 PRIVATE
                              </span>
                            ) : (
                              <span className="w-2 h-2 rounded-full bg-indigo-600" title="Actively Seeking" />
                            )}
                          </h3>
                          <p className="text-[10px] font-mono text-slate-500">
                            {student.program} {student.branch.split(' ')[0]} ({student.graduationYear})
                          </p>
                          <p className="text-[10px] font-mono text-indigo-600 truncate max-w-[170px]">
                            {student.institutionName}
                          </p>
                        </div>
                      </div>

                      <div className="text-right">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 text-xs font-mono font-black border ${
                            visibilityDenied
                              ? 'bg-rose-950/50 text-rose-400 border-rose-900'
                              : 'bg-slate-100 text-indigo-600 border-slate-300'
                          }`}
                        >
                          {visibilityDenied ? 'HIDDEN' : `${candidateFitScore}% MATCH`}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 block mt-0.5">
                          {visibilityDenied ? 'Marks Hidden' : `CGPA ${student.cgpa}`}
                        </span>
                      </div>
                    </div>

                    {/* Verified Skills */}
                    <div className="mt-3.5">
                      <span className="text-[9px] font-mono font-bold text-slate-500 uppercase tracking-wider block mb-1.5">
                        Verified Skills
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {student.skills.map((sk, idx) => (
                          <span
                            key={idx}
                            className={`px-1.5 py-0.5 text-[10px] font-mono border ${
                              visibilityDenied
                                ? 'bg-white text-slate-400 border-slate-200'
                                : sk.badge === 'Gold'
                                ? 'bg-slate-100 text-indigo-600 border-indigo-600/40'
                                : 'bg-white text-slate-600 border-slate-300'
                            }`}
                          >
                            {sk.badge === 'Gold' ? '🏆 ' : '✓ '}
                            {sk.name} ({sk.score}%)
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Rationale / Denial Note */}
                    <div
                      className={`mt-3 p-2.5 border text-[11px] ${
                        visibilityDenied
                          ? 'bg-rose-950/20 border-rose-900/50 text-rose-300'
                          : 'bg-white border-slate-200 text-slate-500'
                      }`}
                    >
                      <span
                        className={`font-mono text-[9px] uppercase tracking-wider block mb-0.5 ${
                          visibilityDenied ? 'text-rose-400 font-bold' : 'text-indigo-600'
                        }`}
                      >
                        {visibilityDenied ? '🔒 Student Privacy Setting:' : '✨ Fit Summary:'}
                      </span>
                      <p className="line-clamp-2 font-sans">
                        {visibilityDenied
                          ? redactedReason || 'Student chose to keep their profile private for this company.'
                          : alignmentPoints[0]}
                      </p>
                    </div>
                    {aiInsightResults[`${activeCampaign?.id}:${student.id}`] && (
                      <div className="mt-3 p-3 border border-indigo-200 bg-indigo-50/60 text-xs space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold uppercase text-indigo-700">AI decision support</span>
                          <span className="font-mono font-black text-indigo-700">{aiInsightResults[`${activeCampaign?.id}:${student.id}`].score}% evidence alignment</span>
                        </div>
                        <p className="text-[10px] text-slate-600">Advisory only. A human must review the underlying evidence; this is not a hiring decision.</p>
                        <div><strong className="text-slate-800">Strengths:</strong><ul className="list-disc pl-4 text-slate-700">{aiInsightResults[`${activeCampaign?.id}:${student.id}`].topMatchingStrengths.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
                        <div><strong className="text-slate-800">Development areas:</strong><ul className="list-disc pl-4 text-slate-700">{aiInsightResults[`${activeCampaign?.id}:${student.id}`].areasForRampUp.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
                        <p className="text-slate-700">{aiInsightResults[`${activeCampaign?.id}:${student.id}`].recommendation}</p>
                      </div>
                    )}
                    {aiInsightErrors[`${activeCampaign?.id}:${student.id}`] && <p role="status" className="mt-2 text-[10px] text-rose-600">{aiInsightErrors[`${activeCampaign?.id}:${student.id}`]}</p>}
                  </div>

                  {/* Actions / Stage */}
                  <div className="mt-4 pt-3 border-t border-slate-200 flex items-center justify-between">
                    <div>
                      {visibilityDenied ? (
                        <span className="text-[10px] font-mono text-rose-400 uppercase font-bold">
                          Hidden by Student
                        </span>
                      ) : activeOpp ? (
                        <StageBadge stage={activeOpp.stage} />
                      ) : (
                        <span className="text-[10px] font-mono text-slate-500 uppercase">
                          {student.availability === 'actively_seeking' ? 'Ready to Interview' : 'Open to offers'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center space-x-2">
                      {!visibilityDenied && activeCampaign && (
                        <button
                          type="button"
                          disabled={!user || aiInsightLoadingKey === `${activeCampaign.id}:${student.id}`}
                          onClick={() => handleRequestAiInsights(student.id)}
                          className="px-2.5 py-1 text-xs font-mono font-bold uppercase text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 cursor-pointer"
                          title="Generate consent-checked, job-related AI explanation for human review"
                        >
                          {aiInsightLoadingKey === `${activeCampaign.id}:${student.id}` ? 'Analyzing…' : 'AI Insights'}
                        </button>
                      )}
                      <button
                        onClick={() =>
                          setSelectedCandidateDetail({
                            student,
                            candidateFitScore,
                            matchedSkills,
                            alignmentPoints,
                            aiRecommendation,
                            missingSkills: [],
                            visibilityDenied,
                            visibilityStatus,
                            redactedReason,
                          })
                        }
                        className="px-2.5 py-1 text-xs font-mono font-bold uppercase text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        Profile
                      </button>

                      {!visibilityDenied && activeOpp && ['approved', 'alternative_offered'].includes(activeOpp.assessmentAccommodationOutcome || '') && activeOpp.assessmentAccommodationStatus === 'resolved' && (
                        <div className="w-full max-w-xl p-3 border border-indigo-200 bg-indigo-50 space-y-2">
                          <div className="text-[10px] font-mono font-bold uppercase text-indigo-800">Accommodation delivery attestation</div>
                          <textarea value={accommodationFulfilmentDetails[activeOpp.assessmentAccommodationCaseId] || ''} onChange={event => setAccommodationFulfilmentDetails(prev => ({ ...prev, [activeOpp.assessmentAccommodationCaseId]: event.target.value }))} rows={2} maxLength={1000} placeholder="Describe the adjustment actually provided. Do not include diagnoses or sensitive health details." className="w-full border border-slate-300 p-2 text-xs bg-white" />
                          <button type="button" disabled={accommodationFulfilmentBusy === activeOpp.assessmentAccommodationCaseId || (accommodationFulfilmentDetails[activeOpp.assessmentAccommodationCaseId] || '').trim().length < 20} onClick={() => handleReportAccommodationFulfilment(activeOpp)} className="px-3 py-2 bg-indigo-600 text-white text-[10px] font-mono font-bold uppercase disabled:opacity-40">{accommodationFulfilmentBusy === activeOpp.assessmentAccommodationCaseId ? 'Submitting…' : 'Report delivered adjustment'}</button>
                          <p className="text-[10px] text-slate-600">This is an employer delivery attestation, not independent proof. The candidate must confirm or dispute delivery.</p>
                        </div>
                      )}
                      {!visibilityDenied && activeOpp?.assessmentAccommodationStatus === 'submitted' && (
                        <span className="px-2 py-1 text-[10px] font-mono font-bold uppercase border border-amber-300 text-amber-800">Accommodation request · action required</span>
                      )}
                      {!visibilityDenied && activeOpp && activeOpp.stage === 'assessment_completed' && activeOpp.assessmentStatus !== 'reviewed' && (
                        <button
                          onClick={() => handleOpenAssessmentReview({ opportunity: activeOpp, studentName: student.name, institutionName: student.institutionName, role: activeOpp.role || activeRequirement?.role || 'Candidate Assessment' })}
                          className="px-2.5 py-1 text-xs font-mono font-bold uppercase bg-indigo-600 hover:bg-indigo-700 text-white transition-all cursor-pointer"
                        >
                          Review Assessment
                        </button>
                      )}
                      {!visibilityDenied && activeOpp && activeOpp.stage === 'assessment_completed' && activeOpp.assessmentStatus === 'reviewed' && activeOpp.assessmentReviewDecision === 'pass' && (
                        <button
                          onClick={() => advanceCandidateStage(activeOpp.id, 'shortlisted')}
                          className="px-2.5 py-1 text-xs font-mono font-bold uppercase bg-indigo-600 hover:bg-indigo-700 text-white transition-all cursor-pointer"
                        >
                          Shortlist
                        </button>
                      )}
                      {!visibilityDenied && activeOpp && activeOpp.stage === 'assessment_completed' && activeOpp.assessmentStatus === 'reviewed' && activeOpp.assessmentReviewDecision === 'fail' && (
                        <span className="px-2.5 py-1 text-[10px] font-mono font-bold uppercase border border-rose-300 text-rose-700">Assessment not passed</span>
                      )}

                      {!visibilityDenied && activeOpp && activeOpp.stage === 'shortlisted' && (
                        <button
                          onClick={() => advanceCandidateStage(activeOpp.id, 'interviewing')}
                          className="px-2.5 py-1 text-xs font-mono font-bold uppercase bg-indigo-600 hover:bg-indigo-700 text-white transition-all cursor-pointer"
                        >
                          Schedule Interview
                        </button>
                      )}

                      {!visibilityDenied && activeOpp && (activeOpp.stage === 'interviewing' || activeOpp.stage === 'shortlisted') && (
                        <button
                          onClick={() =>
                            handleOpenScorecard({
                              opportunity: activeOpp,
                              studentName: student.name,
                              institutionName: student.institutionName,
                              role: activeOpp.role || activeRequirement?.role || 'Campus Hire',
                            })
                          }
                          className="px-2.5 py-1 text-xs font-mono font-bold uppercase bg-amber-500 hover:bg-amber-600 text-white transition-all cursor-pointer flex items-center space-x-1"
                          title="Evaluate with role-relevant evidence rubric"
                        >
                          <Star className="w-3 h-3" />
                          <span>Scorecard</span>
                        </button>
                      )}

                      {!visibilityDenied && activeOpp && activeOpp.stage === 'interviewing' && (
                        <button
                          onClick={() => advanceCandidateStage(activeOpp.id, 'offered', { offer: { salaryLPA: Number(activeOpp.salaryLPA || activeRequirement?.salaryMinLPA || 0), terms: `Offer issued for ${activeOpp.role || activeRequirement?.role || 'the selected role'}.` } })}
                          className="px-2.5 py-1 text-xs font-mono font-bold uppercase bg-indigo-600 hover:bg-indigo-700 text-white transition-all cursor-pointer"
                        >
                          Make Offer
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: COLLEGE TRACK RECORD */}
      {activeTab === 'reputation_matrix' && (
        <div className="space-y-6">
          <div className="bg-white p-6 border border-slate-300">
            <div className="font-mono text-[10px] uppercase tracking-wider text-indigo-600">
              COLLEGE PERFORMANCE DATA
            </div>
            <h2 className="text-2xl font-black uppercase italic tracking-tight text-slate-900 mt-1">Past Hiring Success by College & Role</h2>
            <p className="text-xs text-slate-500 mt-1 max-w-3xl font-sans">
              See which colleges consistently produce top talent for specific job roles, including historical offer acceptance and joining rates.
            </p>
          </div>

          <div className="bg-white p-6 border border-slate-300">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-300 bg-white text-slate-500 uppercase tracking-wider font-bold text-[10px]">
                    <th className="py-3 px-3">College</th>
                    <th className="py-3 px-3">Job Domain</th>
                    <th className="py-3 px-3 text-center">Batch Size</th>
                    <th className="py-3 px-3 text-center">Applicants</th>
                    <th className="py-3 px-3 text-center">Offer Rate</th>
                    <th className="py-3 px-3 text-center">Joining Rate</th>
                    <th className="py-3 px-3 text-center">Skill Accuracy</th>
                    <th className="py-3 px-3">Key Strengths</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-900">
                  {reputationMatrix.map((row, idx) => (
                    <tr key={idx} className="hover:bg-white transition-colors">
                      <td className="py-3.5 px-3 font-bold text-slate-900 flex items-center space-x-2">
                        <Building2 className="w-4 h-4 text-indigo-600 shrink-0" />
                        <span>{row.institutionName}</span>
                      </td>
                      <td className="py-3.5 px-3 text-slate-600">{row.roleCategory}</td>
                      <td className="py-3.5 px-3 text-center text-slate-500">{row.eligibleSample}</td>
                      <td className="py-3.5 px-3 text-center text-slate-900">{row.applicants}</td>
                      <td className="py-3.5 px-3 text-center">
                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-mono font-bold bg-slate-100 text-indigo-600 border border-slate-300">
                          {row.offerRatePercent}%
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-center">
                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-mono font-bold bg-slate-100 text-slate-900 border border-slate-300">
                          {row.joiningRatePercent}%
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-center font-bold text-indigo-600">
                        {row.skillAccuracyPercent}%
                      </td>
                      <td className="py-3.5 px-3 text-slate-500 text-[11px] max-w-sm font-sans">
                        {row.notableStrength}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: STUDENT POOL OVERVIEW */}
      {activeTab === 'market_graph' && (
        <div className="space-y-6">
          <div className="bg-white p-6 border border-slate-300">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-indigo-600">
                  STUDENT POOL DIRECTORY
                </div>
                <h3 className="text-xl font-black uppercase italic tracking-tight text-slate-900 flex items-center space-x-2">
                  <span>Student Pool by College & Graduation Batch</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-sans">
                  Overview of available graduating students across colleges and regions.
                </p>
              </div>
            </div>

            <div className="bg-slate-50 text-indigo-600 p-6 font-mono text-xs overflow-x-auto border border-slate-200 leading-relaxed">
              <div className="text-slate-900 font-bold text-sm mb-2 uppercase">Candidate Pool (Role: Software Engineer)</div>
              <div className="text-slate-500">All Partner Colleges</div>
              <div className="pl-4 text-slate-400">│</div>
              {institutions.map((inst, idx) => {
                const totalHighMatch = inst.batches.reduce(
                  (acc, b) => acc + b.branches.reduce((bacc, br) => bacc + br.highMatchCount, 0),
                  0
                );
                const isLast = idx === institutions.length - 1;
                return (
                  <div key={inst.id} className="pl-4">
                    <div>{isLast ? '└── ' : '├── '} <strong className="text-slate-900">{inst.name}</strong> <span className="text-slate-500">({inst.city}, {inst.state})</span></div>
                    <div className="pl-8 text-slate-500">
                      ├── Total Graduating Students: <span className="text-slate-900 font-semibold">{inst.totalStudentSupply}</span>
                    </div>
                    <div className="pl-8 text-slate-500">
                      ├── Test-Ready Candidates: <span className="text-slate-600 font-semibold">{Math.round(inst.totalStudentSupply * 0.6)}</span>
                    </div>
                    <div className="pl-8 text-slate-500">
                      └── Top Matching Profiles: <span className="text-indigo-600 font-bold">{totalHighMatch} matches</span>
                    </div>
                    {!isLast && <div className="text-slate-400">│</div>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Candidate Detail Modal */}
      {selectedCandidateDetail && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white max-w-2xl w-full border border-slate-300 overflow-hidden text-slate-900">
            <div className="bg-white p-6 border-b border-slate-300 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <img
                  src={selectedCandidateDetail.student.avatar}
                  alt={selectedCandidateDetail.student.name}
                  className="w-12 h-12 object-cover border border-slate-300"
                />
                <div>
                  <h3 className="font-bold text-lg text-slate-900">{selectedCandidateDetail.student.name}</h3>
                  <p className="text-xs font-mono text-slate-500">
                    {selectedCandidateDetail.student.program} {selectedCandidateDetail.student.branch} // {selectedCandidateDetail.student.institutionName}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedCandidateDetail(null)}
                className="text-slate-500 hover:text-slate-900 p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
              <div className="flex items-center justify-between bg-white p-3 border border-slate-300">
                <span className="font-mono font-bold uppercase text-slate-500">Job Match Score</span>
                <span className="text-xl font-mono font-black text-indigo-600">{selectedCandidateDetail.candidateFitScore}%</span>
              </div>

              <div>
                <h4 className="font-mono font-bold text-slate-500 uppercase tracking-wider mb-2">Verified Skills</h4>
                <div className="grid grid-cols-2 gap-2">
                  {selectedCandidateDetail.student.skills.map((sk, idx) => (
                    <div key={idx} className="p-2.5 border border-slate-300 bg-white">
                      <div className="flex justify-between font-mono font-bold text-slate-900">
                        <span>{sk.name}</span>
                        <span className="text-indigo-600">{sk.score}%</span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 mt-1">
                        Tested by: {sk.verifiedBy} ({sk.badge} Badge)
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="font-mono font-bold text-slate-500 uppercase tracking-wider mb-2">Student Projects</h4>
                {selectedCandidateDetail.student.projects.map((proj) => (
                  <div key={proj.id} className="p-3 border border-slate-300 bg-white mb-2">
                    <div className="flex justify-between font-bold text-slate-900">
                      <span>{proj.title}</span>
                      {proj.verifiedScore && <span className="font-mono text-indigo-600">Score: {proj.verifiedScore}%</span>}
                    </div>
                    <p className="text-slate-500 mt-1 font-sans">{proj.description}</p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {proj.technologies.map((t, i) => (
                        <span key={i} className="px-1.5 py-0.5 bg-slate-100 font-mono text-slate-900 text-[10px] border border-slate-300">
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 bg-white border-t border-slate-300 flex justify-end">
              <button
                onClick={() => setSelectedCandidateDetail(null)}
                className="px-4 py-2 bg-indigo-600 text-white font-mono font-bold uppercase text-xs cursor-pointer"
              >
                Close Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sticky Bulk Candidate Operations Action Bar */}
      {selectedCandidateIds.length > 0 && activeTab === 'level2_students' && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 bg-slate-900 text-white px-6 py-3 border border-indigo-500 shadow-2xl flex flex-wrap items-center gap-4 animate-bounce-once">
          <div className="flex items-center space-x-2 font-mono text-xs">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
            <strong className="text-indigo-300 font-bold">{selectedCandidateIds.length}</strong>
            <span className="text-slate-300">candidates selected</span>
          </div>

          <div className="h-4 w-px bg-slate-700 hidden sm:block" />

          <div className="flex items-center space-x-2">
            <button
              onClick={() => handleBatchAdvanceCandidates('shortlisted')}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-mono text-xs font-bold uppercase transition-colors cursor-pointer"
            >
              Shortlist ({selectedCandidateIds.length})
            </button>
            <button
              onClick={() => handleBatchAdvanceCandidates('interviewing')}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-mono text-xs font-bold uppercase transition-colors cursor-pointer"
            >
              Schedule Interview ({selectedCandidateIds.length})
            </button>
            <button
              onClick={() => handleBatchAdvanceCandidates('offered')}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs font-bold uppercase transition-colors cursor-pointer"
            >
              Make Offers ({selectedCandidateIds.length})
            </button>
            <button
              onClick={() => setSelectedCandidateIds([])}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white font-mono text-xs uppercase transition-colors cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Structured Interview Evaluation Scorecard Modal */}
      {assessmentReviewCandidate && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white max-w-xl w-full border border-slate-300 shadow-2xl text-slate-900">
            <div className="p-5 border-b border-slate-300 flex items-center justify-between">
              <div>
                <h3 className="font-black uppercase text-base">Human Assessment Review</h3>
                <p className="text-[10px] font-mono text-slate-500">{assessmentReviewCandidate.studentName} · {assessmentReviewCandidate.institutionName} · {assessmentReviewCandidate.role}</p>
              </div>
              <button type="button" onClick={() => setAssessmentReviewCandidate(null)} className="text-slate-500 hover:text-slate-900">✕</button>
            </div>
            <form onSubmit={handleSubmitAssessmentReview} className="p-5 space-y-4">
              <p className="text-xs text-slate-600">Review the candidate's submitted work against the campaign requirements. The score and decision below are entered by the employer reviewer; the platform does not infer a score from response length.</p>
              {assessmentSubmission?.rubricSnapshot?.criteria?.length ? (
                <div className="p-3 border border-slate-200 space-y-3">
                  <div className="text-[10px] font-mono font-bold uppercase text-slate-500 mb-2">Submission-bound rubric · v{assessmentSubmission.rubricSnapshot.version}</div>
                  {assessmentSubmission.rubricSnapshot.criteria.map((criterion) => (
                    <div key={criterion.id} className="border-t border-slate-200 pt-2">
                      <div className="text-xs font-bold text-slate-800">{criterion.label} · {criterion.weight}%</div>
                      <div className="mt-1 grid grid-cols-1 gap-1 text-[11px] text-slate-600">
                        <p><strong>1 — Insufficient:</strong> {criterion.anchors[1]}</p>
                        <p><strong>2 — Emerging:</strong> {criterion.anchors[2]}</p>
                        <p><strong>3 — Developing:</strong> {criterion.anchors[3]}</p>
                        <p><strong>4 — Proficient:</strong> {criterion.anchors[4]}</p>
                        <p><strong>5 — Strong:</strong> {criterion.anchors[5]}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
              {assessmentSubmissionLoading ? (
                <div className="p-3 border border-slate-200 text-xs font-mono text-slate-500">Loading consent-authorized assessment response…</div>
              ) : assessmentSubmission ? (
                <div className="p-3 border border-slate-300 bg-slate-50 space-y-2">
                  <div className="text-[10px] font-mono uppercase text-slate-500">Template: {assessmentSubmission.rubricSnapshot?.title || assessmentSubmission.templateId} · Rubric v{assessmentSubmission.rubricSnapshot?.version || "legacy"} · Submitted {new Date(assessmentSubmission.submittedAt).toLocaleString()}</div>
                  <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-xs font-sans text-slate-800">{assessmentSubmission.responseText}</pre>
                </div>
              ) : (
                <div className="p-3 border border-amber-300 bg-amber-50 text-amber-800 text-xs">Assessment response is not available for review yet.</div>
              )}
              {assessmentSubmission?.rubricSnapshot?.criteria?.map((criterion) => (
                <div key={criterion.id} className="border border-slate-200 p-3 space-y-2">
                  <div className="text-xs font-bold">{criterion.label} · {criterion.weight}%</div>
                  <label className="block text-xs font-mono font-bold">Criterion rating
                    <select value={assessmentCriterionScores[criterion.id]?.score || 0} onChange={(event) => setAssessmentCriterionScores((current) => ({ ...current, [criterion.id]: { ...(current[criterion.id] || { evidenceNotes: '' }), score: Number(event.target.value) } }))} className="w-full mt-1 p-2 border border-slate-300 bg-white">
                      <option value={0}>Select anchored rating</option>
                      <option value={1}>1 — Insufficient</option>
                      <option value={2}>2 — Emerging</option>
                      <option value={3}>3 — Developing</option>
                      <option value={4}>4 — Proficient</option>
                      <option value={5}>5 — Strong</option>
                    </select>
                  </label>
                  <label className="block text-xs font-mono font-bold">Evidence for this criterion
                    <textarea value={assessmentCriterionScores[criterion.id]?.evidenceNotes || ''} onChange={(event) => setAssessmentCriterionScores((current) => ({ ...current, [criterion.id]: { ...(current[criterion.id] || { score: 0 }), evidenceNotes: event.target.value } }))} minLength={10} maxLength={1000} rows={2} placeholder="Describe the specific response evidence supporting this rating..." className="w-full mt-1 p-2 border border-slate-300 bg-white text-xs" />
                  </label>
                </div>
              ))}
              <label className="block text-xs font-mono font-bold">Decision
                <select value={assessmentReviewDecision} onChange={(e) => setAssessmentReviewDecision(e.target.value as '' | 'pass' | 'fail')} className="w-full mt-1 p-2 border border-slate-300 bg-white">
                  <option value="">Select decision</option>
                  <option value="pass">Pass — eligible for shortlisting</option>
                  <option value="fail">Fail — do not shortlist</option>
                </select>
              </label>
              <label className="block text-xs font-mono font-bold">Conflict-of-interest declaration
                <select value={assessmentConflictDeclaration} onChange={(e) => setAssessmentConflictDeclaration(e.target.value as 'unanswered' | 'none' | 'conflict')} className="w-full mt-1 p-2 border border-slate-300 bg-white">
                  <option value="unanswered">Declare before reviewing</option>
                  <option value="none">No known conflict of interest</option>
                  <option value="conflict">I have a conflict — do not assign this review to me</option>
                </select>
              </label>
              <label className="flex items-start gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={assessmentCalibrationAcknowledged} onChange={(event) => setAssessmentCalibrationAcknowledged(event.target.checked)} className="mt-0.5" />
                <span>I acknowledge that I have completed reviewer calibration applicable to this rubric version. This is a reviewer attestation; evidence has not been independently verified by the platform.</span>
              </label>
              <label className="block text-xs font-mono font-bold">Calibration session reference
                <input value={assessmentCalibrationSessionId} onChange={(event) => setAssessmentCalibrationSessionId(event.target.value)} minLength={8} maxLength={128} required placeholder="Enter the published calibration session ID" className="w-full mt-1 p-2 border border-slate-300 bg-white text-xs" />
              </label>
              <button type="button" onClick={handleAttestCalibrationAttendance} disabled={assessmentCalibrationSessionId.trim().length < 8} className="px-3 py-2 border border-indigo-300 text-indigo-700 text-xs font-mono uppercase">Record my attendance attestation</button>
              <p className="text-[10px] text-slate-500">This records your own attestation against the published session. It does not independently verify physical or virtual attendance.</p>
              <label className="block text-xs font-mono font-bold">Review notes
                <textarea value={assessmentReviewNotes} onChange={(e) => setAssessmentReviewNotes(e.target.value)} minLength={10} maxLength={2000} rows={4} required placeholder="Record evidence-based observations against the assessment criteria..." className="w-full mt-1 p-2 border border-slate-300 bg-white text-xs" />
              </label>
              {assessmentReviewError && <div role="alert" className="p-2 border border-red-300 bg-red-50 text-red-700 text-xs">{assessmentReviewError}</div>}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button type="button" onClick={() => setAssessmentReviewCandidate(null)} className="px-3 py-2 border border-slate-300 text-xs font-mono uppercase">Cancel</button>
                <button type="submit" disabled={!assessmentSubmission?.rubricSnapshot || assessmentSubmissionLoading || !assessmentReviewDecision || assessmentReviewNotes.trim().length < 10 || assessmentConflictDeclaration !== 'none' || !assessmentCalibrationAcknowledged || assessmentCalibrationSessionId.trim().length < 8 || assessmentSubmission.rubricSnapshot.criteria.some((criterion) => (assessmentCriterionScores[criterion.id]?.score || 0) < 1 || (assessmentCriterionScores[criterion.id]?.evidenceNotes || '').trim().length < 10)} className="px-4 py-2 bg-indigo-600 text-white text-xs font-mono font-bold uppercase disabled:opacity-50 disabled:cursor-not-allowed">Save human review</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeScorecardCandidate && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white max-w-xl w-full border border-slate-300 shadow-2xl overflow-hidden text-slate-900 animate-fadeIn">
            {/* Header */}
            <div className="bg-slate-900 text-white p-5 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center space-x-2">
                <Star className="w-5 h-5 text-amber-400" />
                <div>
                  <h3 className="font-bold text-sm uppercase tracking-wide">
                    Interview Evaluation Rubric & Scorecard
                  </h3>
                  <p className="text-[10px] font-mono text-slate-400">
                    Candidate: <strong className="text-white">{activeScorecardCandidate.studentName}</strong> • {activeScorecardCandidate.institutionName}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setActiveScorecardCandidate(null)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Rubric Criteria Form */}
            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto font-mono text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200">
                <span className="text-[10px] text-slate-500 uppercase font-bold block mb-1">Evaluating For Role:</span>
                <span className="text-sm font-black text-indigo-600 uppercase">{activeScorecardCandidate.role}</span>
              </div>

              {/* Criterion 1: Technical Rigor */}
              <div className="space-y-1.5 p-3 border border-slate-200 bg-white">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-slate-900 uppercase">1. Technical Rigor & Domain Knowledge</span>
                  <span className="text-indigo-600 font-bold">{scorecardRatings.technicalRigor} / 5</span>
                </div>
                <p className="text-[10px] text-slate-500 font-sans">
                  Depth of core fundamentals, algorithm efficiency, architecture, and practical tooling.
                </p>
                <div className="flex gap-1 pt-1">
                  {[1, 2, 3, 4, 5].map((score) => (
                    <button
                      key={score}
                      type="button"
                      onClick={() => setScorecardRatings(prev => ({ ...prev, technicalRigor: score }))}
                      className={`flex-1 py-1 text-center font-bold border transition-colors cursor-pointer ${
                        scorecardRatings.technicalRigor === score
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {score}★
                    </button>
                  ))}
                </div>
              </div>

              {/* Criterion 2: Problem Solving */}
              <div className="space-y-1.5 p-3 border border-slate-200 bg-white">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-slate-900 uppercase">2. Problem Solving & Critical Thinking</span>
                  <span className="text-indigo-600 font-bold">{scorecardRatings.problemSolving} / 5</span>
                </div>
                <p className="text-[10px] text-slate-500 font-sans">
                  Ability to decompose ambiguous scenarios, reason through edge cases, and adapt to hints.
                </p>
                <div className="flex gap-1 pt-1">
                  {[1, 2, 3, 4, 5].map((score) => (
                    <button
                      key={score}
                      type="button"
                      onClick={() => setScorecardRatings(prev => ({ ...prev, problemSolving: score }))}
                      className={`flex-1 py-1 text-center font-bold border transition-colors cursor-pointer ${
                        scorecardRatings.problemSolving === score
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {score}★
                    </button>
                  ))}
                </div>
              </div>

              {/* Criterion 3: Communication */}
              <div className="space-y-1.5 p-3 border border-slate-200 bg-white">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-slate-900 uppercase">3. Communication & Thought Articulation</span>
                  <span className="text-indigo-600 font-bold">{scorecardRatings.communication} / 5</span>
                </div>
                <p className="text-[10px] text-slate-500 font-sans">
                  Clarity of thought, active listening, ability to explain complex trade-offs concisely.
                </p>
                <div className="flex gap-1 pt-1">
                  {[1, 2, 3, 4, 5].map((score) => (
                    <button
                      key={score}
                      type="button"
                      onClick={() => setScorecardRatings(prev => ({ ...prev, communication: score }))}
                      className={`flex-1 py-1 text-center font-bold border transition-colors cursor-pointer ${
                        scorecardRatings.communication === score
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {score}★
                    </button>
                  ))}
                </div>
              </div>

              {/* Criterion 4: Role-specific judgment & evidence use */}
              <div className="space-y-1.5 p-3 border border-slate-200 bg-white">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-slate-900 uppercase">4. Role-specific Judgment & Evidence Use</span>
                  <span className="text-indigo-600 font-bold">{scorecardRatings.roleSpecificJudgment} / 5</span>
                </div>
                <p className="text-[10px] text-slate-500 font-sans">
                  Uses role-relevant evidence, explains trade-offs, and applies job-specific standards consistently.
                </p>
                <div className="flex gap-1 pt-1">
                  {[1, 2, 3, 4, 5].map((score) => (
                    <button
                      key={score}
                      type="button"
                      onClick={() => setScorecardRatings(prev => ({ ...prev, roleSpecificJudgment: score }))}
                      className={`flex-1 py-1 text-center font-bold border transition-colors cursor-pointer ${
                        scorecardRatings.roleSpecificJudgment === score
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {score}★
                    </button>
                  ))}
                </div>
              </div>

              {/* Recommendation Selector */}
              <div className="space-y-1.5 p-3 border border-slate-200 bg-white">
                <span className="font-bold text-slate-900 uppercase block mb-1">Final Hiring Recommendation:</span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'strong_hire', label: 'Strong Hire', color: 'bg-emerald-600 text-white border-emerald-600' },
                    { id: 'hire', label: 'Hire', color: 'bg-indigo-600 text-white border-indigo-600' },
                    { id: 'no_hire', label: 'No Hire', color: 'bg-rose-600 text-white border-rose-600' },
                  ].map((rec) => (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => setScorecardRatings(prev => ({ ...prev, recommendation: rec.id as any }))}
                      className={`py-2 px-1 text-center font-black uppercase text-[10px] border transition-all cursor-pointer ${
                        scorecardRatings.recommendation === rec.id
                          ? rec.color
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {rec.label}
                    </button>
                  ))}
                </div>
              </div>

              {scorecardError && <div role="alert" className="p-2 border border-red-300 bg-red-50 text-red-700 text-xs">{scorecardError}</div>}
              {/* Interviewer Notes */}
              <div>
                <label className="font-bold text-slate-900 uppercase block mb-1">Qualitative Notes & Feedback:</label>
                <textarea
                  rows={3}
                  value={scorecardRatings.notes}
                  onChange={(e) => setScorecardRatings(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="Key technical strengths observed, areas for coaching, notable responses..."
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 text-slate-900 focus:outline-none focus:border-indigo-600 text-xs font-mono"
                />
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-300 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setActiveScorecardCandidate(null)}
                className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 font-mono font-bold uppercase text-xs border border-slate-300 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitScorecard}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-mono font-black uppercase text-xs transition-all shadow-md cursor-pointer flex items-center space-x-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Submit & Record Scorecard</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Demand Creator Modal */}
      <DemandCreatorModal
        isOpen={isDemandModalOpen}
        onClose={() => setIsDemandModalOpen(false)}
        onSuccess={(newReq) => {
          setSelectedReqId(newReq.id);
          setActiveTab('level1_institutions');
        }}
      />
    </div>
  );
};
