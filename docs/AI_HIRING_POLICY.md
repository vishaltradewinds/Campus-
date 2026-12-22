# AI Hiring Decision-Support Policy

NexusTalent AI features are decision-support tools only.

1. AI scores and recommendations are advisory and cannot be the sole basis for hiring, rejection, compensation, or other employment decisions.
2. Inputs must be limited to job-relevant information that the candidate has authorized for the relevant recruitment campaign.
3. Do not infer or use protected or sensitive personal characteristics.
4. Human reviewers remain accountable for recruitment decisions and must be able to inspect the underlying evidence.
5. AI failures, unavailable models, malformed responses, and fallback states must never be represented as positive candidate evidence.
6. Production deployments should retain sufficient audit information to reconstruct how AI-assisted recommendations were generated, subject to applicable privacy and retention requirements.

## Assessment design and review controls

- Each assessment template must identify its intended role/domain, learning or job outcomes, prerequisites, candidate instructions, permitted resources, accessibility accommodations, time expectations, and version.
- Domain-specific criteria and weights must be published to the candidate before submission. Weights must total 100%; criteria must be observable and relevant to the advertised role. A generic score must not be substituted for a domain rubric.
- Rubric anchors must describe observable evidence at each score level. Reviewers must distinguish missing evidence from poor performance and must not infer competence from institution prestige, demographic proxies, writing style unrelated to the role, or AI-generated similarity scores.
- A human reviewer must inspect the candidate's submitted response and the applicable rubric. A pass/fail or hiring recommendation requires recorded criterion-level rationale and reviewer identity; automated scoring cannot decide the outcome.
- Where multiple reviewers are used, calibration examples, disagreement handling, conflict-of-interest controls, and an auditable adjudication path must be documented before operational use.
- Candidates must be told whether an assessment is used for screening, who can access the response, the expected review process, and how to request accommodation, correction, or reconsideration.
- A candidate may challenge a procedural error, inaccessible assessment, misattributed response, or rubric-application error. The appeal must be reviewed by a person other than the original decision-maker where practicable. The original record and the appeal outcome must remain linked; an appeal must not silently overwrite the original review.
- Assessment templates and rubric changes must be versioned. A submitted response remains associated with the exact template/rubric version shown at submission.

## Current implementation boundary

The employer UI currently captures a numeric assessment score, a pass/fail decision, and free-text review notes. The interview scorecard captures four 1–5 dimensions, a recommendation, and notes. These controls are not yet a complete versioned, criterion-anchored rubric workflow with independent calibration and appeal handling. Treat this policy as the target control baseline, not evidence that those capabilities are implemented.

Before pilot use of assessments as a hiring gate, product and operations owners must approve each rubric, confirm accessibility and accommodation procedures, establish reviewer training/calibration, define appeals ownership, and verify that the exact rubric version is retained with the submission and review. Until then, assessment outcomes remain human decision-support records and must not be marketed as standardized or independently validated measures.

The interview scorecard's fourth dimension is role-specific judgment and evidence use. It replaces the prior culture-alignment/work-ethic proxy with an observable, role-related criterion. The recommendation options are limited to strong hire, hire, and no hire; borderline is not allowed to trigger an automatic offer transition. The scorecard remains a human-entered decision-support record, not a validated psychometric instrument.
