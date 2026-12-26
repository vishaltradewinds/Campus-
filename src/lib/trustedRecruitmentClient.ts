import { auth } from './firebase';

export type RecruitmentTransitionAction =
  | 'CREATE_REQUIREMENT_CAMPAIGN'
  | 'SEND_CALLS'
  | 'RESPOND_CALL'
  | 'RESOLVE_CALL_COUNTER'
  | 'PUBLISH_ASSESSMENT_CALIBRATION_SESSION'
  | 'RECORD_CALIBRATION_ATTENDANCE'
  | 'REVIEW_CALIBRATION_EXAMPLES'
  | 'REVIEW_ASSESSMENT'
  | 'SUBMIT_ASSESSMENT_SAFEGUARD_REQUEST'
  | 'RESOLVE_ASSESSMENT_APPEAL'
  | 'RESOLVE_ASSESSMENT_ACCOMMODATION'
  | 'RECORD_ASSESSMENT_ACCOMMODATION_FULFILMENT'
  | 'CONFIRM_ASSESSMENT_ACCOMMODATION_FULFILMENT'
  | 'RESOLVE_ASSESSMENT_ACCOMMODATION_DISPUTE'
  | 'ACTIVATE_STUDENTS'
  | 'SUBMIT_CONSENT'
  | 'UPDATE_CONSENT_SCOPE'
  | 'GLOBAL_CONSENT'
  | 'ADVANCE_CANDIDATE_STAGE';

export async function executeTrustedRecruitmentTransition(action: RecruitmentTransitionAction, payload: Record<string, any>, requestId: string = crypto.randomUUID()) {
  if (!auth.currentUser) throw new Error('Authentication is required.');
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(requestId)) throw new Error('Invalid requestId.');
  const token = await auth.currentUser.getIdToken();
  const response = await fetch('/api/recruitment/transitions', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action, requestId, payload }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Recruitment transition failed (${response.status})`);
  return data;
}


export type TrustedProfileMutationAction =
  | 'UPDATE_GLOBAL_PRIVACY'
  | 'PUBLISH_INSTITUTION_AVAILABILITY'
  | 'UPDATE_STUDENT_AVAILABILITY'
  | 'ADD_VERIFIED_SKILL'
  | 'UPDATE_EMPLOYER_VERIFICATION'
  | 'UPDATE_INSTITUTION_EMPANELMENT'
  | 'UPDATE_STUDENT_INSTITUTION_VERIFICATION'
  | 'UPDATE_STUDENT_PLATFORM_VERIFICATION'
  | 'REGISTER_INDEPENDENT_CANDIDATE'
  | 'REVIEW_CAREER_EVIDENCE'
  | 'DISPUTE_CAREER_EVIDENCE'
  | 'RESOLVE_CAREER_EVIDENCE_DISPUTE';

export async function executeTrustedProfileMutation(action: TrustedProfileMutationAction, payload: Record<string, any>, requestId: string = crypto.randomUUID()) {
  if (!auth.currentUser) throw new Error('Authentication is required.');
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(requestId)) throw new Error('Invalid requestId.');
  const token = await auth.currentUser.getIdToken();
  const response = await fetch('/api/profile/mutations', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action, requestId, payload }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Profile mutation failed (${response.status})`);
  return data;
}

export type AdminRole = 'student' | 'institution' | 'employer';

async function postAdminIdentityAction(path: string, body: Record<string, string>) {
  if (!auth.currentUser) throw new Error('Authentication is required.');
  const token = await auth.currentUser.getIdToken();
  const response = await fetch(path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Identity lifecycle request failed (${response.status})`);
  return data as { success: true; lifecycleRequestId: string; status: 'pending_approval' | 'claims_pending' | 'completed' | 'cancelled' | 'expired'; expiresAt?: string | null; replayed: boolean };
}

export function proposeAdminRoleChange(targetUid: string, targetRole: AdminRole, requestId: string = crypto.randomUUID()) {
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(requestId)) throw new Error('Invalid requestId.');
  return postAdminIdentityAction('/api/admin/identity/role-change/propose', { requestId, targetUid, targetRole });
}

export function approveAdminRoleChange(lifecycleRequestId: string) {
  if (!/^[a-f0-9]{64}$/.test(lifecycleRequestId)) throw new Error('Enter a valid 64-character lifecycle request ID.');
  return postAdminIdentityAction('/api/admin/identity/role-change/approve', { lifecycleRequestId });
}

export function cancelAdminRoleChange(lifecycleRequestId: string) {
  if (!/^[a-f0-9]{64}$/.test(lifecycleRequestId)) throw new Error('Enter a valid 64-character lifecycle request ID.');
  return postAdminIdentityAction('/api/admin/identity/role-change/cancel', { lifecycleRequestId });
}
