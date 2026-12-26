import React, { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, ShieldCheck } from "lucide-react";
import { useTalentNetwork } from "../../context/TalentNetworkContext";

export const AssessmentSafeguardCasePanel: React.FC = () => {
  const { assessmentSafeguardCases, resolveAssessmentAppeal, resolveAssessmentAccommodation, resolveAssessmentAccommodationDispute, reviewCalibrationExamples } = useTalentNetwork();
  const [selectedId, setSelectedId] = useState("");
  const [outcome, setOutcome] = useState("");
  const [rationale, setRationale] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [calibrationSessionId, setCalibrationSessionId] = useState("");
  const [exampleReviewLines, setExampleReviewLines] = useState("");
  const [calibrationBusy, setCalibrationBusy] = useState(false);
  const [disputeOutcome, setDisputeOutcome] = useState<'delivery_confirmed' | 'remediation_required' | ''>('');
  const [disputeRationale, setDisputeRationale] = useState('');
  const [disputeBusy, setDisputeBusy] = useState(false);
  const cases = useMemo(() => [...assessmentSafeguardCases].sort((a, b) => String(b.submittedAt || "").localeCompare(String(a.submittedAt || ""))), [assessmentSafeguardCases]);
  const selected = cases.find(item => item.id === selectedId) || null;
  const pending = cases.filter(item => item.status === "submitted" || (item.requestType === "accommodation" && item.fulfilment?.status === "candidate_disputed" && !item.fulfilment.disputeResolution));

  const submitResolution = async () => {
    if (!selected || selected.status !== "submitted") return;
    setBusy(true); setFeedback("");
    try {
      if (selected.requestType === "appeal") {
        if (!["upheld", "process_remediation_required", "reassessment_offered"].includes(outcome)) throw new Error("Select a valid appeal outcome.");
        if (!selected.originalReviewerUid) throw new Error("Original reviewer identity is missing; escalate this case.");
        await resolveAssessmentAppeal(selected.id, outcome as "upheld" | "process_remediation_required" | "reassessment_offered", rationale.trim());
      } else {
        if (!["approved", "alternative_offered", "not_supported"].includes(outcome)) throw new Error("Select a valid accommodation outcome.");
        await resolveAssessmentAccommodation(selected.id, outcome as "approved" | "alternative_offered" | "not_supported", rationale.trim());
      }
      setFeedback("Resolution submitted. The case list will refresh from the authoritative record.");
      setSelectedId(""); setOutcome(""); setRationale("");
    } catch (error: any) { setFeedback(error?.message || "The resolution could not be submitted."); }
    finally { setBusy(false); }
  };

  const submitDisputeResolution = async () => {
    if (!selected || selected.requestType !== 'accommodation' || selected.fulfilment?.status !== 'candidate_disputed' || selected.fulfilment.disputeResolution) return;
    if (!disputeOutcome || disputeRationale.trim().length < 30 || disputeRationale.trim().length > 2000) {
      setFeedback("Select an outcome and provide 30–2,000 characters of reasoned adjudication.");
      return;
    }
    setDisputeBusy(true); setFeedback("");
    try {
      await resolveAssessmentAccommodationDispute(selected.id, disputeOutcome, disputeRationale.trim());
      setFeedback("Accommodation dispute adjudication recorded. Candidate receipt will refresh from the authoritative record.");
      setDisputeOutcome(""); setDisputeRationale("");
    } catch (error: any) { setFeedback(error?.message || "Dispute adjudication could not be recorded."); }
    finally { setDisputeBusy(false); }
  };

  const submitCalibrationReview = async () => {
    const lines = exampleReviewLines.split("\n").map(line => line.trim()).filter(Boolean);
    const exampleReviews = lines.map(line => {
      const [exampleRef, decision, ...noteParts] = line.split("|");
      return { exampleRef: exampleRef?.trim() || "", decision: decision?.trim() as "accepted" | "rework_required", notes: noteParts.join("|").trim() };
    });
    if (!calibrationSessionId.trim() || !exampleReviews.length || exampleReviews.some(item => !item.exampleRef || !["accepted", "rework_required"].includes(item.decision) || item.notes.length < 20)) {
      setFeedback("Enter the session ID and one line per published example: reference|accepted or rework_required|at least 20 characters of review notes.");
      return;
    }
    setCalibrationBusy(true); setFeedback("");
    try {
      await reviewCalibrationExamples(calibrationSessionId.trim(), exampleReviews);
      setFeedback("Shared-example quality review recorded. Candidate reviews remain blocked unless every example is accepted.");
      setCalibrationSessionId(""); setExampleReviewLines("");
    } catch (error: any) { setFeedback(error?.message || "Calibration example review could not be recorded."); }
    finally { setCalibrationBusy(false); }
  };

  return <section className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
      <div><h2 className="text-lg font-black uppercase text-slate-900">Assessment safeguards</h2><p className="text-xs text-slate-500">Restricted accommodation and appeal case handling · super-admin only</p></div>
      <div className="flex gap-3 text-xs font-mono"><span className="text-amber-700">{pending.length} pending</span><span className="text-slate-500">{cases.length} total</span></div>
    </div>
    <div className="border border-slate-200 bg-white p-5 space-y-3">
      <div className="text-xs font-bold uppercase text-slate-900">Calibration shared-example quality review</div>
      <p className="text-xs text-slate-600">A super administrator records a one-time review for every example reference attached to a published calibration session. References must exactly match the immutable published session.</p>
      <input value={calibrationSessionId} onChange={e => setCalibrationSessionId(e.target.value)} placeholder="Published calibration session ID" className="w-full border border-slate-300 p-2 text-sm" />
      <textarea value={exampleReviewLines} onChange={e => setExampleReviewLines(e.target.value)} rows={5} placeholder={"One example per line: example-reference|accepted|Reasoned quality review notes of at least 20 characters\nexample-reference-2|rework_required|Describe what needs correction and why"} className="w-full border border-slate-300 p-2 text-xs font-mono" />
      <p className="text-[10px] text-slate-500">The backend verifies the complete reference set against the published session and locks the quality-review record. A rework-required result blocks assessment reviews using this session. This workflow records administrator review; it does not independently prove example provenance or pedagogical validity.</p>
      <button type="button" disabled={calibrationBusy || !calibrationSessionId.trim() || !exampleReviewLines.trim()} onClick={submitCalibrationReview} className="px-4 py-2 bg-indigo-600 text-white text-xs font-bold uppercase disabled:opacity-40">{calibrationBusy ? "Submitting…" : "Record example quality review"}</button>
    </div>
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
      <div className="space-y-2">
        {cases.length === 0 && <div className="p-5 border border-dashed border-slate-300 text-sm text-slate-500">No assessment safeguard cases are currently visible.</div>}
        {cases.map(item => <button key={item.id} onClick={() => { setSelectedId(item.id); setOutcome(""); setRationale(""); setFeedback(""); }} className={"w-full text-left p-4 border " + (selectedId === item.id ? "border-indigo-500 bg-indigo-50" : "border-slate-200 bg-white hover:bg-slate-50")}>
          <div className="flex items-center justify-between gap-2"><span className="font-bold text-xs uppercase text-slate-900">{item.requestType} · {item.category.replace(/_/g, " ")}</span><span className={"text-[10px] uppercase font-mono " + (item.status === "submitted" || (item.fulfilment?.status === "candidate_disputed" && !item.fulfilment.disputeResolution) ? "text-amber-700" : "text-emerald-700")}>{item.fulfilment?.status === "candidate_disputed" && !item.fulfilment.disputeResolution ? "dispute follow-up" : item.status}</span></div>
          <div className="mt-2 text-xs text-slate-700">{item.details}</div>
          <div className="mt-2 text-[10px] font-mono text-slate-500">Candidate {item.studentId} · Opportunity {item.opportunityId} · {item.submittedAt}</div>
        </button>)}
      </div>
      <div className="border border-slate-200 bg-white p-5 space-y-4">
        {!selected ? <div className="text-sm text-slate-500">Select a case to review its request and record an outcome.</div> : <>
          <div className="flex items-center gap-2 text-xs font-bold uppercase text-slate-900"><ShieldCheck className="w-4 h-4 text-indigo-600" />Case review</div>
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono text-slate-600"><div>Case: {selected.id}</div><div>Type: {selected.requestType}</div><div>Candidate: {selected.studentId}</div><div>Employer: {selected.employerId}</div></div>
          <div className="p-3 bg-slate-50 border border-slate-200 text-sm text-slate-800">{selected.details}</div>
          {selected.fulfilment && <div className="p-3 border border-indigo-200 bg-indigo-50 space-y-1">
            <div className="text-xs font-bold uppercase text-indigo-800">Accommodation fulfilment · {selected.fulfilment.status.replace(/_/g, " ")}</div>
            <p className="text-xs text-slate-800 whitespace-pre-wrap">{selected.fulfilment.details}</p>
            <p className="text-[10px] text-slate-600">Employer attestation: {selected.fulfilment.employerUid} · {selected.fulfilment.reportedAt}</p>
            {selected.fulfilment.candidateResponse && <p className="text-xs text-slate-700">Candidate response: {selected.fulfilment.candidateResponse} · {selected.fulfilment.candidateNotes || "No additional note"}</p>}
            {selected.fulfilment.disputeResolution && <div className="mt-2 border-t border-indigo-200 pt-2 space-y-1"><p className="text-xs font-bold text-indigo-900">Independent dispute outcome: {selected.fulfilment.disputeResolution.outcome.replace(/_/g, " ")}</p><p className="text-xs text-slate-800 whitespace-pre-wrap">{selected.fulfilment.disputeResolution.rationale}</p><p className="text-[10px] text-slate-600">Adjudicated by {selected.fulfilment.disputeResolution.adjudicatorUid} · {selected.fulfilment.disputeResolution.adjudicatedAt}</p></div>}
          </div>}
          {selected.fulfilment?.status === "candidate_disputed" && !selected.fulfilment.disputeResolution && <div className="border border-amber-300 bg-amber-50 p-3 space-y-2"><div className="text-xs font-bold uppercase text-amber-900">Candidate dispute requires independent follow-up</div><label className="block text-xs font-bold text-slate-700">Adjudication outcome<select value={disputeOutcome} onChange={e => setDisputeOutcome(e.target.value as 'delivery_confirmed' | 'remediation_required' | '')} className="mt-1 w-full border border-slate-300 bg-white p-2 text-sm"><option value="">Select outcome</option><option value="delivery_confirmed">Delivery confirmed after review</option><option value="remediation_required">Remediation required</option></select></label><label className="block text-xs font-bold text-slate-700">Reasoned adjudication<textarea value={disputeRationale} onChange={e => setDisputeRationale(e.target.value)} rows={4} maxLength={2000} placeholder="Record the evidence considered, finding, and next steps." className="mt-1 w-full border border-slate-300 p-2 text-sm" /></label><p className="text-[10px] text-slate-600">30–2,000 characters. The original employer attestation and candidate dispute remain preserved.</p><button type="button" disabled={disputeBusy || !disputeOutcome || disputeRationale.trim().length < 30} onClick={submitDisputeResolution} className="px-3 py-2 bg-amber-700 text-white text-xs font-bold uppercase disabled:opacity-40">{disputeBusy ? "Submitting…" : "Record dispute adjudication"}</button></div>}
          {selected.status === "resolved" ? <div className="space-y-2"><div className="text-xs font-bold uppercase text-emerald-700 flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{selected.outcome?.replace(/_/g, " ")}</div><p className="text-sm text-slate-700 whitespace-pre-wrap">{selected.rationale}</p><p className="text-[10px] text-slate-500">Resolved {selected.resolvedAt || "—"} · {selected.resolvedBy || selected.adjudicatorUid || "administrator"}</p></div> : <>
            {selected.requestType === "appeal" && <div className="p-3 border border-amber-200 bg-amber-50 text-xs text-amber-900"><AlertTriangle className="inline w-4 h-4 mr-1" />Original reviewer: {selected.originalReviewerUid || "missing"}. Trusted backend rejects self-adjudication and missing reviewer identity.</div>}
            <label className="block text-xs font-bold uppercase text-slate-700">Outcome<select value={outcome} onChange={e => setOutcome(e.target.value)} className="mt-1 w-full border border-slate-300 p-2 bg-white text-sm"><option value="">Select outcome</option>{selected.requestType === "appeal" ? <><option value="upheld">Uphold original decision</option><option value="process_remediation_required">Process remediation required</option><option value="reassessment_offered">Reassessment offered</option></> : <><option value="approved">Approved</option><option value="alternative_offered">Alternative offered</option><option value="not_supported">Not supported</option></>}</select></label>
            <label className="block text-xs font-bold uppercase text-slate-700">Reasoned response<textarea value={rationale} onChange={e => setRationale(e.target.value)} rows={5} maxLength={selected.requestType === "appeal" ? 2000 : 1500} placeholder="Record a clear, candidate-appropriate explanation and next steps." className="mt-1 w-full border border-slate-300 p-2 text-sm" /></label>
            <div className="text-[10px] text-slate-500">{rationale.trim().length} characters · minimum {selected.requestType === "appeal" ? 30 : 20}. Accommodation outcomes record the administrative response; they do not attest that an adjustment has been fulfilled.</div>
            <button disabled={busy || !outcome || rationale.trim().length < (selected.requestType === "appeal" ? 30 : 20) || (selected.requestType === "appeal" && !selected.originalReviewerUid)} onClick={submitResolution} className="px-4 py-2 bg-indigo-600 text-white text-xs font-bold uppercase disabled:opacity-40">{busy ? "Submitting…" : "Record resolution"}</button>
          </>}
        </>}
        {feedback && <p className="text-xs text-indigo-700" role="status">{feedback}</p>}
      </div>
    </div>
    <p className="text-[10px] text-slate-500 flex items-center gap-1"><Clock className="w-3 h-3" />Case content is restricted. Do not copy diagnoses or unnecessary sensitive health details into case notes.</p>
  </section>;
};
