/**
 * Immutable, server-authoritative assessment rubric catalog.
 * Increment the version when criteria, weights, or scoring anchors change.
 */
export const ASSESSMENT_RUBRICS: Record<string, {
  templateId: string;
  version: string;
  title: string;
  criteria: Array<{ id: string; label: string; weight: number; anchors: { 1: string; 2: string; 3: string; 4: string; 5: string } }>;
}> = {
  'eng-mech': {
    templateId: 'eng-mech', version: '1.1.0', title: 'Mechanical Systems CAD & Thermal Heat Exchanger Evaluation',
    criteria: [
      { id: 'thermodynamics', label: 'Thermodynamic LMTD & Area Precision', weight: 35, anchors: { 1: 'Does not identify the relevant thermal variables or provide a defensible method.', 2: 'Identifies some thermal inputs but cannot reliably connect temperature, flow or LMTD to a defensible calculation.', 3: 'Identifies the principal variables and gives a mostly coherent method, with material gaps or errors.', 4: 'Calculates the principal thermal quantities and area with mostly sound reasoning; one limited assumption, unit or plausibility check remains.', 5: 'Uses a technically defensible method, shows assumptions and calculations, and checks units and plausibility.' } },
      { id: 'materials', label: 'Metallurgical Material Selection & Standards', weight: 35, anchors: { 1: 'Provides no relevant material rationale or ignores operating conditions.', 2: 'Names a potentially relevant material but gives little connection to temperature, corrosion, fabrication or standards.', 3: 'Names plausible materials and some operating constraints but leaves important trade-offs unexplained.', 4: 'Justifies material choice against most operating and standards constraints; one trade-off or evidence link needs refinement.', 5: 'Connects material choice to temperature, corrosion, manufacturability, applicable standards and evidence.' } },
      { id: 'fatigue-safety', label: 'Fatigue Margin & FEA Safety Compliance', weight: 30, anchors: { 1: 'Does not identify relevant loads, failure modes or safety considerations.', 2: 'Recognizes a load or failure concern but omits a meaningful fatigue margin, FEA check or safety implication.', 3: 'Identifies major loads and failure modes but gives limited validation or safety rationale.', 4: 'Covers the main load cases, fatigue margin and safety checks with minor gaps in validation or limitations.', 5: 'Explains load cases, fatigue risks, safety margins, validation approach and limitations.' } }
    ]
  },
  'comm-fin': {
    templateId: 'comm-fin', version: '1.1.0', title: 'Corporate Valuation (DCF Model) & GST Reconciliation Diagnostic',
    criteria: [
      { id: 'valuation', label: 'DCF & Terminal Valuation Accuracy', weight: 40, anchors: { 1: 'Does not construct a coherent valuation approach or identify core assumptions.', 2: 'Identifies some cash-flow inputs but the DCF, terminal value or assumptions are materially incomplete.', 3: 'Uses a recognizable DCF structure but has material assumption, calculation or sensitivity gaps.', 4: 'Builds a consistent DCF and terminal value with mostly supported assumptions; sensitivity or cross-check coverage is slightly incomplete.', 5: 'Builds a coherent DCF, explains assumptions, checks cash flows and terminal value, and tests sensitivities.' } },
      { id: 'gst-compliance', label: 'Statutory GST & GSTR-2B Compliance', weight: 30, anchors: { 1: 'Misstates the reconciliation purpose or omits key compliance checks.', 2: 'Identifies a GST or GSTR-2B mismatch but does not reliably trace source documents or compliance treatment.', 3: 'Identifies common reconciliation checks but misses some exceptions or evidence requirements.', 4: 'Reconciles principal GST records and exceptions with traceable evidence; a limited edge case or treatment needs clarification.', 5: 'Explains a traceable reconciliation, exception handling, source evidence and compliance implications.' } },
      { id: 'working-capital', label: 'Working Capital & Liquidity Analysis', weight: 30, anchors: { 1: 'Does not connect working capital measures to liquidity.', 2: 'Lists liquidity measures but does not connect them to cash conversion or operating drivers.', 3: 'Uses relevant measures but provides limited interpretation or operational context.', 4: 'Interprets the main liquidity and cash-conversion drivers with practical actions; one risk or calculation needs refinement.', 5: 'Interprets liquidity drivers, cash-conversion effects, risks and practical actions with supporting calculations.' } }
    ]
  },
  'sci-bio': {
    templateId: 'sci-bio', version: '1.1.0', title: 'Molecular Biology Lab Protocols & HPLC Chromatography Validation',
    criteria: [
      { id: 'chromatography', label: 'Downstream Chromatography Protocol', weight: 40, anchors: { 1: 'Protocol is incomplete or omits essential process controls.', 2: 'Lists process steps but omits important parameters, controls or acceptance criteria.', 3: 'Describes a plausible workflow but leaves material parameters or controls unspecified.', 4: 'Describes a reproducible chromatography workflow with justified parameters; one control or limitation needs refinement.', 5: 'Presents a reproducible workflow with justified parameters, controls, acceptance criteria and limitations.' } },
      { id: 'hplc', label: 'SEC-HPLC Analytical Rigor', weight: 35, anchors: { 1: 'Does not explain the analytical method or interpretation.', 2: 'Identifies HPLC components but gives incomplete method suitability, system checks or interpretation.', 3: 'Identifies method components but provides limited validation or interpretation.', 4: 'Explains method suitability and principal system controls with sound interpretation; one validation or uncertainty element is incomplete.', 5: 'Explains method suitability, system controls, data interpretation, validation and uncertainty.' } },
      { id: 'gmp-glp', label: 'GMP/GLP Regulatory Documentation', weight: 25, anchors: { 1: 'Omits traceability, records or quality controls.', 2: 'Mentions records or quality requirements but omits traceability, deviations or review responsibilities.', 3: 'Identifies basic documentation needs but misses some traceability or deviation controls.', 4: 'Connects records, traceability and quality review to the workflow; one deviation or audit-trail control needs refinement.', 5: 'Connects records, traceability, deviations, review and quality-system requirements to the workflow.' } }
    ]
  },
  'comm-media': {
    templateId: 'comm-media', version: '1.1.0', title: 'Corporate Crisis Communication & ESG Strategy Brief',
    criteria: [
      { id: 'clarity-ethics', label: 'Clarity, Empathy & Ethical Posture', weight: 40, anchors: { 1: 'Communication is unclear or omits affected stakeholders and factual limits.', 2: 'Communicates the issue but leaves key stakeholder impact, empathy or factual limits unclear.', 3: 'Communicates the issue but has gaps in empathy, clarity or ethical safeguards.', 4: 'Communicates clearly and ethically with stakeholder awareness; a limited empathy, escalation or uncertainty detail needs refinement.', 5: 'Communicates clearly, acknowledges impact, separates known facts from unknowns and avoids unsupported claims.' } },
      { id: 'spokesperson', label: 'Spokesperson Strategy & Q&A Resilience', weight: 35, anchors: { 1: 'Provides no credible spokesperson or response approach.', 2: 'Names a spokesperson or response but gives little preparation for challenging questions or escalation.', 3: 'Provides a basic response approach but limited preparation for difficult questions.', 4: 'Defines credible spokespeople and prepares evidence-based answers; one escalation or difficult-question scenario needs refinement.', 5: 'Defines accountable spokespeople, evidence-based messages, escalation and difficult-question handling.' } },
      { id: 'alignment', label: 'Multi-Stakeholder Internal Alignment', weight: 25, anchors: { 1: 'Does not identify internal owners or stakeholder dependencies.', 2: 'Lists stakeholders but leaves ownership or coordination unclear.', 3: 'Identifies some stakeholders but lacks clear ownership or coordination.', 4: 'Maps key stakeholders and accountable owners with workable coordination; one feedback or dependency path needs refinement.', 5: 'Maps stakeholder needs, accountable owners, coordination and feedback loops.' } }
    ]
  },
  'des-prod': {
    templateId: 'des-prod', version: '1.1.0', title: 'Product Ergonomics & Usability Heuristics Evaluation',
    criteria: [
      { id: 'ergonomics', label: 'Anthropometric Ergonomic Standards', weight: 40, anchors: { 1: 'Does not identify relevant users, tasks or ergonomic constraints.', 2: 'Identifies users or constraints but provides limited task-level or anthropometric reasoning.', 3: 'Identifies some ergonomic considerations but lacks evidence or trade-off analysis.', 4: 'Applies relevant user/task and anthropometric evidence with sound trade-offs; one safety or fit validation needs refinement.', 5: 'Connects user/task evidence, anthropometric constraints, safety and design trade-offs.' } },
      { id: 'accessibility', label: 'Intuitive Controls & Accessibility', weight: 35, anchors: { 1: 'Omits basic usability or accessibility barriers.', 2: 'Identifies an accessibility barrier but gives limited inclusive remediation or validation.', 3: 'Identifies common barriers but provides incomplete remediation or validation.', 4: 'Addresses common accessibility barriers with testable alternatives; one assistive-technology or validation detail needs refinement.', 5: 'Applies accessibility and usability principles with testable criteria and inclusive alternatives.' } },
      { id: 'user-testing', label: 'Empirical User Testing Protocol', weight: 25, anchors: { 1: 'Provides no testable evaluation method.', 2: 'Proposes a basic test but leaves participants, measures or analysis underspecified.', 3: 'Provides a basic test plan but limited sampling, measures or analysis.', 4: 'Defines representative tasks and measures with a credible analysis plan; one sampling or iteration detail needs refinement.', 5: 'Defines representative tasks, participants, measures, analysis and iteration criteria.' } }
    ]
  }
};

export function getAssessmentRubric(templateId: string) {
  const rubric = ASSESSMENT_RUBRICS[templateId];
  if (!rubric) throw new Error('Unsupported assessment template; use an approved published rubric');
  const totalWeight = rubric.criteria.reduce((sum, criterion) => sum + criterion.weight, 0);
  if (totalWeight !== 100 || rubric.criteria.some(c => !Number.isInteger(c.weight) || c.weight <= 0)) {
    throw new Error('Published assessment rubric is invalid');
  }
  return JSON.parse(JSON.stringify(rubric)) as typeof rubric;
}
