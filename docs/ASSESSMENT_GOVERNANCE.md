# Assessment governance and reviewer operating standard

**Status:** proposed control baseline; owner approval and implementation evidence pending  
**Applies to:** candidate assessments, employer assessment reviews, interview scorecards, and assessment-related appeals.

## 1. Governance ownership

The product owner approves assessment purpose and candidate-facing disclosures. The hiring/employer owner approves role relevance and rubric content. The assessment operations owner maintains template versions, reviewer training, calibration, accommodations, and appeals. Security/privacy owners approve access, retention, deletion, and audit controls. No single technical administrator may silently change a rubric and retroactively apply it to an existing submission.

## 2. Template and rubric requirements

Every template must have a stable ID and version, owner, role/domain, intended competency, candidate instructions, expected effort, allowed resources, accessibility/accommodation route, publication date, and effective date. Rubrics must define observable criteria and weights totalling 100%. Each criterion must have anchored score descriptions; vague labels such as “culture fit” are not acceptable as standalone criteria. Replace culture-alignment scoring with job-related behaviours and evidence.

The rubric shown at submission time is immutable for that submission. A later rubric revision applies only to new submissions unless the candidate is explicitly offered a fair re-assessment under the new version.

## 3. Human review

A reviewer must inspect the submitted response and applicable rubric before recording a result. The record should include reviewer identity, rubric/template version, criterion-level scores, evidence-linked notes, decision, and timestamp. A pass/fail decision must not be inferred from an aggregate score alone. AI-generated suggestions, if introduced, remain advisory and must disclose their limitations; they cannot create evidence, score candidates automatically, or make the final hiring decision.

Reviewers must declare conflicts of interest. The trusted review path rejects a declared conflict. Calibration sessions are published by a super administrator against an exact rubric version, require verified employer participants and shared-example references, and are immutable. A reviewer must belong to a published session for the submission's exact rubric version and acknowledge it before review. The platform records the session reference and reviewer attestation. Each listed employer reviewer can now submit an immutable attendance self-attestation; this is not independent proof of attendance. A super administrator must record a one-time quality review for every exact shared-example reference; assessment reviews are blocked unless all examples are accepted for the exact rubric version. A `rework_required` decision blocks assessment reviews for that session; no replacement workflow edits the immutable session, so corrected examples require a newly published calibration session. The workflow records administrative judgment and does not independently prove example provenance or pedagogical validity. Material disagreements and unresolved calibration disputes still require operational adjudication.

## 4. Candidate safeguards

Before submission, candidates must receive the assessment purpose, evaluation criteria, time expectations, permitted resources, access/retention information, and a route to request reasonable accommodation. The candidate UI and trusted backend now capture pre-submission accommodation requests using bounded process categories and a restricted case record. The form explicitly warns candidates not to submit diagnoses or unnecessary sensitive health information. Request capture and trusted response recording are implemented. The employer can submit a bounded delivery attestation for approved/alternative accommodations, and the candidate can confirm or dispute delivery; the case and candidate-only receipt are updated atomically. The employer report is an attestation, not independent proof of delivery, and disputed cases require human follow-up. No service-level target or operational owner is invented by the code. Candidates can also report technical failure, misattribution, inaccessible content, or process irregularity without being penalized automatically.

Candidates can submit an appeal identifying the process category and grounds after a human review. The trusted backend preserves the original decision and creates a restricted case. A super administrator can resolve it only if they are not the original reviewer; the outcome and rationale are linked to the original opportunity and case. Candidate-facing submission and independent adjudication are implemented in source. A restricted super-admin case-management console now lists accommodation/appeal requests, captures outcomes and reasoned responses, and relies on the trusted backend for authorization and independent-review enforcement. Resolved outcomes and rationale are written atomically to a separate candidate receipt collection; Firestore Rules restrict reads to the subject candidate and deny all client writes. Candidate access to the full resolution rationale is now implemented through a separate receipt collection readable only by the subject candidate; the rationale is deliberately not copied to employer-readable opportunity documents. The console records the administrative accommodation response and independent adjudication of candidate-disputed fulfilment; it does not independently verify the employer's original delivery attestation or execute remediation. The process does not promise a particular hiring outcome.

## 5. Privacy, retention, and deletion

Raw responses and reviewer notes are restricted personal data. Access must be limited to the candidate and currently authorized reviewers for the relevant opportunity and current consent, plus narrowly authorized administrators for documented operational purposes. Candidate response bodies must remain server-side and must not be copied into campaign-wide or broadly readable documents.

The operator must approve purpose-specific retention periods before collecting live assessment responses. This repository does not prescribe an arbitrary number of days. Retention must account for recruitment purpose, legal obligations, appeals, disputes, backups, logs, and processor copies. At expiry or a valid deletion request, personal content is deleted or irreversibly anonymized as legally required; only minimum lawful audit evidence may remain. Deletion actions must be auditable without preserving the deleted response content in the audit log.

## 6. Current implementation gaps

The current UI captures per-criterion 1–5 ratings with criterion-specific evidence notes, a server-computed weighted aggregate, and an explicit human pass/fail decision, alongside an interview scorecard with four 1–5 dimensions. The five published assessment templates have server-enforced immutable rubric versions and candidate-visible 1/3/5 scoring anchors. The following additional controls remain open:

- Versioned, candidate-visible rubric snapshots attached to each submission: **implemented in source** for the five published domain templates. The server validates the template ID and stores the exact versioned criteria, weights and 1/3/5 scoring anchors with the immutable submission; candidate and employer views render the published rubric.
- Criterion-level anchored scoring in the assessment review record: **implemented in source**. Reviewers must submit a 1–5 rating and criterion-specific evidence note for every criterion in the immutable snapshot. The trusted backend rejects missing/invalid entries and computes the weighted 0–100 aggregate; the human reviewer still makes the explicit pass/fail decision.
- Calibration participant attendance self-attestation and super-admin quality review of every published shared-example reference are implemented. Review is blocked unless both controls pass for the exact rubric version. Attendance is not independently verified; example provenance/pedagogical validity and calibration disagreements still require operational review.
- Accommodation request capture, trusted response recording, verified-employer delivery attestation, candidate confirmation/dispute, restricted super-admin case management, and candidate-only resolution receipts are implemented. Employer delivery remains an attestation rather than independent proof. Candidate-disputed delivery has a restricted super-admin adjudication workflow with a reasoned candidate-only receipt; real-world remediation execution remains an operational dependency.
- Candidate appeal submission, independent backend adjudication, restricted super-admin case management, and candidate-facing resolution rationale are implemented in source.
- Approved retention schedule and automated deletion/anonymization lifecycle.

These are explicit implementation and operational acceptance gaps. Do not claim standardized assessment validity, proctoring, automated verification, or psychometric validation.

## 7. Release evidence required

Before assessment outcomes are used as a formal hiring gate, retain approved rubric/template versions, candidate disclosure evidence, accessibility review, reviewer training/calibration evidence, conflict handling, appeal procedure, access-control qualification, retention/deletion schedule, and end-to-end tests proving consent revocation blocks subsequent response retrieval.


## 7. Retention and deletion control — approval required

No assessment-response, rubric snapshot, safeguard-case, appeal-rationale, calibration-attendance, or accommodation-fulfilment retention duration is configured by this change. The platform must not invent a statutory or business retention period. Before automated deletion or anonymisation is enabled, the product owner, privacy/legal owner, and security owner must approve a versioned schedule that identifies each record class, purpose, lawful basis, start event, duration, legal-hold exception, deletion/anonymisation method, backup expiry, audit evidence, and candidate access/notice. Until that approval is recorded and implemented, automated destructive deletion remains disabled; access controls and data minimisation remain in force. This is an explicit release-blocking governance dependency, not evidence of completed retention compliance.

## 8. Operational evidence limitations

- Calibration attendance is a participant self-attestation, not verified physical or virtual attendance.
- Shared-example review is a super-admin decision recorded against the complete immutable reference set; provenance and pedagogical validity still require independent operational review.
- Accommodation delivery is employer-attested and candidate-confirmed or disputed. A candidate dispute can be adjudicated by a super administrator who is not the candidate, employer attestor, or original assessment reviewer; the reasoned outcome is preserved in a candidate-only receipt. A `remediation_required` outcome records the finding but does not prove that remediation was executed. No service-level deadline or operational owner is assumed.
- The system does not store diagnoses or require sensitive medical documentation in accommodation requests or fulfilment notes.
