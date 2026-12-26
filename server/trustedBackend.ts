import { createHash } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { quoteHiringCampaign } from '../src/lib/commercial';
import { getAssessmentRubric } from '../src/lib/assessmentRubrics';

const FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT;
const DATABASE = process.env.FIREBASE_DATABASE_ID || '(default)';
const EMULATOR_BASE = (() => {
 if (!FIRESTORE_EMULATOR_HOST) return '';
 if (!PROJECT_ID || !PROJECT_ID.startsWith('demo-')) throw new Error('Firestore emulator requires an isolated demo- project ID; refusing non-demo project');
 let parsed: URL;
 try { parsed = new URL(`http://${FIRESTORE_EMULATOR_HOST}`); } catch { throw new Error('FIRESTORE_EMULATOR_HOST must be a loopback host and port'); }
 if (!['localhost','127.0.0.1','[::1]'].includes(parsed.hostname) || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
  throw new Error('Firestore emulator transport is restricted to localhost, 127.0.0.1, or ::1; refusing remote host');
 }
 return `http://${parsed.host}/v1/projects/${encodeURIComponent(PROJECT_ID)}/databases/${encodeURIComponent(DATABASE)}/documents`;
})();
const BASE = EMULATOR_BASE || (PROJECT_ID ? `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(PROJECT_ID)}/databases/${encodeURIComponent(DATABASE)}/documents` : '');
const firebaseIdTokenContext = new AsyncLocalStorage<string>();

type FirebaseTokenContext = { token: string; uid?: string };
const firebaseContext = new AsyncLocalStorage<FirebaseTokenContext>();
type Doc = { name?: string; fields?: Record<string, Value> };
type Value = { stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean; nullValue?: string; timestampValue?: string; arrayValue?: { values?: Value[] }; mapValue?: { fields?: Record<string, Value> } };
const fromValue = (v?: Value): any => !v ? undefined : 'stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? v.doubleValue : 'booleanValue' in v ? v.booleanValue : 'nullValue' in v ? null : 'timestampValue' in v ? v.timestampValue : 'arrayValue' in v ? (v.arrayValue?.values || []).map(fromValue) : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue?.fields || {}).map(([k,x]) => [k,fromValue(x)])) : undefined;
const fromDoc = (d?: Doc | null): Record<string,any> | null => !d ? null : Object.fromEntries(Object.entries(d.fields || {}).map(([k,v]) => [k,fromValue(v)]));
const toValue = (v: any): Value => v == null ? { nullValue:'NULL_VALUE' } : typeof v === 'string' ? {stringValue:v} : typeof v === 'boolean' ? {booleanValue:v} : typeof v === 'number' ? (Number.isInteger(v) ? {integerValue:String(v)} : {doubleValue:v}) : Array.isArray(v) ? {arrayValue:{values:v.map(toValue)}} : {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,toValue(x)]))}};
const toDoc = (name:string,data:Record<string,unknown>):Doc => ({name,fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,toValue(v)]))});
const nameOf = (collection:string,id:string) => { if(!PROJECT_ID) throw new Error('FIREBASE_PROJECT_ID is required for trusted Firestore operations'); return `${BASE}/${collection}/${encodeURIComponent(id)}`; };
async function token(){ if(EMULATOR_BASE) return 'owner'; const firebaseIdToken=firebaseIdTokenContext.getStore(); if(firebaseIdToken) return firebaseIdToken; if(process.env.GOOGLE_OAUTH_ACCESS_TOKEN) return process.env.GOOGLE_OAUTH_ACCESS_TOKEN; const r=await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',{headers:{'Metadata-Flavor':'Google'}}); if(!r.ok) throw new Error(`Unable to obtain Google workload identity token (${r.status})`); const d=await r.json() as any; if(!d.access_token) throw new Error('Google workload identity token was not returned'); return d.access_token; }
async function request<T>(url:string,init:RequestInit={}):Promise<T>{ const r=await fetch(url,{...init,headers:{...(EMULATOR_BASE?{}:{Authorization:`Bearer ${await token()}`}),...(EMULATOR_BASE?{Authorization:'Bearer owner'}:{}),'Content-Type':'application/json',...(init.headers||{})}}); if(!r.ok){const b=await r.text();throw new Error(`Firestore trusted request failed (${r.status}): ${b.slice(0,500)}`)} return r.status===204?{} as T:await r.json() as T; }
async function begin(){const r=await request<{transaction?:string}>(`${BASE}:beginTransaction`,{method:'POST',body:JSON.stringify({options:{readWrite:{}}})});if(!r.transaction)throw new Error('Firestore transaction was not created');return r.transaction;}
async function readTx(n:string,t:string){try{const data=fromDoc(await request<Doc>(`${n}?transaction=${encodeURIComponent(t)}`));if(n.includes('/documents/users/')&&data?.identityClaimsStatus==='pending')return {...data,role:'identity_change_pending'};return data;}catch(e){if(String(e).includes('(404)'))return null;throw e;}}
async function requireVerifiedEmployer(uid:string,t:string){const employer=await readTx(nameOf('employers',uid),t);if(!employer||employer.verificationStatus!=='verified')throw new Error('Verified employer authorization is required');return employer;}
async function requireEmpanelledInstitution(uid:string,t:string){const institution=await readTx(nameOf('institutions',uid),t);if(!institution||institution.empanelmentStatus!=='empanelled')throw new Error('Empanelled institution authorization is required');return institution;}
async function commit(t:string,w:Array<{name:string,data:Record<string,unknown>}>){await request(`${BASE}:commit`,{method:'POST',body:JSON.stringify({transaction:t,writes:w.map(x=>({update:toDoc(x.name,x.data)}))})});}
async function rollback(t:string){try{await request(`${BASE}:rollback`,{method:'POST',body:JSON.stringify({transaction:t})});}catch{}}
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const stableJson=(value:any):string=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?`[${value.map(stableJson).join(',')}]`:`{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const RE=/^[A-Za-z0-9._:-]{8,128}$/;

export interface CandidateProjectionRequest { actorUid:string; campaignId:string; studentId:string; requestId:string }

export interface CareerEvidenceRequest {
 actorUid:string; requestId:string; evidenceId:string; studentId:string; claimType:string; claimKey:string; claimValue:string;
 sourceType:string; sourceId?:string; evidenceUri?:string; expiresAt?:string;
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
  | 'PROVISION_USER_ROLE'
  | 'REVIEW_CAREER_EVIDENCE'
  | 'DISPUTE_CAREER_EVIDENCE'
  | 'RESOLVE_CAREER_EVIDENCE_DISPUTE';

export interface TrustedProfileMutationRequest {
  actorUid: string;
  requestId: string;
  action: TrustedProfileMutationAction;
  payload: Record<string, any>;
  firebaseIdToken?: string;
}

// These trusted HTTP handlers are called only after server.ts verifies the Firebase ID token
// and derives actorUid from that verified identity. Server-owned Firestore writes use workload
// identity because Security Rules intentionally deny browser writes to audit and domain ledgers;
// every handler must therefore re-check actor role, tenant ownership, consent, and request scope.
export async function executeTrustedProfileMutation(input:TrustedProfileMutationRequest):Promise<{replayed:boolean;auditEventId:string;ids:string[]}>{
 return firebaseIdTokenContext.run('',async()=>{
  if(!RE.test(input.requestId))throw new Error('Invalid requestId');
  const t=await begin();
  try{
   const aid=hash(`${input.requestId}:${input.actorUid}:${input.action}`),an=nameOf('auditEvents',aid),requestFingerprint=hash(stableJson({action:input.action,payload:input.payload||{}})),existing=await readTx(an,t);
   if(existing){
    if(existing.actorUid!==input.actorUid||existing.action!==input.action||existing.requestFingerprint!==requestFingerprint){await rollback(t);throw new Error('requestId was already used for a different trusted profile mutation or its original payload cannot be verified');}
    await rollback(t);return {replayed:true,auditEventId:aid,ids:[]};
   }
   const actor=await readTx(nameOf('users',input.actorUid),t); if(!actor)throw new Error('Actor record was not found');
   const p=input.payload||{},now=new Date().toISOString(),writes:any[]=[],ids:string[]=[];
   const read=async(c:string,id:string)=>readTx(nameOf(c,id),t);
   const must=async(c:string,id:string)=>{const v=await read(c,id);if(!v)throw new Error(`${c}/${id} was not found`);return v;};
   const admin=()=>{if(actor.role!=='super_admin')throw new Error('Super admin authorization is required');};
   switch(input.action){
    case 'UPDATE_GLOBAL_PRIVACY':{
     role(actor,['student']); const s=await must('students',input.actorUid); const current=s.globalDataPrivacy||{allowUnsolicitedPings:false,anonymizeProfileUntilConsent:false,shareVerifiedBadgesGlobally:true,autoDeclineBelowMinSalary:false};
     const allowed=['allowUnsolicitedPings','anonymizeProfileUntilConsent','shareVerifiedBadgesGlobally','autoDeclineBelowMinSalary'];
     const patch:any={}; for(const k of allowed)if(typeof p.settings?.[k]==='boolean')patch[k]=p.settings[k];
     writes.push({name:nameOf('students',input.actorUid),data:{...s,globalDataPrivacy:{...current,...patch}}}); ids.push(input.actorUid); break;
    }
    case 'PUBLISH_INSTITUTION_AVAILABILITY':{
     role(actor,['institution']); const id=String(p.institutionId||''); if(id!==input.actorUid)throw new Error('Institution is not authorized to publish this availability');
     const inst=await requireEmpanelledInstitution(id,t); const count=Number(p.count); const batchYear=Number(p.batchYear); const branch=String(p.branch||'').trim(),description=String(p.description||'').trim();
     if(!Number.isInteger(batchYear)||batchYear<2000||batchYear>2100||!Number.isFinite(count)||count<0||!branch||!description)throw new Error('Invalid institution availability');
     const published=Array.isArray(inst.publishedAvailability)?inst.publishedAvailability:[]; const entry={batchYear,branch,talentCount:Math.floor(count),description,publishedAt:now.slice(0,10)};
     writes.push({name:nameOf('institutions',id),data:{...inst,publishedAvailability:[entry,...published]}}); ids.push(id); break;
    }
    case 'UPDATE_STUDENT_AVAILABILITY':{
     role(actor,['student']); const id=String(p.studentId||input.actorUid); if(id!==input.actorUid)throw new Error('Student is not authorized to change another student availability');
     const s=await must('students',id); if(!['actively_seeking','open_to_offers','not_currently_available'].includes(p.availability))throw new Error('Invalid student availability');
     writes.push({name:nameOf('students',id),data:{...s,availability:p.availability}}); ids.push(id); break;
    }
    case 'ADD_VERIFIED_SKILL':{
     admin(); const id=String(p.studentId||''); const s=await must('students',id),skill=p.skill||{}; if(!skill.name||!['technical','domain','communication','tools'].includes(skill.category)||!Number.isFinite(Number(skill.score)))throw new Error('Invalid verified skill');
     const score=Math.max(0,Math.min(100,Number(skill.score))),existingSkills=Array.isArray(s.skills)?s.skills.filter((x:any)=>String(x.name).toLowerCase()!==String(skill.name).toLowerCase()):[];
     const verified={name:String(skill.name),category:skill.category,score,badge:['Gold','Silver','Bronze','Verified'].includes(skill.badge)?skill.badge:'Verified',verifiedAt:now.slice(0,10),verifiedBy:input.actorUid};
     writes.push({name:nameOf('students',id),data:{...s,skills:[verified,...existingSkills]}}); ids.push(id); break;
    }
    case 'UPDATE_EMPLOYER_VERIFICATION':{
     admin(); const id=String(p.employerId||''),status=String(p.status); const e=await must('employers',id); if(!['pending','verified','rejected'].includes(status))throw new Error('Invalid employer verification status');
     writes.push({name:nameOf('employers',id),data:{...e,verificationStatus:status,verifiedByAdmin:status==='verified',verificationNotes:p.notes!==undefined?String(p.notes):e.verificationNotes}}); ids.push(id); break;
    }
    case 'UPDATE_INSTITUTION_EMPANELMENT':{
     admin(); const id=String(p.institutionId||''),status=String(p.status); const inst=await must('institutions',id); if(!['pending','empanelled','rejected'].includes(status))throw new Error('Invalid institution empanelment status');
     const tier=['Tier-1 High Assurance','Tier-2 Verified','Tier-3 Provisional'].includes(p.tier)?p.tier:(inst.tier||'Tier-3 Provisional');
     writes.push({name:nameOf('institutions',id),data:{...inst,empanelmentStatus:status,verifiedByAdmin:status==='empanelled',tier,empanelmentNotes:p.notes!==undefined?String(p.notes):inst.empanelmentNotes}}); ids.push(id); break;
    }
    case 'UPDATE_STUDENT_INSTITUTION_VERIFICATION':{
     admin(); const id=String(p.studentId||''),status=String(p.status); const s=await must('students',id); if(!['pending','verified','rejected'].includes(status))throw new Error('Invalid student institution verification status');
     writes.push({name:nameOf('students',id),data:{...s,institutionVerificationStatus:status,verificationNotes:p.notes!==undefined?String(p.notes):s.verificationNotes}}); ids.push(id); break;
    }
    case 'UPDATE_STUDENT_PLATFORM_VERIFICATION':{
     admin(); const id=String(p.studentId||''),status=String(p.status); const s=await must('students',id); if(!['pending','verified','rejected'].includes(status))throw new Error('Invalid student platform verification status');
     writes.push({name:nameOf('students',id),data:{...s,platformVerificationStatus:status,verificationNotes:p.notes!==undefined?String(p.notes):s.verificationNotes}}); ids.push(id); break;
    }
    case 'REGISTER_INDEPENDENT_CANDIDATE':{
     role(actor,['student']); const id=input.actorUid; if(await read('students',id))throw new Error('Student profile already exists');
     const d=p.candidateData||{}; if(!d.name||!d.email||!d.program||!d.branch||!d.independentCredentials)throw new Error('Required independent candidate data is missing');
     const student={...d,id,name:String(d.name),email:String(d.email),candidateType:'independent_direct',isEmpanelledCampus:false,institutionId:'inst-independent',institutionName:d.independentCredentials.collegeName?`${d.independentCredentials.collegeName} (Direct)`:'Direct Independent Candidate',institutionCode:'DIRECT-IND',institutionVerificationStatus:'not_applicable',platformVerificationStatus:'pending',verificationNotes:`Direct candidate submission on ${now.slice(0,10)}. Pending Platform Admin credential review.`,independentCredentials:{...d.independentCredentials,submissionDate:now.slice(0,10)},availability:'actively_seeking',placementStatus:'unplaced',globalDataPrivacy:{allowUnsolicitedPings:true,anonymizeProfileUntilConsent:false,shareVerifiedBadgesGlobally:true,autoDeclineBelowMinSalary:false}};
     writes.push({name:nameOf('students',id),data:student}); ids.push(id); break;
    }
    case 'PROVISION_USER_ROLE':{
     throw new Error('Direct role mutation is disabled; use the two-administrator Firebase Admin identity lifecycle');
    }
    case 'REVIEW_CAREER_EVIDENCE':{
     admin(); const id=String(p.evidenceId||''),next=String(p.status); const evidence=await must('careerEvidence',id);
     const allowed=['submitted','under_review','verified','rejected','expired']; if(!allowed.includes(next))throw new Error('Invalid evidence verification status');
     const current=String(evidence.status);
     const transitions:Record<string,string[]>={submitted:['under_review','rejected'],under_review:['verified','rejected'],verified:['under_review','expired'],expired:['under_review'],rejected:[]};
     if(!(transitions[current]||[]).includes(next))throw new Error(`Invalid evidence transition from ${current} to ${next}`);
     if(next==='verified' && (!evidence.sourceId || evidence.sourceType==='student_submission'))throw new Error('Verified evidence requires an authoritative source reference');
     if(next==='verified' && evidence.sourceType==='institution'){
       const authority=await read('institutions',String(evidence.sourceId)); if(!authority||authority.empanelmentStatus!=='empanelled')throw new Error('Institution authority is not verified');
     }
     if(next==='verified' && evidence.sourceType==='employer'){
       const authority=await read('employers',String(evidence.sourceId)); if(!authority||authority.verificationStatus!=='verified')throw new Error('Employer authority is not verified');
     }
     if(next==='rejected' && !String(p.rejectionReason||'').trim())throw new Error('Rejection reason is required');
     if(next==='expired' && (!evidence.expiresAt || new Date(evidence.expiresAt).getTime()>Date.now()))throw new Error('Evidence cannot be expired before its expiry time');
     if(next==='verified' && evidence.expiresAt && new Date(evidence.expiresAt).getTime()<=Date.now())throw new Error('Expired evidence cannot be verified');
     const updated={...evidence,status:next,reviewedAt:now,reviewedBy:input.actorUid,rejectionReason:next==='rejected'?String(p.rejectionReason).trim():'',disputeStatus:next==='verified'?'none':evidence.disputeStatus,lineageHash:hash(JSON.stringify({previousLineageHash:evidence.lineageHash,status:next,reviewedBy:input.actorUid,reviewedAt:now}))};
     writes.push({name:nameOf('careerEvidence',id),data:updated});
     if(next==='verified'){
       const s=await must('students',evidence.studentId); const idsForStudent=Array.isArray(s.evidenceIds)?s.evidenceIds:[]; writes.push({name:nameOf('students',evidence.studentId),data:{...s,evidenceIds:Array.from(new Set([...idsForStudent,id]))}});
     }
     ids.push(id); break;
    }
    case 'DISPUTE_CAREER_EVIDENCE':{
     role(actor,['student']); const id=String(p.evidenceId||''),evidence=await must('careerEvidence',id);
     if(evidence.studentId!==input.actorUid)throw new Error('Student is not authorized to dispute this evidence');
     if(!['verified','rejected','expired','under_review'].includes(String(evidence.status)))throw new Error('Evidence is not disputable in its current state');
     const reason=String(p.reason||'').trim(); if(reason.length<10)throw new Error('A meaningful dispute reason is required');
     const updated={...evidence,disputeStatus:'open',disputeReason:reason,disputeOpenedAt:now,disputeOpenedBy:input.actorUid,lineageHash:hash(JSON.stringify({previousLineageHash:evidence.lineageHash,action:'DISPUTE_OPENED',actorUid:input.actorUid,timestamp:now}))};
     writes.push({name:nameOf('careerEvidence',id),data:updated}); ids.push(id); break;
    }
    case 'RESOLVE_CAREER_EVIDENCE_DISPUTE':{
     admin(); const id=String(p.evidenceId||''),evidence=await must('careerEvidence',id);
     if(evidence.disputeStatus!=='open')throw new Error('Evidence does not have an open dispute');
     const resolution=String(p.resolution||'').trim(); if(resolution.length<10)throw new Error('A meaningful dispute resolution is required');
     const outcome=p.outcome==='reopen'?'reopen':p.outcome==='uphold'?'uphold':'reject';
     const nextStatus=outcome==='reopen'?'under_review':outcome==='uphold'?String(evidence.status):'rejected';
     const updated={...evidence,status:nextStatus,disputeStatus:'resolved',disputeReason:resolution,disputeResolvedAt:now,disputeResolvedBy:input.actorUid,reviewedAt:now,reviewedBy:input.actorUid,rejectionReason:outcome==='reject'?resolution:'',lineageHash:hash(JSON.stringify({previousLineageHash:evidence.lineageHash,action:'DISPUTE_RESOLVED',outcome,actorUid:input.actorUid,timestamp:now}))};
     writes.push({name:nameOf('careerEvidence',id),data:updated}); ids.push(id); break;
    }
    default: throw new Error('Unsupported trusted profile mutation');
   }
   writes.push({name:an,data:{eventId:aid,requestId:input.requestId,requestFingerprint,actorUid:input.actorUid,actorRole:actor.role,action:input.action,ids,timestamp:now,immutable:true}});
   await commit(t,writes); return {replayed:false,auditEventId:aid,ids};
  }catch(e){await rollback(t);throw e;}
 });
}


async function firebaseWorkloadAccessToken():Promise<string>{
 if(process.env.GOOGLE_OAUTH_ACCESS_TOKEN)return process.env.GOOGLE_OAUTH_ACCESS_TOKEN;
 const r=await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',{headers:{'Metadata-Flavor':'Google'}});
 if(!r.ok)throw new Error('Firebase Admin workload identity is unavailable');
 const d=await r.json() as {access_token?:string};if(!d.access_token)throw new Error('Firebase Admin workload identity token was not returned');return d.access_token;
}
async function syncFirebaseAuthRoleClaim(uid:string,role:string){
 if(!PROJECT_ID)throw new Error('FIREBASE_PROJECT_ID is required for Firebase Admin identity lifecycle');
 const accessToken=await firebaseWorkloadAccessToken(),base='https://identitytoolkit.googleapis.com/v1/projects/'+encodeURIComponent(PROJECT_ID)+'/accounts:';
 const lookup=await fetch(base+'lookup',{method:'POST',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},body:JSON.stringify({localId:[uid]})});
 if(!lookup.ok)throw new Error('Firebase Auth account lookup failed; identity change remains pending');
 const found=await lookup.json() as {users?:Array<{localId?:string;customAttributes?:string}>};
 const user=found.users?.find(x=>x.localId===uid);if(!user)throw new Error('Firebase Auth target account was not found; identity change remains pending');
 let claims:Record<string,unknown>={};
 if(user.customAttributes){try{const parsed=JSON.parse(user.customAttributes);if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error();claims=parsed;}catch{throw new Error('Existing Firebase custom claims are not valid JSON; identity change remains pending');}}
 delete claims.admin;delete claims.superAdmin;claims.role=role;
 const serialized=JSON.stringify(claims);if(Buffer.byteLength(serialized,'utf8')>1000)throw new Error('Firebase custom claims exceed the 1000-byte limit');
 const updated=await fetch(base+'update',{method:'POST',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},body:JSON.stringify({localId:uid,customAttributes:serialized,validSince:String(Math.floor(Date.now()/1000))})});
 if(!updated.ok)throw new Error('Firebase Auth claims update or refresh-token revocation failed; identity change remains pending');
}
export async function proposeUserRoleChange(input:{actorUid:string;requestId:string;targetUid:string;targetRole:'student'|'institution'|'employer'}){
 return firebaseIdTokenContext.run('',async()=>{
  if(!RE.test(input.requestId)||!RE.test(input.targetUid)||!['student','institution','employer'].includes(input.targetRole))throw new Error('Invalid identity lifecycle request');
  const t=await begin();try{
   const actor=await readTx(nameOf('users',input.actorUid),t),target=await readTx(nameOf('users',input.targetUid),t);
   if(!actor||actor.role!=='super_admin')throw new Error('Super admin authorization is required');
   if(!target)throw new Error('Target user was not found');
   if(target.role==='super_admin')throw new Error('Super-admin role changes remain disabled');
   const id=hash([input.actorUid,input.requestId].join(':')),path=nameOf('adminIdentityLifecycleRequests',id),existing=await readTx(path,t);
   if(existing){if(existing.actorUid!==input.actorUid||existing.targetUid!==input.targetUid||existing.targetRole!==input.targetRole||existing.requestId!==input.requestId)throw new Error('Identity lifecycle request ID was already used');await rollback(t);return {lifecycleRequestId:id,status:existing.status,expiresAt:existing.expiresAt||null,replayed:true};}
   const now=new Date().toISOString(),expiresAt=new Date(Date.now()+7*24*60*60*1000).toISOString(),eventId=hash(id+':PROPOSED');
   await commit(t,[{name:path,data:{id,actorUid:input.actorUid,requestId:input.requestId,targetUid:input.targetUid,previousRole:target.role,targetRole:input.targetRole,status:'pending_approval',createdAt:now,expiresAt}},{name:nameOf('auditEvents',eventId),data:{eventId,action:'USER_ROLE_CHANGE_PROPOSED',actorUid:input.actorUid,targetUid:input.targetUid,previousRole:target.role,targetRole:input.targetRole,timestamp:now,expiresAt,immutable:true}}]);
   return {lifecycleRequestId:id,status:'pending_approval' as const,expiresAt,replayed:false};
  }catch(e){await rollback(t);throw e;}
 });
}
export async function cancelUserRoleChangeProposal(input:{actorUid:string;requestId:string}){
 return firebaseIdTokenContext.run('',async()=>{
  if(!RE.test(input.requestId))throw new Error('Invalid identity lifecycle request ID');
  const t=await begin();try{
   const actor=await readTx(nameOf('users',input.actorUid),t);
   if(!actor||actor.role!=='super_admin')throw new Error('Super admin authorization is required');
   const path=nameOf('adminIdentityLifecycleRequests',input.requestId),proposal=await readTx(path,t);
   if(!proposal)throw new Error('Identity lifecycle proposal was not found');
   if(proposal.actorUid!==input.actorUid)throw new Error('Only the proposing administrator may cancel this proposal');
   if(proposal.status==='cancelled'||proposal.status==='expired'){await rollback(t);return {lifecycleRequestId:input.requestId,status:proposal.status as 'cancelled'|'expired',replayed:true};}
   if(proposal.status!=='pending_approval')throw new Error('Only a proposal awaiting approval may be cancelled');
   const expiry=Date.parse(String(proposal.expiresAt||'')),now=new Date().toISOString();
   const status=!Number.isFinite(expiry)||expiry<=Date.now()?'expired':'cancelled';
   const action=status==='expired'?'USER_ROLE_CHANGE_EXPIRED':'USER_ROLE_CHANGE_CANCELLED';
   const eventId=hash(input.requestId+':'+(status==='expired'?'EXPIRED':'CANCELLED'));
   await commit(t,[{name:path,data:{...proposal,status,...(status==='expired'?{expiredAt:now,expiryReason:'approval_window_elapsed_or_missing'}:{cancelledAt:now,cancelledBy:input.actorUid})}},{name:nameOf('auditEvents',eventId),data:{eventId,action,actorUid:input.actorUid,targetUid:proposal.targetUid,timestamp:now,immutable:true}}]);
   return {lifecycleRequestId:input.requestId,status,replayed:false};
  }catch(e){await rollback(t);throw e;}
 });
}

export async function approveUserRoleChange(input:{approverUid:string;requestId:string}){
 return firebaseIdTokenContext.run('',async()=>{
  if(!RE.test(input.requestId))throw new Error('Invalid identity lifecycle request ID');
  const t=await begin();let proposal:any,target:any;
  try{
   const approver=await readTx(nameOf('users',input.approverUid),t);
   if(!approver||approver.role!=='super_admin')throw new Error('Super admin authorization is required');
   const path=nameOf('adminIdentityLifecycleRequests',input.requestId);proposal=await readTx(path,t);
   if(!proposal)throw new Error('Identity lifecycle proposal was not found');
   if(proposal.actorUid===input.approverUid)throw new Error('Identity proposer and approver must be different administrators');
   if(proposal.status==='completed'){await rollback(t);return {lifecycleRequestId:input.requestId,status:'completed' as const,replayed:true};}
   if(proposal.status==='pending_approval'){
    const expiry=Date.parse(String(proposal.expiresAt||''));
    if(!Number.isFinite(expiry)||expiry<=Date.now()){
     const now=new Date().toISOString(),eventId=hash(input.requestId+':EXPIRED');
     await commit(t,[{name:path,data:{...proposal,status:'expired',expiredAt:now,expiryReason:'approval_window_elapsed_or_missing'}},{name:nameOf('auditEvents',eventId),data:{eventId,action:'USER_ROLE_CHANGE_EXPIRED',actorUid:input.approverUid,proposedBy:proposal.actorUid,targetUid:proposal.targetUid,timestamp:now,immutable:true}}]);
     return {lifecycleRequestId:input.requestId,status:'expired' as const,replayed:false};
    }
    target=await readTx(nameOf('users',proposal.targetUid),t);
    if(!target||target.role!==proposal.previousRole)throw new Error('Target role changed after proposal; create a new request');
    if(target.role==='super_admin'||!['student','institution','employer'].includes(proposal.targetRole))throw new Error('Super-admin role changes remain disabled');
    const now=new Date().toISOString(),eventId=hash(input.requestId+':APPROVED');
    await commit(t,[{name:nameOf('users',proposal.targetUid),data:{...target,role:'identity_change_pending',updatedAt:now,identityClaimsStatus:'pending'}},{name:path,data:{...proposal,status:'claims_pending',approverUid:input.approverUid,approvedAt:now}},{name:nameOf('auditEvents',eventId),data:{eventId,action:'USER_ROLE_CHANGE_APPROVED',actorUid:input.approverUid,proposedBy:proposal.actorUid,targetUid:proposal.targetUid,previousRole:proposal.previousRole,targetRole:proposal.targetRole,timestamp:now,immutable:true}}]);
   }else if(proposal.status!=='claims_pending'||proposal.approverUid!==input.approverUid)throw new Error('Identity lifecycle proposal is not awaiting this approver');
   await rollback(t);
  }catch(e){await rollback(t);throw e;}
  await syncFirebaseAuthRoleClaim(proposal.targetUid,proposal.targetRole);
  const finish=await begin();try{
   const path=nameOf('adminIdentityLifecycleRequests',input.requestId),latest=await readTx(path,finish),latestUser=await readTx(nameOf('users',proposal.targetUid),finish);
   if(!latest||latest.status!=='claims_pending'||latest.approverUid!==input.approverUid||!latestUser||latestUser.role!=='identity_change_pending'||latestUser.identityClaimsStatus!=='pending')throw new Error('Identity lifecycle state changed during Firebase Auth synchronization');
   const now=new Date().toISOString(),eventId=hash(input.requestId+':COMPLETED');
   await commit(finish,[{name:path,data:{...latest,status:'completed',completedAt:now}},{name:nameOf('users',proposal.targetUid),data:{...latestUser,role:proposal.targetRole,identityClaimsStatus:'synchronized',identityClaimsUpdatedAt:now}},{name:nameOf('auditEvents',eventId),data:{eventId,action:'USER_ROLE_CHANGE_COMPLETED',actorUid:input.approverUid,proposedBy:proposal.actorUid,targetUid:proposal.targetUid,targetRole:proposal.targetRole,timestamp:now,immutable:true}}]);
   return {lifecycleRequestId:input.requestId,status:'completed' as const,replayed:false};
  }catch(e){await rollback(finish);throw e;}
 });
}

export async function submitCareerEvidence(input:CareerEvidenceRequest & {firebaseIdToken?:string}):Promise<{evidenceId:string;replayed:boolean}>{
 return firebaseIdTokenContext.run('', async()=>{ 
  if(!RE.test(input.requestId)||!RE.test(input.evidenceId)) throw new Error('Invalid request or evidence identifier');
  const allowedClaims=['identity','institution','education','skill','project','internship','assessment','employment_outcome'];
  const allowedSources=['student_submission','institution','employer','assessment_provider','platform'];
  if(!allowedClaims.includes(input.claimType)||!allowedSources.includes(input.sourceType)) throw new Error('Unsupported evidence type or source');
  const t=await begin(); try{
   const [actor,student,existing]=await Promise.all([
    readTx(nameOf('users',input.actorUid),t),readTx(nameOf('students',input.studentId),t),readTx(nameOf('careerEvidence',input.evidenceId),t)
   ]);
   if(!actor||!student) throw new Error('Required identity records were not found');
   if(actor.role!=='student' || input.actorUid!==input.studentId) throw new Error('Only the student may submit personal Career Passport evidence'); if(input.sourceType!=='student_submission') throw new Error('Student evidence submissions must use student_submission as the source type');
   const requestFingerprint=hash(stableJson({studentId:input.studentId,claimType:input.claimType,claimKey:input.claimKey,claimValue:input.claimValue,sourceType:input.sourceType,sourceId:input.sourceId||'',evidenceUri:input.evidenceUri||'',expiresAt:input.expiresAt||''}));
   const auditIdValue=hash(input.requestId+':'+input.actorUid+':CAREER_EVIDENCE_SUBMITTED'),auditPath=nameOf('auditEvents',auditIdValue),priorAudit=await readTx(auditPath,t);
   if(priorAudit){
    if(priorAudit.actorUid!==input.actorUid||priorAudit.evidenceId!==input.evidenceId||priorAudit.requestFingerprint!==requestFingerprint){await rollback(t);throw new Error('requestId was already used for different career evidence or its original payload cannot be verified');}
    await rollback(t);return {evidenceId:input.evidenceId,replayed:true};
   }
   if(existing){
    const sameEvidence=existing.studentId===input.studentId&&existing.claimType===input.claimType&&existing.claimKey===input.claimKey&&existing.claimValue===input.claimValue&&existing.sourceType===input.sourceType&&String(existing.sourceId||'')===String(input.sourceId||'')&&String(existing.evidenceUri||'')===String(input.evidenceUri||'')&&String(existing.expiresAt||'')===String(input.expiresAt||'');
    await rollback(t);
    if(!sameEvidence)throw new Error('Evidence identifier is already bound to a different evidence record');
    return {evidenceId:input.evidenceId,replayed:true};
   }
   const now=new Date().toISOString();
   const lineageHash=hash(JSON.stringify({studentId:input.studentId,claimType:input.claimType,claimKey:input.claimKey,claimValue:input.claimValue,sourceType:input.sourceType,sourceId:input.sourceId||'',evidenceUri:input.evidenceUri||'',submittedAt:now}));
   const evidence={id:input.evidenceId,studentId:input.studentId,claimType:input.claimType,claimKey:input.claimKey,claimValue:input.claimValue,sourceType:input.sourceType,sourceId:input.sourceId||'',evidenceUri:input.evidenceUri||'',submittedAt:now,status:'submitted',expiresAt:input.expiresAt||'',lineageHash};
   const audit={eventId:auditIdValue,requestId:input.requestId,requestFingerprint,actorUid:input.actorUid,actorRole:actor.role,subjectStudentId:input.studentId,action:'CAREER_EVIDENCE_SUBMITTED',evidenceId:input.evidenceId,timestamp:now,immutable:true};
   await commit(t,[{name:nameOf('careerEvidence',input.evidenceId),data:evidence},{name:auditPath,data:audit}]);
   return {evidenceId:input.evidenceId,replayed:false};
  }catch(e){await rollback(t);throw e;}
 });
}



export async function authorizeEmployerDemandParsing(actorUid:string,firebaseIdToken?:string):Promise<{authorized:true}>{
 return firebaseIdTokenContext.run(firebaseIdToken||'',async()=>{
  const t=await begin();try{
   const actor=await readTx(nameOf('users',actorUid),t);
   if(!actor||actor.role!=='employer')throw new Error('Only an employer can parse hiring demand'); await requireVerifiedEmployer(actorUid,t);
   await rollback(t);return {authorized:true};
  }catch(error){await rollback(t);throw error;}
 });
}
export async function authorizeCommercialCampaign(actorUid:string,campaignId:string,firebaseIdToken?:string){
 return firebaseIdTokenContext.run(firebaseIdToken||'',async()=>{
  const t=await begin();
  try{
   const actor=await readTx(nameOf('users',actorUid),t),campaign=await readTx(nameOf('campaigns',campaignId),t);
   if(!actor||actor.role!=='employer')throw new Error('Only an employer can purchase a hiring campaign'); await requireVerifiedEmployer(actorUid,t);
   if(!campaign)throw new Error('Campaign was not found');
   if(campaign.employerId!==actorUid)throw new Error('Employer is not authorized for this campaign');
   const institutionIds=Array.isArray(campaign.targetedInstitutionIds)?[...new Set(campaign.targetedInstitutionIds.filter((id:any)=>typeof id==='string'&&id.trim()))]:[];
   const vacancies=campaign.requirement?.vacancies;
   if(institutionIds.length<1||!Number.isSafeInteger(vacancies)||vacancies<1||vacancies>100000)throw new Error('Campaign has no valid authoritative institution or vacancy quantities');
   const description=String(campaign.requirement?.role||campaign.title||'Hiring campaign').trim().slice(0,500);
   if(!description)throw new Error('Campaign has no billable description');
   const quote=quoteHiringCampaign({institutions:institutionIds.length,vacancies,currency:'INR'});
   await rollback(t);
   return {campaignId,institutions:institutionIds.length,vacancies,description,quote};
  }catch(e){await rollback(t);throw e;}
 });
}

// Server-owned collections (auditEvents, recruitment workflow records, evidence, projections,
// and commercial ledgers) deny browser writes in Firestore Rules. These handlers therefore use
// workload identity only after their HTTP routes verify the caller ID token and the handler
// independently derives/checks actor role, ownership, consent, and request identity.
export interface CommercialOrderReservationInput { actorUid:string; requestId:string; invoiceId:string; ownerUid:string; amountMinor:number; currency:string; description:string; campaignId?:string; firebaseIdToken?:string }
const commercialRequestId=(actorUid:string,requestId:string)=>hash(`${actorUid}:${requestId}:RAZORPAY_ORDER`);
const commercialRequestHash=(input:CommercialOrderReservationInput)=>hash(JSON.stringify({ownerUid:input.ownerUid,amountMinor:input.amountMinor,currency:input.currency.toUpperCase(),description:input.description,campaignId:input.campaignId||''}));

export async function reserveCommercialOrder(input:CommercialOrderReservationInput){
 return firebaseIdTokenContext.run('',async()=>{
  if(!RE.test(input.requestId)||!RE.test(input.invoiceId))throw new Error('Invalid commercial identifier');
  if(input.actorUid!==input.ownerUid)throw new Error('Commercial invoice ownership mismatch');
  if(!Number.isInteger(input.amountMinor)||input.amountMinor<=0)throw new Error('Invoice amount must be a positive integer in minor currency units');
  const t=await begin(); try{
   const actor=await readTx(nameOf('users',input.actorUid),t); if(!actor||!['employer','institution','super_admin'].includes(actor.role))throw new Error('Commercial invoicing is not authorized'); if(actor.role==='employer')await requireVerifiedEmployer(input.actorUid,t);
   if(input.campaignId){
    const campaign=await readTx(nameOf('campaigns',input.campaignId),t);
    if(!campaign)throw new Error('Campaign was not found');
    if(actor.role==='employer'){await requireVerifiedEmployer(input.actorUid,t);if(campaign.employerId!==input.actorUid)throw new Error('Employer is not authorized for this campaign');}
   }
   const id=commercialRequestId(input.actorUid,input.requestId),path=nameOf('commercialOrderRequests',id),existing=await readTx(path,t),requestHash=commercialRequestHash(input);
   if(existing){
    if(existing.requestHash!==requestHash)throw new Error('requestId was already used for a different commercial order');
    await rollback(t);
    if(existing.status==='created')return {status:'created' as const,invoiceId:existing.invoiceId,providerOrderId:existing.providerOrderId};
    return {status:'in_progress' as const,invoiceId:existing.invoiceId};
   }
   if(input.campaignId&&actor.role==='employer'){
    const campaign=await readTx(nameOf('campaigns',input.campaignId),t);
    const institutionIds=Array.isArray(campaign?.targetedInstitutionIds)?[...new Set(campaign.targetedInstitutionIds.filter((id:any)=>typeof id==='string'&&id.trim()))]:[];
    const vacancies=campaign?.requirement?.vacancies;
    if(institutionIds.length<1||!Number.isSafeInteger(vacancies)||vacancies<1||vacancies>100000)throw new Error('Campaign has no valid authoritative institution or vacancy quantities');
    const description=String(campaign.requirement?.role||campaign.title||'Hiring campaign').trim().slice(0,500);
    const quote=quoteHiringCampaign({institutions:institutionIds.length,vacancies,currency:'INR'});
    if(input.amountMinor!==quote.totalMinor||input.currency.toUpperCase()!=='INR'||input.description!==description)throw new Error('Commercial order amount or description does not match the authoritative campaign quote');
   }
   const now=new Date().toISOString();
   await commit(t,[{name:path,data:{id,actorUid:input.actorUid,requestId:input.requestId,requestHash,invoiceId:input.invoiceId,amountMinor:input.amountMinor,currency:input.currency.toUpperCase(),description:input.description,campaignId:input.campaignId||'',status:'creating',createdAt:now}}]);
   return {status:'reserved' as const,invoiceId:input.invoiceId};
  }catch(e){await rollback(t);throw e;}
 });
}

export async function completeCommercialOrder(input:CommercialOrderReservationInput & {providerOrderId:string}){
 return firebaseIdTokenContext.run('',async()=>{
  const t=await begin(); try{
   if(input.actorUid!==input.ownerUid||!input.providerOrderId||input.providerOrderId.length>200)throw new Error('Commercial order completion identity or provider order identifier is invalid');
   const actor=await readTx(nameOf('users',input.actorUid),t);
   if(!actor||!['employer','institution','super_admin'].includes(actor.role))throw new Error('Commercial invoicing is not authorized');
   if(actor.role==='employer')await requireVerifiedEmployer(input.actorUid,t);
   if(input.campaignId){
    if(actor.role!=='employer')throw new Error('Only the campaign owner employer can complete a campaign invoice');
    const campaign=await readTx(nameOf('campaigns',input.campaignId),t);
    if(!campaign||campaign.employerId!==input.actorUid)throw new Error('Employer is not authorized for this campaign');
   }
   const id=commercialRequestId(input.actorUid,input.requestId),path=nameOf('commercialOrderRequests',id),reservation=await readTx(path,t);
   if(!reservation||reservation.requestHash!==commercialRequestHash(input)||reservation.invoiceId!==input.invoiceId||reservation.actorUid!==input.actorUid||reservation.ownerUid!==input.ownerUid)throw new Error('Commercial order reservation was not found or did not match');
   if(reservation.status==='created'){
    if(reservation.providerOrderId!==input.providerOrderId)throw new Error('Commercial order provider identifier mismatch');
    await rollback(t);return {invoiceId:reservation.invoiceId,replayed:true};
   }
   if(reservation.status!=='creating')throw new Error('Commercial order reservation is not completable');
   const invoicePath=nameOf('invoices',input.invoiceId),existing=await readTx(invoicePath,t);
   if(existing)throw new Error('Invoice identifier already exists outside its reservation');
   const orderIndexPath=nameOf('razorpayOrderIndex',hash(input.providerOrderId));
   if(await readTx(orderIndexPath,t))throw new Error('Provider order identifier is already indexed to an invoice');
   const now=new Date().toISOString(),auditId=hash(input.requestId+':'+input.actorUid+':COMMERCIAL_INVOICE');
   const invoice={id:input.invoiceId,ownerUid:input.ownerUid,amountMinor:input.amountMinor,currency:input.currency.toUpperCase(),description:input.description,campaignId:input.campaignId||'',provider:'razorpay',providerOrderId:input.providerOrderId,status:'issued',createdAt:now};
   const event={id:auditId,eventId:auditId,ownerUid:input.ownerUid,type:'invoice_issued',invoiceId:input.invoiceId,providerOrderId:input.providerOrderId,amountMinor:input.amountMinor,currency:input.currency.toUpperCase(),timestamp:now,immutable:true};
   const writes:any[]=[{name:invoicePath,data:invoice},{name:nameOf('billingEvents',auditId),data:event},{name:path,data:{...reservation,status:'created',providerOrderId:input.providerOrderId,completedAt:now}},{name:orderIndexPath,data:{providerOrderId:input.providerOrderId,invoiceId:input.invoiceId,createdAt:now}}];
   if(input.campaignId)writes.push({name:nameOf('campaignCharges',input.invoiceId),data:{id:input.invoiceId,invoiceId:input.invoiceId,campaignId:input.campaignId,employerId:input.ownerUid,amountMinor:input.amountMinor,currency:input.currency.toUpperCase(),status:'pending',provider:'razorpay',providerOrderId:input.providerOrderId,createdAt:now}});
   await commit(t,writes);return {invoiceId:input.invoiceId,replayed:false};
  }catch(e){await rollback(t);throw e;}
 });
}



// Privileged reconciliation uses the server workload identity; caller UID must come from verified Firebase auth.
export async function authorizeCommercialReconciliationAdmin(actorUid:string){
 return firebaseIdTokenContext.run('',async()=>{
  const t=await begin();try{
   const actor=await readTx(nameOf('users',actorUid),t);
   if(!actor||actor.role!=='super_admin')throw new Error('Super admin authorization is required');
   await rollback(t);return {authorized:true};
  }catch(e){await rollback(t);throw e;}
 });
}
export interface CommercialOrderProviderEvidence { providerOrderId:string; amountMinor:number; currency:string; receipt:string; notesInvoiceId:string; environment:'test'|'live'; }
const commercialEvidenceHash=(e:CommercialOrderProviderEvidence)=>hash(JSON.stringify({providerOrderId:e.providerOrderId,amountMinor:e.amountMinor,currency:e.currency.toUpperCase(),receipt:e.receipt,notesInvoiceId:e.notesInvoiceId,environment:e.environment}));
const validateCommercialProviderEvidence=(reservation:any,e:CommercialOrderProviderEvidence)=>{
 if(!e.providerOrderId||e.providerOrderId.length>200||!Number.isInteger(e.amountMinor)||e.amountMinor<=0)throw new Error('Invalid provider order evidence');
 if(!['test','live'].includes(e.environment)||e.providerOrderId.trim()!==e.providerOrderId||e.amountMinor!==reservation.amountMinor||String(e.currency||'').toUpperCase()!==String(reservation.currency||'').toUpperCase()||e.receipt!==String(reservation.invoiceId).slice(0,40)||e.notesInvoiceId!==reservation.invoiceId)throw new Error('Provider order evidence does not match the original reservation');
};
// Privileged reconciliation writes use the server workload identity; the caller UID must come from verified Firebase authentication.
export async function proposeCommercialOrderReconciliation(input:{actorUid:string;reservationActorUid:string;requestId:string;invoiceId:string;providerEvidence:CommercialOrderProviderEvidence;}){
 return firebaseIdTokenContext.run('',async()=>{
  if(!RE.test(input.requestId)||!RE.test(input.invoiceId)||!RE.test(input.reservationActorUid))throw new Error('Invalid commercial reconciliation identifier');
  const t=await begin();try{
   const actor=await readTx(nameOf('users',input.actorUid),t);if(!actor||actor.role!=='super_admin')throw new Error('Super admin authorization is required');
   const reservationId=commercialRequestId(input.reservationActorUid,input.requestId),reservationPath=nameOf('commercialOrderRequests',reservationId),reservation=await readTx(reservationPath,t);
   if(!reservation||reservation.invoiceId!==input.invoiceId||reservation.actorUid!==input.reservationActorUid||reservation.requestId!==input.requestId)throw new Error('Original commercial order reservation was not found or did not match');
   if(reservation.status!=='creating')throw new Error('Only a creating reservation can be reconciled');
   validateCommercialProviderEvidence(reservation,input.providerEvidence);
   if(await readTx(nameOf('invoices',input.invoiceId),t))throw new Error('Invoice already exists; reconciliation proposal is not permitted');
   if(await readTx(nameOf('razorpayOrderIndex',hash(input.providerEvidence.providerOrderId)),t))throw new Error('Provider order is already indexed; reconciliation proposal is not permitted');
   const proposalId=hash(reservationId),proposalPath=nameOf('commercialOrderReconciliations',proposalId),existing=await readTx(proposalPath,t),evidenceHash=commercialEvidenceHash(input.providerEvidence);
   if(existing){if(existing.evidenceHash!==evidenceHash||existing.invoiceId!==input.invoiceId||existing.reservationActorUid!==input.reservationActorUid||existing.providerOrderId!==input.providerEvidence.providerOrderId)throw new Error('A different reconciliation proposal already exists');await rollback(t);return {proposalId,status:existing.status,replayed:true};}
   const now=new Date().toISOString(),proposal={id:proposalId,reservationId,reservationActorUid:input.reservationActorUid,actorUid:input.actorUid,requestId:input.requestId,invoiceId:input.invoiceId,providerOrderId:input.providerEvidence.providerOrderId,amountMinor:input.providerEvidence.amountMinor,currency:String(input.providerEvidence.currency).toUpperCase(),receipt:input.providerEvidence.receipt,notesInvoiceId:input.providerEvidence.notesInvoiceId,evidenceHash,status:'pending_approval',proposedAt:now},auditId=hash(`${proposalId}:PROPOSED`);
   await commit(t,[{name:proposalPath,data:proposal},{name:nameOf('auditEvents',auditId),data:{eventId:auditId,action:'COMMERCIAL_ORDER_RECONCILIATION_PROPOSED',actorUid:input.actorUid,actorRole:actor.role,reservationActorUid:input.reservationActorUid,requestId:input.requestId,invoiceId:input.invoiceId,providerOrderId:input.providerEvidence.providerOrderId,evidenceHash,timestamp:now,immutable:true}}]);
   return {proposalId,status:'pending_approval' as const,replayed:false};
  }catch(e){await rollback(t);throw e;}
 });
}
export async function approveCommercialOrderReconciliation(input:{approverUid:string;reservationActorUid:string;requestId:string;invoiceId:string;providerEvidence:CommercialOrderProviderEvidence;}){
 return firebaseIdTokenContext.run('',async()=>{
  if(!RE.test(input.requestId)||!RE.test(input.invoiceId)||!RE.test(input.reservationActorUid))throw new Error('Invalid commercial reconciliation identifier');
  const t=await begin();try{
   const approver=await readTx(nameOf('users',input.approverUid),t);if(!approver||approver.role!=='super_admin')throw new Error('Super admin authorization is required');
   const reservationId=commercialRequestId(input.reservationActorUid,input.requestId),reservationPath=nameOf('commercialOrderRequests',reservationId),reservation=await readTx(reservationPath,t);
   if(!reservation||reservation.requestId!==input.requestId||reservation.invoiceId!==input.invoiceId||reservation.actorUid!==input.reservationActorUid)throw new Error('Original commercial order reservation was not found or did not match');
   const proposalId=hash(reservationId),proposalPath=nameOf('commercialOrderReconciliations',proposalId),proposal=await readTx(proposalPath,t);
   if(!proposal)throw new Error('Pending reconciliation proposal was not found');
   if(proposal.actorUid===input.approverUid)throw new Error('Reconciliation proposer and approver must be different administrators');
   validateCommercialProviderEvidence(reservation,input.providerEvidence);
   const evidenceHash=commercialEvidenceHash(input.providerEvidence);
   if(proposal.evidenceHash!==evidenceHash||proposal.providerOrderId!==input.providerEvidence.providerOrderId)throw new Error('Fresh provider evidence does not match the proposed evidence');
   if(reservation.status==='created'&&reservation.providerOrderId===input.providerEvidence.providerOrderId&&proposal.status==='approved'&&proposal.approvalEvidenceHash===evidenceHash){await rollback(t);return {invoiceId:input.invoiceId,replayed:true};}
   if(reservation.status!=='creating')throw new Error('Only a creating reservation can be approved');
   if(proposal.status!=='pending_approval')throw new Error('Pending reconciliation proposal was not found');
   const invoicePath=nameOf('invoices',input.invoiceId);if(await readTx(invoicePath,t))throw new Error('Invoice already exists outside this reconciliation');
   const indexPath=nameOf('razorpayOrderIndex',hash(input.providerEvidence.providerOrderId));if(await readTx(indexPath,t))throw new Error('Provider order is already indexed');
   const now=new Date().toISOString(),auditId=hash(`${proposalId}:APPROVED`),billingEventId=hash(`${reservation.requestId}:${reservation.actorUid}:COMMERCIAL_INVOICE`);
   const invoice={id:input.invoiceId,ownerUid:reservation.actorUid,amountMinor:reservation.amountMinor,currency:reservation.currency,description:reservation.description,campaignId:reservation.campaignId||'',provider:'razorpay',providerOrderId:input.providerEvidence.providerOrderId,status:'issued',createdAt:now,reconciledAt:now,reconciliationId:proposalId};
   const billingEvent={id:billingEventId,eventId:billingEventId,ownerUid:reservation.actorUid,type:'invoice_issued',invoiceId:input.invoiceId,providerOrderId:input.providerEvidence.providerOrderId,amountMinor:reservation.amountMinor,currency:reservation.currency,timestamp:now,immutable:true,reconciled:true,reconciliationId:proposalId};
   const writes:any[]=[
    {name:invoicePath,data:invoice},{name:nameOf('billingEvents',billingEventId),data:billingEvent},
    {name:reservationPath,data:{...reservation,status:'created',providerOrderId:input.providerEvidence.providerOrderId,completedAt:now,reconciledAt:now,reconciliationId:proposalId}},
    {name:indexPath,data:{providerOrderId:input.providerEvidence.providerOrderId,invoiceId:input.invoiceId,createdAt:now,reconciled:true,reconciliationId:proposalId}},
    {name:proposalPath,data:{...proposal,status:'approved',approverUid:input.approverUid,approvedAt:now,approvalEvidenceHash:evidenceHash}},
    {name:nameOf('auditEvents',auditId),data:{eventId:auditId,action:'COMMERCIAL_ORDER_RECONCILIATION_APPROVED',actorUid:input.approverUid,actorRole:approver.role,proposedBy:proposal.actorUid,reservationActorUid:input.reservationActorUid,requestId:input.requestId,invoiceId:input.invoiceId,providerOrderId:input.providerEvidence.providerOrderId,evidenceHash,timestamp:now,immutable:true}}
   ];
   if(reservation.campaignId)writes.push({name:nameOf('campaignCharges',input.invoiceId),data:{id:input.invoiceId,invoiceId:input.invoiceId,campaignId:reservation.campaignId,employerId:reservation.actorUid,amountMinor:reservation.amountMinor,currency:reservation.currency,status:'pending',provider:'razorpay',providerOrderId:input.providerEvidence.providerOrderId,createdAt:now,reconciled:true,reconciliationId:proposalId}});
   await commit(t,writes);return {invoiceId:input.invoiceId,replayed:false,reconciliationId:proposalId};
  }catch(e){await rollback(t);throw e;}
 });
}

export async function recordRazorpayWebhook(input:{eventId:string;eventType:string;orderId?:string;paymentId?:string;invoiceId?:string;refundId?:string;refundAmountMinor?:number;status:string;amountMinor?:number;currency?:string}){
  const t=await begin();try{
   if(!input.eventId||input.eventId.length>200)throw new Error('Invalid webhook event identifier');
   const payloadFingerprint=hash(stableJson({eventType:input.eventType,orderId:input.orderId||'',paymentId:input.paymentId||'',invoiceId:input.invoiceId||'',refundId:input.refundId||'',refundAmountMinor:input.refundAmountMinor??null,status:input.status,amountMinor:input.amountMinor??null,currency:String(input.currency||'INR').toUpperCase()}));
   const existing=await readTx(nameOf('billingEvents',input.eventId),t);
   if(existing){
    const legacyPayloadMatches=!existing.payloadFingerprint
      &&existing.type===input.eventType
      &&String(existing.orderId||'')===String(input.orderId||'')
      &&String(existing.paymentId||'')===String(input.paymentId||'')
      &&String(existing.invoiceId||'')===String(input.invoiceId||'')
      &&String(existing.refundId||'')===String(input.refundId||'')
      &&Number(existing.refundAmountMinor||0)===Number(input.refundAmountMinor||0)
      &&String(existing.reportedStatus||'')===String(input.status||'')
      &&Number(existing.amountMinor||0)===Number(input.amountMinor||0)
      &&String(existing.currency||'INR').toUpperCase()===String(input.currency||'INR').toUpperCase();
    if(existing.payloadFingerprint!==payloadFingerprint&&!legacyPayloadMatches){await rollback(t);throw new Error('Webhook event identifier was reused with a conflicting or unverifiable payload');}
    await rollback(t);return {replayed:true,quarantined:existing.status==='quarantined_mismatch'||existing.status==='unmatched'};
   }
   const now=new Date().toISOString();let invoice:any=null;
   const orderIndex=input.orderId?await readTx(nameOf('razorpayOrderIndex',hash(input.orderId)),t):null;
   const resolvedInvoiceId=orderIndex?.invoiceId||input.invoiceId||'';
   if(resolvedInvoiceId)invoice=await readTx(nameOf('invoices',resolvedInvoiceId),t);
   const amount=Number.isInteger(input.amountMinor)?Number(input.amountMinor):0,currency=String(input.currency||'INR').toUpperCase();
   const suppliedInvoiceConflicts=!!input.invoiceId&&!!orderIndex&&input.invoiceId!==orderIndex.invoiceId;
   const matched=!!invoice&&!!input.orderId&&!suppliedInvoiceConflicts&&invoice.provider==='razorpay'&&invoice.providerOrderId===input.orderId&&amount===invoice.amountMinor&&currency===String(invoice.currency||'INR').toUpperCase();
   const isRefundEvent=input.eventType.startsWith('refund.');
   const refundAmount=Number.isInteger(input.refundAmountMinor)?Number(input.refundAmountMinor):0;
   const refundIndexPath=input.refundId?nameOf('razorpayRefundIndex',hash(input.refundId)):null;
   if(input.eventType==='refund.processed'&&refundIndexPath){
    const existingRefund=await readTx(refundIndexPath,t);
    if(existingRefund){
     const sameRefund=existingRefund.invoiceId===resolvedInvoiceId&&existingRefund.orderId===input.orderId&&existingRefund.paymentId===(input.paymentId||'')&&existingRefund.refundAmountMinor===refundAmount;
     if(sameRefund){await rollback(t);return {replayed:true,quarantined:false};}
     const conflictEvent={id:input.eventId,eventId:input.eventId,ownerUid:'',type:input.eventType,provider:'razorpay',orderId:input.orderId||'',paymentId:input.paymentId||'',refundId:input.refundId||'',refundAmountMinor:refundAmount,invoiceId:resolvedInvoiceId,status:'quarantined_mismatch',reportedStatus:input.status,amountMinor:amount,currency,timestamp:now,immutable:true,payloadFingerprint};
     await commit(t,[{name:nameOf('billingEvents',input.eventId),data:conflictEvent}]);
     return {replayed:false,quarantined:true};
    }
   }
   const refundedSoFar=Number(invoice?.refundedAmountMinor||0);
   const invalidRefund=input.eventType==='refund.processed'&&(!input.refundId||!Number.isInteger(input.refundAmountMinor)||refundAmount<=0||!invoice||refundedSoFar+refundAmount>invoice.amountMinor);
   const quarantined=!matched||invalidRefund;
   const eventStatus=quarantined?(invoice?'quarantined_mismatch':'unmatched'):input.eventType==='refund.processed'?'refund_processed':input.eventType==='refund.failed'?'refund_failed':input.eventType==='refund.created'?'refund_pending':isRefundEvent?'refund_event':input.status;
   const event={id:input.eventId,eventId:input.eventId,ownerUid:matched?invoice.ownerUid:'',type:input.eventType,provider:'razorpay',orderId:input.orderId||'',paymentId:input.paymentId||'',refundId:input.refundId||'',refundAmountMinor:isRefundEvent?refundAmount:0,invoiceId:resolvedInvoiceId,status:eventStatus,reportedStatus:input.status,amountMinor:amount,currency,timestamp:now,immutable:true,payloadFingerprint};
   const writes:any[]=[{name:nameOf('billingEvents',input.eventId),data:event}];
   if(matched&&!quarantined&&!isRefundEvent){
    // Treat provider events as state-transition signals, not arbitrary status assignments.
    // Capture is the only payment event that establishes paid; authorization/failure may
    // advance only non-terminal invoices. Payment events never undo a paid/refunded state.
    const currentStatus=String(invoice.status||'issued');
    let nextStatus=currentStatus;
    if(input.eventType==='payment.captured'||input.eventType==='order.paid'){
     if(!['partially_refunded','refunded'].includes(currentStatus))nextStatus='paid';
    } else if(input.eventType==='payment.authorized'){
     if(['issued','authorized','payment_failed'].includes(currentStatus))nextStatus='authorized';
    } else if(input.eventType==='payment.failed'){
     if(['issued','authorized','payment_failed'].includes(currentStatus))nextStatus='payment_failed';
    }
    // Unknown/non-payment events are recorded for audit but cannot mutate invoice state.
    if(nextStatus!==currentStatus){
     writes.push({name:nameOf('invoices',invoice.id),data:{...invoice,status:nextStatus,lastPaymentId:input.paymentId||invoice.lastPaymentId,lastProviderEventId:input.eventId,updatedAt:now}});
     if(invoice.campaignId){const charge=await readTx(nameOf('campaignCharges',invoice.id),t);if(charge)writes.push({name:nameOf('campaignCharges',invoice.id),data:{...charge,status:nextStatus,updatedAt:now,lastProviderEventId:input.eventId}});}
    }
   } else if(matched&&!quarantined&&input.eventType==='refund.processed'){
    const totalRefunded=refundedSoFar+refundAmount,nextStatus=totalRefunded===invoice.amountMinor?'refunded':'partially_refunded';
    writes.push({name:nameOf('invoices',invoice.id),data:{...invoice,status:nextStatus,refundedAmountMinor:totalRefunded,lastRefundId:input.refundId,lastProviderEventId:input.eventId,updatedAt:now}});
    if(refundIndexPath)writes.push({name:refundIndexPath,data:{refundId:input.refundId,orderId:input.orderId||'',paymentId:input.paymentId||'',invoiceId:resolvedInvoiceId,refundAmountMinor:refundAmount,createdAt:now}});
    if(invoice.campaignId){const charge=await readTx(nameOf('campaignCharges',invoice.id),t);if(charge)writes.push({name:nameOf('campaignCharges',invoice.id),data:{...charge,status:nextStatus,refundedAmountMinor:totalRefunded,updatedAt:now,lastProviderEventId:input.eventId}});}
   }
   await commit(t,writes);return {replayed:false,quarantined};
  }catch(e){await rollback(t);throw e;}
 }

export async function getAuthorizedAssessmentSubmission(input:{actorUid:string;opportunityId:string}):Promise<{templateId:string;rubricSnapshot:any;responseText:string;submittedAt:string;responseHash:string}>{
 return firebaseIdTokenContext.run('',async()=>{
  const t=await begin();
  try{
   const actor=await readTx(nameOf('users',input.actorUid),t),o=await readTx(nameOf('opportunities',input.opportunityId),t);
   if(!actor||actor.role!=='employer')throw new Error('Only an employer can review candidate assessments');
   await requireVerifiedEmployer(input.actorUid,t);
   if(!o||o.employerId!==input.actorUid||o.stage!=='assessment_completed')throw new Error('Assessment opportunity was not found or is not reviewable');
   const [student,campaign]=await Promise.all([readTx(nameOf('students',o.studentId),t),readTx(nameOf('campaigns',o.campaignId),t)]);
   const consent=student?.campaignConsents?.[o.campaignId];
   if(!student||!campaign||campaign.employerId!==o.employerId||!o.consentedAt||!consent||consent.status!=='approved'||consent.employerId!==o.employerId)throw new Error('Current explicit candidate consent is required to view this assessment');
   const submission=await readTx(nameOf('assessmentSubmissions',hash(`assessment:${o.id}`)),t);
   if(!submission||submission.opportunityId!==o.id||submission.studentId!==o.studentId||submission.employerId!==o.employerId||submission.campaignId!==o.campaignId||submission.responseHash!==o.assessmentEvidenceHash)throw new Error('Authoritative assessment submission was not found');
   await rollback(t);
   return {templateId:String(submission.templateId),rubricSnapshot:submission.rubricSnapshot||null,responseText:String(submission.responseText),submittedAt:String(submission.submittedAt),responseHash:String(submission.responseHash)};
  }catch(error){await rollback(t);throw error;}
 });
}

export async function getAuthorizedMatchInsightContext(input:{actorUid:string;campaignId:string;studentId:string}):Promise<{requirement:Record<string,any>;profile:Record<string,any>}>{
   const t=await begin();
  try{
   const [actor,campaign,student]=await Promise.all([
    readTx(nameOf('users',input.actorUid),t),
    readTx(nameOf('campaigns',input.campaignId),t),
    readTx(nameOf('students',input.studentId),t),
   ]);
   if(!actor||actor.role!=='employer')throw new Error('Only an employer can request candidate match insights'); await requireVerifiedEmployer(input.actorUid,t);
   if(!campaign||campaign.employerId!==input.actorUid)throw new Error('Employer is not authorized for this campaign');
   if(!student)throw new Error('Candidate profile was not found');
   const consent=student.campaignConsents?.[input.campaignId];
   if(!consent||consent.status!=='approved'||consent.employerId!==campaign.employerId)throw new Error('Explicit candidate consent for this campaign is required');
   const source=campaign.requirement||{};
   const requirement:Record<string,any>={};
   for(const key of ['role','vacancies','education','graduationYears','branches','requiredSkills','experienceLevel','locations','salaryMinLPA','salaryMaxLPA','joiningWindow','assessmentRequirements','selectionProcess']){
    if(source[key]!==undefined)requirement[key]=source[key];
   }
   if(!requirement.role)throw new Error('Campaign has no authoritative hiring requirement');
   const profile:Record<string,any>={candidateType:student.candidateType||'unknown'};
   if(consent.academicDataShared){
    profile.program=student.program||'';
    profile.branch=student.branch||'';
    profile.graduationYear=student.graduationYear||0;
    profile.cgpa=student.cgpa||0;
   }
   if(consent.skillBenchmarksShared){
    const evidenceIds=Array.isArray(student.evidenceIds)?student.evidenceIds:[];
    const records=(await Promise.all(evidenceIds.map((id:string)=>readTx(nameOf('careerEvidence',id),t)))).filter(Boolean) as any[];
    profile.verifiedSkills=records.filter((e:any)=>e.status==='verified'&&e.studentId===input.studentId&&e.claimType==='skill'&&(!e.expiresAt||new Date(e.expiresAt).getTime()>Date.now())).map((e:any)=>({claimKey:e.claimKey,claimValue:e.claimValue,sourceType:e.sourceType,reviewedAt:e.reviewedAt,expiresAt:e.expiresAt||null}));
   }
   if(consent.projectReposShared)profile.projects=Array.isArray(student.projects)?student.projects:[];
   if(consent.contactInfoShared)profile.email=student.email||'';
   await rollback(t);
   return {requirement,profile};
  }catch(error){await rollback(t);throw error;}
}

export async function provisionCandidateProjection(input:CandidateProjectionRequest & {firebaseIdToken?:string}):Promise<{projectionId:string;replayed:boolean}>{
 return firebaseIdTokenContext.run('', async()=>{ if(!RE.test(input.requestId))throw new Error('Invalid requestId'); const t=await begin(); try{
  const [actor,campaign,student]=await Promise.all([readTx(nameOf('users',input.actorUid),t),readTx(nameOf('campaigns',input.campaignId),t),readTx(nameOf('students',input.studentId),t)]);
  if(!actor||!campaign||!student)throw new Error('Required recruitment records were not found');
  if(!['employer','institution'].includes(actor.role))throw new Error('Only employers or institutions may provision candidate projections');
  if(actor.role==='employer'){await requireVerifiedEmployer(input.actorUid,t);if(campaign.employerId!==input.actorUid)throw new Error('Employer is not authorized for this campaign');}
  if(actor.role==='institution'){await requireEmpanelledInstitution(input.actorUid,t);}
   if(actor.role==='institution'&&(!Array.isArray(campaign.targetedInstitutionIds)||!campaign.targetedInstitutionIds.includes(input.actorUid)))throw new Error('Institution is not targeted by this campaign');
  if(actor.role==='institution'&&student.institutionId!==input.actorUid)throw new Error('Institution is not authorized for this student');
  const consent=student.campaignConsents?.[input.campaignId]; if(!consent||consent.status!=='approved')throw new Error('Explicit campaign consent is required before projection'); if(consent.employerId!==campaign.employerId)throw new Error('Consent does not match the campaign employer');
  const id=hash(`${campaign.employerId}:${input.campaignId}:${input.studentId}`), pn=nameOf('candidateProfiles',id), an=nameOf('auditEvents',hash(`${input.requestId}:${input.actorUid}:${input.campaignId}:${input.studentId}`));
  const consentScope={academicDataShared:!!consent.academicDataShared,skillBenchmarksShared:!!consent.skillBenchmarksShared,projectReposShared:!!consent.projectReposShared,contactInfoShared:!!consent.contactInfoShared};
  const requestFingerprint=hash(stableJson({actorUid:input.actorUid,campaignId:input.campaignId,studentId:input.studentId,consentScope}));
  const existingAudit=await readTx(an,t);
  if(existingAudit){
   if(existingAudit.actorUid!==input.actorUid||existingAudit.action!=='CANDIDATE_PROJECTION_PROVISIONED'||existingAudit.requestFingerprint!==requestFingerprint){await rollback(t);throw new Error('requestId was already used for a different candidate projection or its original consent scope cannot be verified');}
   const priorProjection=await readTx(pn,t);
   if(!priorProjection||priorProjection.consentUpdatedAt!==consent.updatedAt){await rollback(t);throw new Error('Prior projection audit exists but its materialized projection is missing or stale; reconcile before replaying');}
   await rollback(t);return {projectionId:id,replayed:true};
  }
  const evidenceIds=Array.isArray(student.evidenceIds)?student.evidenceIds:[]; const evidenceRecords=(await Promise.all(evidenceIds.map((eid:string)=>readTx(nameOf('careerEvidence',eid),t)))).filter(Boolean) as any[];
  const verifiedEvidence=evidenceRecords.filter((e:any)=>e.status==='verified' && (!e.expiresAt || new Date(e.expiresAt).getTime()>Date.now()) && e.studentId===input.studentId);
  const projection:any={studentId:input.studentId,employerId:campaign.employerId,campaignId:input.campaignId,role:campaign.requirement?.role||'Hiring Opportunity',name:student.name||'Candidate',institutionId:student.institutionId||'',institutionName:student.institutionName||'',candidateType:student.candidateType||'unknown',consentStatus:'approved',consentUpdatedAt:consent.updatedAt||new Date().toISOString(),projectionVersion:2,updatedAt:new Date().toISOString()};
  if(consent.academicDataShared)Object.assign(projection,{program:student.program||'',branch:student.branch||'',graduationYear:student.graduationYear||0,cgpa:student.cgpa||0});
  if(consent.skillBenchmarksShared){
    const verifiedSkillEvidence=verifiedEvidence.filter((e:any)=>e.claimType==='skill');
    projection.verifiedSkills=verifiedSkillEvidence.map((e:any)=>({claimKey:e.claimKey,claimValue:e.claimValue,evidenceId:e.id,sourceType:e.sourceType,verifiedAt:e.reviewedAt,expiresAt:e.expiresAt||null}));
    projection.verifiedEvidence=verifiedSkillEvidence.map((e:any)=>({id:e.id,claimType:e.claimType,claimKey:e.claimKey,claimValue:e.claimValue,sourceType:e.sourceType,reviewedAt:e.reviewedAt,expiresAt:e.expiresAt||null}));
  }
  if(consent.projectReposShared)projection.projects=Array.isArray(student.projects)?student.projects:[]; if(consent.contactInfoShared)projection.email=student.email||'';
  const audit={eventId:an.split('/').pop(),requestId:input.requestId,requestFingerprint,actorUid:input.actorUid,actorRole:actor.role,subjectStudentId:input.studentId,employerId:campaign.employerId,campaignId:input.campaignId,action:'CANDIDATE_PROJECTION_PROVISIONED',consentScope,projectionId:id,timestamp:new Date().toISOString(),immutable:true};
  // Replace the full projection on every new request so narrowed consent scopes scrub previously shared fields.
  await commit(t,[{name:pn,data:projection},{name:an,data:audit}]); return {projectionId:id,replayed:false};
 }catch(e){await rollback(t);throw e;}});
}

export type RecruitmentTransitionAction='CREATE_REQUIREMENT_CAMPAIGN'|'SEND_CALLS'|'RESPOND_CALL'|'RESOLVE_CALL_COUNTER'|'PUBLISH_ASSESSMENT_CALIBRATION_SESSION'|'RECORD_CALIBRATION_ATTENDANCE'|'REVIEW_CALIBRATION_EXAMPLES'|'REVIEW_ASSESSMENT'|'SUBMIT_ASSESSMENT_SAFEGUARD_REQUEST'|'RESOLVE_ASSESSMENT_APPEAL'|'RESOLVE_ASSESSMENT_ACCOMMODATION'|'RECORD_ASSESSMENT_ACCOMMODATION_FULFILMENT'|'CONFIRM_ASSESSMENT_ACCOMMODATION_FULFILMENT'|'RESOLVE_ASSESSMENT_ACCOMMODATION_DISPUTE'|'ACTIVATE_STUDENTS'|'SUBMIT_CONSENT'|'UPDATE_CONSENT_SCOPE'|'GLOBAL_CONSENT'|'ADVANCE_CANDIDATE_STAGE';
export interface RecruitmentTransitionRequest { actorUid:string; requestId:string; action:RecruitmentTransitionAction; payload:Record<string,any> }
export interface RecruitmentTransitionResult { replayed:boolean; auditEventId:string; ids:string[] }
const auditId=(i:RecruitmentTransitionRequest)=>hash(`${i.requestId}:${i.actorUid}:${i.action}`);
const role=(a:any,roles:string[])=>{if(!roles.includes(a.role))throw new Error(`Role ${a.role||'unknown'} is not authorized for ${roles.join('/')}`)};
const stages=['invited','assessment_pending','assessment_completed','shortlisted','interviewing','offered','accepted','joined','declined','rejected'];
const allowedTransitions:Record<string,string[]>={
 invited:['assessment_pending','declined'],
 assessment_pending:['assessment_completed','declined'],
 assessment_completed:['shortlisted','rejected'],
 shortlisted:['interviewing','rejected'],
 interviewing:['offered','rejected'],
 offered:['accepted','rejected'],
 accepted:['joined','rejected'],
 joined:[],
 declined:[],
 rejected:[],
};
const stageRoles:Record<string,string[]>={
 assessment_pending:['student','employer'],
 assessment_completed:['student'],
 shortlisted:['employer'],
 interviewing:['employer'],
 offered:['employer'],
 accepted:['student'],
 joined:['employer','institution'],
 declined:['student'],
 rejected:['employer'],
};
const counted:Record<string,string>={assessment_completed:'assessmentsCompleted',shortlisted:'shortlisted',interviewing:'interviewed',offered:'offersMade',accepted:'offersAccepted',joined:'joined'};

export async function executeRecruitmentTransition(input:RecruitmentTransitionRequest & {firebaseIdToken?:string}):Promise<RecruitmentTransitionResult>{
 return firebaseIdTokenContext.run('', async()=>{ if(!RE.test(input.requestId))throw new Error('Invalid requestId'); const t=await begin(); try{
  const aid=auditId(input),an=nameOf('auditEvents',aid),requestFingerprint=hash(stableJson({action:input.action,payload:input.payload||{}})),existing=await readTx(an,t);
  if(existing){
   if(existing.actorUid!==input.actorUid||existing.action!==input.action||existing.requestFingerprint!==requestFingerprint){await rollback(t);throw new Error('requestId was already used for a different recruitment transition or its original payload cannot be verified');}
   await rollback(t);return {replayed:true,auditEventId:aid,ids:Array.isArray(existing.ids)?existing.ids:[]};
  }
  const actor=await readTx(nameOf('users',input.actorUid),t); if(!actor)throw new Error('Actor record was not found'); const p=input.payload||{},now=new Date().toISOString(); const writes:any[]=[],ids:string[]=[];
  const read=async(c:string,id:string)=>readTx(nameOf(c,id),t); const must=async(c:string,id:string)=>{const v=await read(c,id);if(!v)throw new Error(`${c}/${id} was not found`);return v;};
   const requireEmployer=async()=>{const e=await read('employers',input.actorUid);if(!e||e.verificationStatus!=='verified')throw new Error('Verified employer authorization is required');return e;};
   const requireInstitution=async()=>{const i=await read('institutions',input.actorUid);if(!i||i.empanelmentStatus!=='empanelled')throw new Error('Empanelled institution authorization is required');return i;};
  switch(input.action){
   case 'CREATE_REQUIREMENT_CAMPAIGN':{
    role(actor,['employer']);
    const employer=await requireEmployer();
    const suppliedRequirement=p.requirement||{},suppliedCampaign=p.campaign||{};
    const requirementId=String(suppliedRequirement.id||''),campaignId=String(suppliedCampaign.id||'');
    if(!RE.test(requirementId)||!RE.test(campaignId)||suppliedCampaign.requirementId!==requirementId)throw new Error('Requirement and campaign identifiers are required and must match');
    const roleTitle=String(suppliedRequirement.role||'').trim(),vacancies=Number(suppliedRequirement.vacancies);
    const salaryMinLPA=Number(suppliedRequirement.salaryMinLPA),salaryMaxLPA=Number(suppliedRequirement.salaryMaxLPA);
    if(!roleTitle||roleTitle.length>200||!Number.isSafeInteger(vacancies)||vacancies<1||vacancies>100000)throw new Error('Hiring role or vacancy quantity is invalid');
    if(!Number.isFinite(salaryMinLPA)||!Number.isFinite(salaryMaxLPA)||salaryMinLPA<0||salaryMaxLPA<salaryMinLPA||!Number.isSafeInteger(Math.round(salaryMaxLPA*10_000_000)))throw new Error('Hiring salary range is invalid');
    const stringList=(value:any,label:string,maxItems:number,maxLength:number)=>{
     if(!Array.isArray(value)||value.length<1||value.length>maxItems)throw new Error(`Invalid ${label} list`);
     const values=value.map((x:any)=>String(x||'').trim());
     if(values.some((x:string)=>!x||x.length>maxLength)||new Set(values.map((x:string)=>x.toLowerCase())).size!==values.length)throw new Error(`Invalid or duplicate ${label} values`);
     return values;
    };
    const education=stringList(suppliedRequirement.education,'education',50,120);
    const branches=stringList(suppliedRequirement.branches,'branch',100,160);
    const requiredSkills=stringList(suppliedRequirement.requiredSkills,'skill',100,160);
    const locations=stringList(suppliedRequirement.locations,'location',50,160);
    const assessmentRequirements=stringList(suppliedRequirement.assessmentRequirements,'assessment requirement',30,300);
    const selectionProcess=stringList(suppliedRequirement.selectionProcess,'selection process',30,300);
    const graduationYears=suppliedRequirement.graduationYears;
    if(!Array.isArray(graduationYears)||graduationYears.length<1||graduationYears.length>20||graduationYears.some((year:any)=>!Number.isInteger(year)||year<2000||year>2100))throw new Error('Graduation year selection is invalid');
    const experienceLevel=String(suppliedRequirement.experienceLevel||'').trim(),joiningWindow=String(suppliedRequirement.joiningWindow||'').trim();
    if(!experienceLevel||experienceLevel.length>200||!joiningWindow||joiningWindow.length>200)throw new Error('Experience level and joining window are required');
    const candidateProfileSummary=String(suppliedRequirement.candidateProfileSummary||'').trim();
    if(candidateProfileSummary.length>4000)throw new Error('Candidate profile summary is too long');
    const employerName=String(employer.name||employer.companyName||input.actorUid);
    const r={id:requirementId,employerId:input.actorUid,employerName,createdAt:now,status:'active',role:roleTitle,vacancies,education,graduationYears:Array.from(new Set(graduationYears)),branches,requiredSkills,experienceLevel,locations,salaryMinLPA,salaryMaxLPA,joiningWindow,assessmentRequirements,selectionProcess,candidateProfileSummary};
    const campaign={id:campaignId,requirementId,title:`${roleTitle} - Campaign ${new Date().getFullYear()}`,requirement:r,employerId:input.actorUid,employerName,createdAt:now,status:'active',funnel:{requiredVacancies:vacancies,institutionsInvited:0,institutionsAccepted:0,studentsInvited:0,applicationsConsented:0,assessmentsCompleted:0,shortlisted:0,interviewed:0,offersMade:0,offersAccepted:0,joined:0},targetedInstitutionIds:[],callsSent:[]};
    if(await read('requirements',requirementId)||await read('campaigns',campaignId))throw new Error('Recruitment identifiers already exist; refusing to overwrite');
    writes.push({name:nameOf('requirements',requirementId),data:r},{name:nameOf('campaigns',campaignId),data:campaign});ids.push(requirementId,campaignId);break;
   }
   case 'SEND_CALLS':{
    role(actor,['employer']);
    const employer=await requireEmployer(),c=await must('campaigns',p.campaignId);
    if(c.employerId!==input.actorUid)throw new Error('Employer is not authorized for this campaign');
    if(!c.requirement?.role||!Number.isSafeInteger(c.requirement?.vacancies)||c.requirement.vacancies<1)throw new Error('Campaign has no valid authoritative hiring requirement');
    const calls=Array.isArray(p.calls)?p.calls:[];if(!calls.length||calls.length>500)throw new Error('A valid call batch is required (maximum 500 institutions)');
    const seen=new Set<string>(),seenInstitutions=new Set<string>(),canonicalCalls:any[]=[];
    for(const call of calls){
     const callId=String(call.id||''),institutionId=String(call.institutionId||''),vacanciesRequested=Number(call.vacanciesRequested);
     if(!RE.test(callId)||call.campaignId!==c.id||call.employerId!==input.actorUid||!institutionId)throw new Error('Call ownership or campaign mismatch');
     if(!Number.isSafeInteger(vacanciesRequested)||vacanciesRequested<1||vacanciesRequested>c.requirement.vacancies)throw new Error('Call vacancy allocation is invalid');
     if(seen.has(callId)||seenInstitutions.has(institutionId)||await read('calls',callId))throw new Error('Duplicate call or institution identifier');
     const institution=await requireEmpanelledInstitution(institutionId,t);
     const canonicalCall={id:callId,campaignId:c.id,employerId:input.actorUid,employerName:String(employer.name||employer.companyName||input.actorUid),institutionId,institutionName:String(institution.name||institution.institutionName||institutionId),role:String(c.requirement.role),vacanciesRequested,salaryLPA:`₹${c.requirement.salaryMinLPA} - ${c.requirement.salaryMaxLPA} LPA`,locations:Array.isArray(c.requirement.locations)?c.requirement.locations:[],joiningWindow:String(c.requirement.joiningWindow||''),deadline:new Date(Date.now()+10*24*60*60*1000).toISOString().slice(0,10),status:'pending',createdAt:now};
     seen.add(callId);seenInstitutions.add(institutionId);canonicalCalls.push(canonicalCall);writes.push({name:nameOf('calls',callId),data:canonicalCall});
    }
    const targeted=Array.from(new Set([...(Array.isArray(c.targetedInstitutionIds)?c.targetedInstitutionIds:[]),...canonicalCalls.map((x:any)=>x.institutionId)]));writes.push({name:nameOf('campaigns',c.id),data:{...c,targetedInstitutionIds:targeted,callsSent:[...(Array.isArray(c.callsSent)?c.callsSent:[]),...canonicalCalls],funnel:{...c.funnel,institutionsInvited:targeted.length}}});ids.push(...canonicalCalls.map((x:any)=>x.id),c.id);break;}
   case 'RESPOND_CALL':{role(actor,['institution']);await requireInstitution();const call=await must('calls',p.callId);if(call.institutionId!==input.actorUid)throw new Error('Institution is not authorized for this call');await requireVerifiedEmployer(String(call.employerId),t);const c=await must('campaigns',call.campaignId);if(c.employerId!==call.employerId)throw new Error('Call employer does not match its campaign');if(call.status!=='pending')throw new Error('Call has already been responded to');if(!['accepted','partial','counter','declined'].includes(p.status))throw new Error('Invalid call status');const offeredCandidatesCount=p.status==='declined'?0:(p.offeredCandidatesCount??Number(call.vacanciesRequested||0)*2);if(!Number.isSafeInteger(offeredCandidatesCount)||offeredCandidatesCount<0||offeredCandidatesCount>100000||(p.status!=='declined'&&offeredCandidatesCount<1))throw new Error('Invalid offered candidate quantity');if(p.status==='counter'&&(!Number.isInteger(p.counterDaysExtension)||p.counterDaysExtension<1||p.counterDaysExtension>365))throw new Error('A valid counter extension is required');if(p.status!=='counter'&&p.counterDaysExtension!==undefined)throw new Error('Counter extension is only valid for a counter response');const responseNotes=String(p.responseNotes||'');if(responseNotes.length>2000)throw new Error('Call response notes are too long');const updated={...call,status:p.status,responseNotes,offeredCandidatesCount,counterDaysExtension:p.counterDaysExtension,respondedAt:now};const f={...c.funnel,institutionsAccepted:Number(c.funnel?.institutionsAccepted||0)+(['accepted','partial'].includes(p.status)?1:0)};writes.push({name:nameOf('calls',call.id),data:updated},{name:nameOf('campaigns',c.id),data:{...c,funnel:f}});ids.push(call.id,c.id);break;}
   case 'RESOLVE_CALL_COUNTER':{
    role(actor,['employer']);await requireEmployer();
    const call=await must('calls',String(p.callId||''));
    if(call.employerId!==input.actorUid)throw new Error('Employer is not authorized for this call');
    const campaign=await must('campaigns',call.campaignId);
    if(campaign.employerId!==input.actorUid||campaign.id!==call.campaignId)throw new Error('Employer is not authorized for this campaign');
    if(call.status!=='counter')throw new Error('Only a pending institution counter can be resolved');
    if(!['accepted','declined'].includes(p.decision))throw new Error('Counter decision must be accepted or declined');
    const accepted=p.decision==='accepted';
    let deadline=String(call.deadline||'');
    if(accepted&&call.counterDaysExtension){
     const base=Date.parse(deadline);
     if(!Number.isFinite(base))throw new Error('Countered call has an invalid deadline');
     deadline=new Date(base+Number(call.counterDaysExtension)*86400000).toISOString().slice(0,10);
    }
    const updated={...call,status:accepted?'accepted':'declined',deadline,counterResolvedAt:now,counterResolvedBy:input.actorUid};
    const funnel={...campaign.funnel,institutionsAccepted:Number(campaign.funnel?.institutionsAccepted||0)+(accepted?1:0)};
    writes.push({name:nameOf('calls',call.id),data:updated},{name:nameOf('campaigns',campaign.id),data:{...campaign,funnel}});
    ids.push(call.id,campaign.id);break;
   }
   case 'ACTIVATE_STUDENTS':{role(actor,['institution']);await requireInstitution();const call=await must('calls',p.callId);if(call.institutionId!==input.actorUid)throw new Error('Institution is not authorized for this call');if(!['accepted','partial'].includes(call.status))throw new Error('Institution must accept or partially accept the employer call before activating students');await requireVerifiedEmployer(String(call.employerId),t);const c=await must('campaigns',call.campaignId);if(c.employerId!==call.employerId)throw new Error('Call employer does not match its campaign');const rawStudentIds=Array.isArray(p.studentIds)?p.studentIds:[];if(!rawStudentIds.length||rawStudentIds.length>1000||rawStudentIds.some((sid:any)=>typeof sid!=='string'||!RE.test(sid)))throw new Error('A valid student activation batch is required (maximum 1,000 valid student identifiers)');const studentIds=Array.from(new Set(rawStudentIds as string[]));const opps:any[]=[];for(const sid of studentIds){const s=await must('students',sid);if(s.institutionId!==input.actorUid)throw new Error('Institution is not authorized for one or more students');const id=String(p.opportunityIds?.[sid]||hash(`${call.id}:${sid}`));if(!RE.test(id))throw new Error('Invalid opportunity identifier');if(await read('opportunities',id))throw new Error('Opportunity already exists; refusing to duplicate');opps.push({id,callId:call.id,campaignId:c.id,employerId:call.employerId,employerName:call.employerName,role:call.role,salaryLPA:c.requirement?.salaryMinLPA||0,locations:call.locations,joiningWindow:call.joiningWindow,studentId:sid,studentName:s.name||'Student',institutionId:call.institutionId,institutionName:call.institutionName,matchScore:0,matchBreakdown:{skillMatchScore:0,academicMatchScore:0,preferenceMatchScore:0,aiRationale:'Candidate activated through institutional workflow; human evaluation required.'},stage:'invited',invitedAt:now,stageUpdatedAt:now});}for(const o of opps)writes.push({name:nameOf('opportunities',o.id),data:o});const campaignUpdate={...c};delete campaignUpdate.candidateOpportunities;writes.push({name:nameOf('campaigns',c.id),data:{...campaignUpdate,funnel:{...c.funnel,studentsInvited:Number(c.funnel?.studentsInvited||0)+opps.length}}});ids.push(...opps.map(o=>o.id),c.id);break;}
   case 'SUBMIT_CONSENT':{role(actor,['student']);if(typeof p.consented!=='boolean')throw new Error('Consent decision must be an explicit boolean');const o=await must('opportunities',p.opportunityId);if(o.studentId!==input.actorUid)throw new Error('Student is not authorized for this opportunity');const c=await must('campaigns',o.campaignId);if(c.employerId!==o.employerId)throw new Error('Opportunity employer does not match its campaign');const student=await must('students',input.actorUid);const yes=Boolean(p.consented),next=yes?'assessment_pending':'declined';if(!['invited','declined','assessment_pending'].includes(o.stage))throw new Error('Opportunity is not in a consentable state');const f={...c.funnel};if(yes&&o.stage!=='assessment_pending')f.applicationsConsented=Number(f.applicationsConsented||0)+1;if(!yes&&o.stage==='assessment_pending')f.applicationsConsented=Math.max(0,Number(f.applicationsConsented||0)-1);const campaignConsents={...(student.campaignConsents||{})};const prior=campaignConsents[o.campaignId]||{};campaignConsents[o.campaignId]={...prior,campaignId:o.campaignId,employerId:o.employerId,status:yes?'approved':'denied',academicDataShared:yes?Boolean(prior.academicDataShared):false,skillBenchmarksShared:yes?Boolean(prior.skillBenchmarksShared):false,projectReposShared:yes?Boolean(prior.projectReposShared):false,contactInfoShared:yes?Boolean(prior.contactInfoShared):false,updatedAt:now};writes.push({name:nameOf('students',input.actorUid),data:{...student,campaignConsents}},{name:nameOf('opportunities',o.id),data:{...o,stage:next,consentedAt:yes?now:undefined,stageUpdatedAt:now}},{name:nameOf('campaigns',c.id),data:{...c,funnel:f}});ids.push(input.actorUid,o.id,c.id);break;}
   case 'UPDATE_CONSENT_SCOPE':{role(actor,['student']);if(typeof p.value!=='boolean')throw new Error('Consent scope value must be an explicit boolean');const s=await must('students',input.actorUid),cid=String(p.campaignId),cons={...(s.campaignConsents||{})},cur=cons[cid];if(!cur||cur.status!=='approved')throw new Error('Approved campaign consent is required before changing scope');if(!['academicDataShared','skillBenchmarksShared','projectReposShared','contactInfoShared'].includes(p.scopeKey))throw new Error('Invalid consent scope');cons[cid]={...cur,[p.scopeKey]:Boolean(p.value),updatedAt:now};writes.push({name:nameOf('students',input.actorUid),data:{...s,campaignConsents:cons}});ids.push(input.actorUid,cid);break;}
   case 'GLOBAL_CONSENT':{role(actor,['student']);if(typeof p.approved!=='boolean')throw new Error('Consent decision must be an explicit boolean');const s=await must('students',input.actorUid);const idsRequested=Array.isArray(p.campaignIds)?p.campaignIds:Array.isArray(p.campaigns)?p.campaigns.map((c:any)=>c?.id):[];const unique=Array.from(new Set(idsRequested.filter((x:any)=>typeof x==='string'&&x.length>0))) as string[];if(!unique.length)throw new Error('At least one campaign is required');const cons={...(s.campaignConsents||{})};for(const cid of unique){const c=await must('campaigns',cid);const eligible=Array.isArray(c.targetedInstitutionIds)&&s.institutionId&&c.targetedInstitutionIds.includes(s.institutionId);if(!eligible)throw new Error('Student is not eligible for one or more requested campaigns');cons[cid]={campaignId:cid,employerId:c.employerId,employerName:c.employerName,role:c.requirement?.role||'Hiring Opportunity',salaryLPA:`₹${c.requirement?.salaryMinLPA||0} - ${c.requirement?.salaryMaxLPA||0} LPA`,status:p.approved?'approved':'denied',academicDataShared:Boolean(p.approved),skillBenchmarksShared:Boolean(p.approved),projectReposShared:Boolean(p.approved),contactInfoShared:Boolean(p.approved),updatedAt:now,...(p.approved?{}:{reasonForDenial:'Student engaged Global Privacy Lock.'})};}writes.push({name:nameOf('students',input.actorUid),data:{...s,campaignConsents:cons}});ids.push(input.actorUid,...unique);break;}
   case 'PUBLISH_ASSESSMENT_CALIBRATION_SESSION':{
    role(actor,['super_admin']);
    const sessionId=String(p.sessionId||''),templateId=String(p.templateId||''),version=String(p.rubricVersion||'');
    const exampleRefs=Array.isArray(p.sharedExampleRefs)?p.sharedExampleRefs:[];
    const participantUids=Array.isArray(p.participantUids)?Array.from(new Set(p.participantUids.filter((uid:any)=>typeof uid==='string'))) as string[]:[];
    if(!RE.test(sessionId)||!templateId||!version||exampleRefs.length<1||exampleRefs.length>20||exampleRefs.some((ref:any)=>typeof ref!=='string'||ref.trim().length<8||ref.length>256)||new Set(exampleRefs).size!==exampleRefs.length||!participantUids.length||participantUids.length>50)throw new Error('Calibration publication requires a valid session ID, rubric version, shared example references and 1–50 participants');
    const rubric=getAssessmentRubric(templateId);
    if(rubric.version!==version)throw new Error('Calibration session rubric version does not match the published rubric');
    const sessionPath=nameOf('assessmentCalibrationSessions',sessionId);
    if(await readTx(sessionPath,t))throw new Error('Calibration session ID already exists and is immutable');
    for(const uid of participantUids){const participant=await must('users',uid);if(participant.role!=='employer')throw new Error('Calibration participants must be employer reviewers');await requireVerifiedEmployer(uid,t);}
    const session={id:sessionId,templateId,rubricVersion:version,sharedExampleRefs:exampleRefs.map((ref:any)=>String(ref).trim()),participantUids,facilitatorUid:input.actorUid,status:'published',publishedAt:now,immutable:true};
    writes.push({name:sessionPath,data:session});ids.push(sessionId);break;
   }
   case 'RECORD_CALIBRATION_ATTENDANCE':{
    role(actor,['employer']);await requireEmployer();
    const sessionId=String(p.sessionId||'').trim();
    if(!RE.test(sessionId))throw new Error('A valid calibration session ID is required');
    const session=await must('assessmentCalibrationSessions',sessionId);
    if(session.status!=='published'||!Array.isArray(session.participantUids)||!session.participantUids.includes(input.actorUid))throw new Error('Only a listed participant may attest attendance for a published calibration session');
    const attendanceId=hash(`calibration-attendance:${sessionId}:${input.actorUid}`);
    const attendancePath=nameOf('assessmentCalibrationAttendance',attendanceId);
    if(await readTx(attendancePath,t))throw new Error('Calibration attendance attestation already exists and is immutable');
    writes.push({name:attendancePath,data:{id:attendanceId,sessionId,participantUid:input.actorUid,attestedAt:now,attestationType:'participant_self_attestation',immutable:true}});
    ids.push(attendanceId,sessionId);break;
   }
   case 'REVIEW_CALIBRATION_EXAMPLES':{
    role(actor,['super_admin']);
    const sessionId=String(p.sessionId||'').trim(),reviews=Array.isArray(p.exampleReviews)?p.exampleReviews:[];
    if(!RE.test(sessionId))throw new Error('A valid calibration session ID is required');
    const session=await must('assessmentCalibrationSessions',sessionId);
    if(session.status!=='published'||!session.facilitatorUid||session.facilitatorUid===input.actorUid||!Array.isArray(session.sharedExampleRefs)||new Set(session.sharedExampleRefs).size!==session.sharedExampleRefs.length||reviews.length!==session.sharedExampleRefs.length||new Set(reviews.map((item:any)=>item?.exampleRef)).size!==reviews.length)throw new Error('Calibration example review requires a distinct reviewer who is not the session facilitator and the exact complete reference set');
    const normalized=session.sharedExampleRefs.map((ref:string)=>{
      const item=reviews.find((entry:any)=>entry?.exampleRef===ref),decision=String(item?.decision||''),notes=String(item?.notes||'').trim();
      if(!['accepted','rework_required'].includes(decision)||notes.length<20||notes.length>1000)throw new Error('Each shared example requires an accepted/rework decision and 20–1,000 characters of review notes');
      return {exampleRef:ref,decision,notes};
    });
    const reviewPath=nameOf('assessmentCalibrationExampleReviews',sessionId);
    if(await readTx(reviewPath,t))throw new Error('Calibration example quality review is immutable once recorded');
    const overall=normalized.every(item=>item.decision==='accepted')?'approved':'rework_required';
    writes.push({name:reviewPath,data:{id:sessionId,sessionId,reviewedBy:input.actorUid,reviewedAt:now,templateId:session.templateId,rubricVersion:session.rubricVersion,overallStatus:overall,exampleReviews:normalized,immutable:true}});
    ids.push(sessionId);break;
   }
   case 'REVIEW_ASSESSMENT':{
    role(actor,['employer']);await requireEmployer();
    const o=await must('opportunities',String(p.opportunityId||''));
    if(o.employerId!==input.actorUid)throw new Error('Employer is not authorized for this opportunity');
    if(o.stage!=='assessment_completed'||!o.assessmentEvidenceHash)throw new Error('A submitted assessment is required before review');
    const student=await must('students',o.studentId),campaign=await must('campaigns',o.campaignId),consent=student.campaignConsents?.[o.campaignId];
    if(campaign.employerId!==o.employerId)throw new Error('Opportunity employer does not match its campaign');
    if(!o.consentedAt||!consent||consent.status!=='approved'||consent.employerId!==o.employerId)throw new Error('Current explicit candidate consent is required for assessment review');
    const submissionId=hash(`assessment:${o.id}`),submissionPath=nameOf('assessmentSubmissions',submissionId),submission=await readTx(submissionPath,t);
    if(!submission||submission.opportunityId!==o.id||submission.studentId!==o.studentId||submission.employerId!==o.employerId||submission.campaignId!==o.campaignId||submission.responseHash!==o.assessmentEvidenceHash||submission.status!=='pending_human_review')throw new Error('The authoritative assessment submission is missing, stale, or already reviewed');
    const decision=String(p.decision||''),notes=String(p.notes||'').trim();
    const conflictDeclaration=String(p.conflictDeclaration||'').trim();
    const calibrationAcknowledged=p.calibrationAcknowledged===true;
    const calibrationSessionId=String(p.calibrationSessionId||'').trim();
    if(conflictDeclaration!=='none')throw new Error('Reviewer must declare no conflict of interest; conflicted reviewers must not assess this candidate');
    if(!calibrationAcknowledged||!RE.test(calibrationSessionId))throw new Error('Reviewer calibration acknowledgement and a valid published calibration session are required');
    const calibrationSession=await must('assessmentCalibrationSessions',calibrationSessionId);
    const rubric=submission.rubricSnapshot;
    if(calibrationSession.status!=='published'||calibrationSession.templateId!==submission.templateId||calibrationSession.rubricVersion!==rubric?.version||!Array.isArray(calibrationSession.participantUids)||!calibrationSession.participantUids.includes(input.actorUid))throw new Error('Reviewer is not an authorized participant in a published calibration session for this exact rubric version');
    const attendanceId=hash(`calibration-attendance:${calibrationSessionId}:${input.actorUid}`);
    const attendance=await must('assessmentCalibrationAttendance',attendanceId);
    if(attendance.participantUid!==input.actorUid||attendance.sessionId!==calibrationSessionId||attendance.attestationType!=='participant_self_attestation')throw new Error('Reviewer attendance attestation is missing or invalid');
    const exampleReview=await must('assessmentCalibrationExampleReviews',calibrationSessionId);
    if(exampleReview.overallStatus!=='approved'||exampleReview.templateId!==submission.templateId||exampleReview.rubricVersion!==rubric?.version)throw new Error('Calibration shared examples have not passed quality review for this exact rubric version');
    const suppliedScores=Array.isArray(p.criterionScores)?p.criterionScores:[];
    if(!rubric||!Array.isArray(rubric.criteria)||!rubric.criteria.length||!['pass','fail'].includes(decision)||notes.length<10||notes.length>2000)throw new Error('Assessment review requires a published rubric, pass/fail decision, and meaningful review notes');
    if(suppliedScores.length!==rubric.criteria.length)throw new Error('Every published assessment criterion must receive an anchored score and evidence note');
    const normalizedScores=rubric.criteria.map((criterion:any)=>{
      const entry=suppliedScores.find((candidate:any)=>candidate?.criterionId===criterion.id);
      const score=Number(entry?.score),evidenceNotes=String(entry?.evidenceNotes||'').trim();
      if(!Number.isInteger(score)||score<1||score>5||typeof criterion.anchors?.[score as 1|2|3|4|5]!=='string'||criterion.anchors[score as 1|2|3|4|5].trim().length<20||evidenceNotes.length<10||evidenceNotes.length>1000)throw new Error('Each assessment criterion requires a score with a published five-level anchor and at least 10 characters of evidence notes');
      return {criterionId:criterion.id,score,evidenceNotes,weight:criterion.weight};
    });
    const weightTotal=normalizedScores.reduce((sum:number,entry:any)=>sum+Number(entry.weight||0),0);
    if(weightTotal!==100)throw new Error('Published assessment criterion weights must total 100');
    const score=Math.round(normalizedScores.reduce((sum:number,entry:any)=>sum+(entry.score/5)*entry.weight,0));
    writes.push({name:nameOf('opportunities',o.id),data:{...o,assessmentScore:score,assessmentStatus:'reviewed',assessmentReviewDecision:decision,assessmentReviewNotes:notes,assessmentCriterionScores:normalizedScores,assessmentReviewerConflictDeclaration:{status:'none',declaredAt:now,reviewerUid:input.actorUid},assessmentReviewerCalibration:{sessionId:calibrationSessionId,acknowledged:true,acknowledgedAt:now,reviewerUid:input.actorUid,evidenceStatus:'published_session_participation'},assessmentReviewedAt:now,assessmentReviewedBy:input.actorUid}});
    writes.push({name:submissionPath,data:{...submission,status:'reviewed',score,decision,reviewNotes:notes,criterionScores:normalizedScores,reviewerConflictDeclaration:{status:'none',declaredAt:now,reviewerUid:input.actorUid},reviewerCalibration:{sessionId:calibrationSessionId,acknowledged:true,acknowledgedAt:now,reviewerUid:input.actorUid,evidenceStatus:'published_session_participation'},reviewedAt:now,reviewedBy:input.actorUid}});
    ids.push(o.id,submissionId);break;
   }
   case 'SUBMIT_ASSESSMENT_SAFEGUARD_REQUEST':{
    role(actor,['student']);
    const opportunityId=String(p.opportunityId||''),requestType=String(p.requestType||''),category=String(p.category||''),details=String(p.details||'').trim();
    const o=await must('opportunities',opportunityId);
    if(o.studentId!==input.actorUid)throw new Error('Student is not authorized for this assessment safeguard request');
    if(!['accommodation','appeal'].includes(requestType))throw new Error('Unsupported assessment safeguard request type');
    if(!['accessibility','format_or_assistive_technology','time_or_scheduling','technical_failure','misattribution','rubric_or_scoring','process_irregularity','other'].includes(category))throw new Error('Unsupported assessment safeguard category');
    if(details.length<20||details.length>1500)throw new Error('Provide 20 to 1,500 characters describing the requested process support');
    if(requestType==='accommodation'&&o.stage!=='assessment_pending')throw new Error('Accommodation requests must be submitted before assessment completion');
    if(requestType==='appeal'&&(o.stage!=='assessment_completed'||o.assessmentStatus!=='reviewed'))throw new Error('An appeal is available only after a human assessment review');
    if(requestType==='accommodation'&&o.assessmentAccommodationStatus==='submitted')throw new Error('An accommodation request is already awaiting handling');
    if(requestType==='appeal'&&o.assessmentAppealStatus)throw new Error('An assessment appeal has already been submitted or resolved');
    const caseId=hash(`assessment-safeguard:${o.id}:${input.actorUid}:${requestType}:${input.requestId}`);
    const casePath=nameOf('assessmentSafeguardCases',caseId);
    if(await readTx(casePath,t))throw new Error('An assessment safeguard request already exists for this request identifier');
    const safeguardCase={id:caseId,opportunityId:o.id,studentId:input.actorUid,employerId:o.employerId,campaignId:o.campaignId,requestType,category,details,status:'submitted',submittedAt:now,immutable:true,...(requestType==='appeal'?{originalDecision:o.assessmentReviewDecision,originalReviewerUid:o.assessmentReviewedBy,originalReviewedAt:o.assessmentReviewedAt,originalRubricVersion:o.assessmentRubricVersion}:{})};
    const updated={...o,...(requestType==='appeal'?{assessmentAppealStatus:'submitted',assessmentAppealCaseId:caseId}:{assessmentAccommodationStatus:'submitted',assessmentAccommodationCaseId:caseId})};
    writes.push({name:casePath,data:safeguardCase},{name:nameOf('opportunities',o.id),data:updated});
    ids.push(caseId,o.id);break;
   }
   case 'RESOLVE_ASSESSMENT_ACCOMMODATION':{
    role(actor,['super_admin']);
    const caseId=String(p.caseId||''),outcome=String(p.outcome||''),rationale=String(p.rationale||'').trim();
    if(!RE.test(caseId))throw new Error('A valid accommodation case identifier is required');
    const casePath=nameOf('assessmentSafeguardCases',caseId),request=await must('assessmentSafeguardCases',caseId);
    if(request.requestType!=='accommodation'||request.status!=='submitted')throw new Error('A submitted accommodation request is required');
    if(!['approved', 'alternative_offered', 'not_supported'].includes(outcome)||rationale.length<20||rationale.length>1500)throw new Error('Accommodation handling requires a supported outcome and 20 to 1,500 characters of rationale');
    const o=await must('opportunities',request.opportunityId);
    if(o.studentId!==request.studentId||o.employerId!==request.employerId||o.assessmentAccommodationCaseId!==caseId)throw new Error('Accommodation request no longer matches its original opportunity');
    const resolved={...request,status:'resolved',outcome,rationale,resolvedAt:now,resolvedBy:input.actorUid};
    const candidateReceipt={id:caseId,caseId,opportunityId:o.id,studentId:request.studentId,requestType:'accommodation',outcome,rationale,resolvedAt:now};
    writes.push({name:casePath,data:resolved},{name:nameOf('opportunities',o.id),data:{...o,assessmentAccommodationStatus:'resolved',assessmentAccommodationOutcome:outcome,assessmentAccommodationResolvedAt:now}},{name:nameOf('assessmentSafeguardCandidateReceipts',caseId),data:candidateReceipt});
    ids.push(caseId,o.id);break;
   }
   case 'RECORD_ASSESSMENT_ACCOMMODATION_FULFILMENT':{
    role(actor,['employer']);await requireEmployer();
    const caseId=String(p.caseId||''),details=String(p.fulfilmentDetails||'').trim(),evidenceRef=String(p.evidenceRef||'').trim();
    if(!RE.test(caseId)||details.length<20||details.length>1000||evidenceRef.length>256)throw new Error('Accommodation fulfilment requires a valid case ID, 20–1,000 characters of delivery details, and an optional evidence reference');
    const request=await must('assessmentSafeguardCases',caseId);
    if(request.requestType!=='accommodation'||request.status!=='resolved'||!['approved','alternative_offered'].includes(request.outcome))throw new Error('Only an approved or alternative-offered accommodation case may receive a fulfilment report');
    if(request.employerId!==input.actorUid)throw new Error('Employer is not authorized for this accommodation case');
    if(request.fulfilment)throw new Error('Accommodation fulfilment has already been reported; use the candidate confirmation or escalation process');
    const o=await must('opportunities',request.opportunityId);
    if(o.studentId!==request.studentId||o.employerId!==input.actorUid||o.assessmentAccommodationCaseId!==caseId)throw new Error('Accommodation case no longer matches the employer opportunity');
    const fulfilment={status:'reported',employerUid:input.actorUid,details,evidenceRef:evidenceRef||null,reportedAt:now,attestationType:'employer_delivery_attestation'};
    writes.push({name:nameOf('assessmentSafeguardCases',caseId),data:{...request,fulfilment}},{name:nameOf('assessmentSafeguardCandidateReceipts',caseId),data:{id:caseId,caseId,opportunityId:o.id,studentId:request.studentId,requestType:'accommodation',outcome:request.outcome,rationale:request.rationale,resolvedAt:request.resolvedAt,fulfilment}});
    ids.push(caseId,o.id);break;
   }
   case 'CONFIRM_ASSESSMENT_ACCOMMODATION_FULFILMENT':{
    role(actor,['student']);
    const caseId=String(p.caseId||''),confirmed=p.confirmed===true,notes=String(p.notes||'').trim();
    if(!RE.test(caseId)||notes.length>1000)throw new Error('A valid case ID and at most 1,000 characters of candidate feedback are required');
    const request=await must('assessmentSafeguardCases',caseId);
    if(request.requestType!=='accommodation'||request.status!=='resolved'||request.studentId!==input.actorUid||!request.fulfilment||request.fulfilment.status!=='reported')throw new Error('A reported accommodation fulfilment for this candidate is required');
    const o=await must('opportunities',request.opportunityId);
    if(o.studentId!==input.actorUid||o.assessmentAccommodationCaseId!==caseId)throw new Error('Accommodation fulfilment no longer matches the candidate opportunity');
    const fulfilment={...request.fulfilment,status:confirmed?'candidate_confirmed':'candidate_disputed',candidateUid:input.actorUid,candidateResponse:confirmed?'confirmed':'not_confirmed',candidateNotes:notes,respondedAt:now};
    writes.push({name:nameOf('assessmentSafeguardCases',caseId),data:{...request,fulfilment}},{name:nameOf('assessmentSafeguardCandidateReceipts',caseId),data:{id:caseId,caseId,opportunityId:o.id,studentId:request.studentId,requestType:'accommodation',outcome:request.outcome,rationale:request.rationale,resolvedAt:request.resolvedAt,fulfilment}});
    ids.push(caseId,o.id);break;
   }
   case 'RESOLVE_ASSESSMENT_ACCOMMODATION_DISPUTE':{
    role(actor,['super_admin']);
    const caseId=String(p.caseId||''),outcome=String(p.outcome||''),rationale=String(p.rationale||'').trim();
    if(!RE.test(caseId)||!['delivery_confirmed','remediation_required'].includes(outcome)||rationale.length<30||rationale.length>2000)throw new Error('Accommodation dispute adjudication requires a valid case, supported outcome, and 30–2,000 characters of rationale');
    const request=await must('assessmentSafeguardCases',caseId);
    if(request.requestType!=='accommodation'||request.status!=='resolved'||request.outcome==='not_supported'||!request.fulfilment||request.fulfilment.status!=='candidate_disputed')throw new Error('A candidate-disputed fulfilment for an approved accommodation case is required');
    if(request.fulfilment.disputeResolution)throw new Error('Accommodation fulfilment dispute has already been adjudicated');
    if(request.employerId===input.actorUid||request.studentId===input.actorUid||request.fulfilment.employerUid===input.actorUid||request.fulfilment.candidateUid===input.actorUid||(typeof request.originalReviewerUid==='string'&&request.originalReviewerUid===input.actorUid))throw new Error('The employer, candidate, and original assessment reviewer cannot adjudicate their own accommodation fulfilment dispute');
    const o=await must('opportunities',request.opportunityId);
    if(o.studentId!==request.studentId||o.employerId!==request.employerId||o.assessmentAccommodationCaseId!==caseId)throw new Error('Accommodation dispute no longer matches its original opportunity');
    const disputeResolution={outcome,rationale,adjudicatorUid:input.actorUid,adjudicatedAt:now,independentReview:true};
    const fulfilment={...request.fulfilment,disputeResolution};
    writes.push({name:nameOf('assessmentSafeguardCases',caseId),data:{...request,fulfilment}},{name:nameOf('assessmentSafeguardCandidateReceipts',caseId),data:{id:caseId,caseId,opportunityId:o.id,studentId:request.studentId,requestType:'accommodation',outcome:request.outcome,rationale:request.rationale,resolvedAt:request.resolvedAt,fulfilment}});
    ids.push(caseId,o.id);break;
   }
   case 'RESOLVE_ASSESSMENT_APPEAL':{
    role(actor,['super_admin']);
    const caseId=String(p.caseId||''),outcome=String(p.outcome||''),rationale=String(p.rationale||'').trim();
    if(!RE.test(caseId))throw new Error('A valid assessment appeal case identifier is required');
    const casePath=nameOf('assessmentSafeguardCases',caseId),appeal=await must('assessmentSafeguardCases',caseId);
    if(appeal.requestType!=='appeal'||appeal.status!=='submitted')throw new Error('A submitted assessment appeal is required');
    if(typeof appeal.originalReviewerUid!=='string'||!appeal.originalReviewerUid)throw new Error('The original assessment reviewer identity is missing; independent adjudication cannot be established');
    if(appeal.originalReviewerUid===input.actorUid)throw new Error('The original assessment reviewer cannot adjudicate this appeal');
    if(!['upheld','process_remediation_required','reassessment_offered'].includes(outcome)||rationale.length<30||rationale.length>2000)throw new Error('Independent appeal adjudication requires a supported outcome and 30 to 2,000 characters of rationale');
    const o=await must('opportunities',appeal.opportunityId);
    if(o.studentId!==appeal.studentId||o.employerId!==appeal.employerId||o.assessmentAppealCaseId!==caseId)throw new Error('Appeal no longer matches its original assessment opportunity');
    const resolved={...appeal,status:'resolved',outcome,rationale,resolvedAt:now,adjudicatorUid:input.actorUid,independentOfOriginalReviewer:true};
    const candidateReceipt={id:caseId,caseId,opportunityId:o.id,studentId:appeal.studentId,requestType:'appeal',outcome,rationale,resolvedAt:now};
    writes.push({name:casePath,data:resolved},{name:nameOf('opportunities',o.id),data:{...o,assessmentAppealStatus:'resolved',assessmentAppealOutcome:outcome,assessmentAppealResolvedAt:now,assessmentAppealAdjudicatorUid:input.actorUid}},{name:nameOf('assessmentSafeguardCandidateReceipts',caseId),data:candidateReceipt});
    ids.push(caseId,o.id);break;
   }
   case 'ADVANCE_CANDIDATE_STAGE':{
 const o=await must('opportunities',p.opportunityId);
 role(actor,['employer','institution','student']); if(actor.role==='employer')await requireEmployer(); if(actor.role==='institution')await requireInstitution();
 if(actor.role==='employer'&&o.employerId!==input.actorUid)throw new Error('Employer is not authorized for this opportunity');
 if(actor.role==='institution'&&o.institutionId!==input.actorUid)throw new Error('Institution is not authorized for this opportunity');
 if(actor.role==='student'&&o.studentId!==input.actorUid)throw new Error('Student is not authorized for this opportunity');
 const next=String(p.nextStage);
 if(!stages.includes(next))throw new Error('Invalid recruitment stage');
 if(!(allowedTransitions[o.stage]||[]).includes(next))throw new Error(`Invalid transition from ${o.stage} to ${next}`);
 if(next==='shortlisted'&&(o.assessmentStatus!=='reviewed'||o.assessmentReviewDecision!=='pass'))throw new Error('Employer assessment review with a passing decision is required before shortlisting');
 if(actor.role==='employer'||(actor.role==='institution'&&next==='joined')){const student=await must('students',o.studentId);const consent=student.campaignConsents?.[o.campaignId];if(!o.consentedAt||!consent||consent.status!=='approved'||consent.employerId!==o.employerId)throw new Error('Current explicit candidate consent is required for this recruitment action');}
 if(!(stageRoles[next]||[]).includes(actor.role))throw new Error(`Role ${actor.role} cannot advance to ${next}`);
 if(next==='assessment_completed'&&actor.role!=='student')throw new Error('Only the student may submit assessment evidence');
 if(next==='assessment_completed'){const student=await must('students',o.studentId),consent=student.campaignConsents?.[o.campaignId];if(!o.consentedAt||!consent||consent.status!=='approved'||consent.employerId!==o.employerId)throw new Error('Current explicit candidate consent is required to submit this assessment');}
 const assessmentResponse=next==='assessment_completed'?String(p.meta?.assessmentResponse||'').trim():'';if(next==='assessment_completed'&&(assessmentResponse.length<80||assessmentResponse.length>20000))throw new Error('Assessment response must be between 80 and 20,000 characters');const assessmentTemplateId=String(p.meta?.assessmentTemplateId||'').trim();if(next==='assessment_completed'&&(!assessmentTemplateId||assessmentTemplateId.length>120))throw new Error('A valid assessment template identifier is required');const assessmentRubric=next==='assessment_completed'?getAssessmentRubric(assessmentTemplateId):null;
 if(next==='offered'&&actor.role!=='employer')throw new Error('Only the employer may issue an offer');
 if(next==='offered'&&(!p.meta?.offer || typeof p.meta.offer.salaryLPA!=='number' || !Number.isFinite(p.meta.offer.salaryLPA) || p.meta.offer.salaryLPA<0 || !Number.isSafeInteger(Math.round(p.meta.offer.salaryLPA*10_000_000))))throw new Error('Offer terms must include a valid INR LPA amount within safe integer minor-unit precision');
 const c=await must('campaigns',o.campaignId);if(c.employerId!==o.employerId)throw new Error('Opportunity employer does not match its campaign');const f={...c.funnel},old=o.stage;
 if(counted[next]&&old!==next){
   const markers={...(o.funnelCountedStages||{})};
   if(!markers[next]){f[counted[next]]=Number(f[counted[next]]||0)+1;markers[next]=true;}
 }
 const offerRecordId=next==='offered'?hash(`offer:${o.id}:${input.requestId}`):undefined;
 const offerRecord=next==='offered'?{id:offerRecordId,opportunityId:o.id,campaignId:o.campaignId,employerId:o.employerId,studentId:o.studentId,institutionId:o.institutionId,role:o.role,salaryLPA:Number(p.meta.offer.salaryLPA),currency:'INR',joiningWindow:o.joiningWindow,terms:String(p.meta.offer.terms||'Standard employer offer terms; subject to candidate acceptance.'),offerLetterUrl:p.meta.offer.offerLetterUrl?String(p.meta.offer.offerLetterUrl):'',status:'issued',issuedAt:now,issuedBy:input.actorUid}:undefined;
 let acceptedOffer:any=null;
 if(next==='accepted'){
   if(!o.offerRecordId)throw new Error('A recorded employer offer is required before acceptance');
   acceptedOffer=await must('offers',String(o.offerRecordId));
   if(acceptedOffer.opportunityId!==o.id||acceptedOffer.employerId!==o.employerId||acceptedOffer.studentId!==o.studentId||acceptedOffer.status!=='issued')throw new Error('The recorded offer is not eligible for acceptance');
 }
 let joinedOffer:any=null;
 if(next==='joined'){
   if(!o.offerRecordId)throw new Error('A recorded accepted offer is required before confirming a join');
   joinedOffer=await must('offers',String(o.offerRecordId));
   if(joinedOffer.opportunityId!==o.id||joinedOffer.employerId!==o.employerId||joinedOffer.studentId!==o.studentId||joinedOffer.status!=='accepted')throw new Error('A matching accepted offer is required before confirming a join');
   if(!Number.isFinite(Number(joinedOffer.salaryLPA))||Number(joinedOffer.salaryLPA)<0)throw new Error('Accepted offer compensation is invalid');
 }
 const updated={...o,stage:next,assessmentScore:next==='assessment_completed'?null:o.assessmentScore,assessmentStatus:next==='assessment_completed'?'pending_human_review':o.assessmentStatus,assessmentEvidenceHash:next==='assessment_completed'?hash(assessmentResponse):o.assessmentEvidenceHash,assessmentTemplateId:next==='assessment_completed'?assessmentTemplateId:o.assessmentTemplateId,assessmentRubricVersion:next==='assessment_completed'?assessmentRubric?.version:o.assessmentRubricVersion,assessmentSubmittedAt:next==='assessment_completed'?now:o.assessmentSubmittedAt,interviewFeedback:p.meta?.interviewFeedback??o.interviewFeedback,offerLetterUrl:p.meta?.offer?.offerLetterUrl?String(p.meta.offer.offerLetterUrl):o.offerLetterUrl,offerRecordId:offerRecordId||o.offerRecordId,stageUpdatedAt:now,funnelCountedStages:{...(o.funnelCountedStages||{}),...(old!==next&&counted[next]?{[next]:true}:{})}};
 writes.push({name:nameOf('opportunities',o.id),data:updated},{name:nameOf('campaigns',c.id),data:{...c,funnel:f}});
 if(offerRecord)writes.push({name:nameOf('offers',offerRecord.id),data:offerRecord});
 if(next==='assessment_completed'){
   const submissionId=hash(`assessment:${o.id}`),submissionPath=nameOf('assessmentSubmissions',submissionId);
   if(await read('assessmentSubmissions',submissionId))throw new Error('An assessment submission already exists for this opportunity');
   writes.push({name:submissionPath,data:{id:submissionId,opportunityId:o.id,studentId:o.studentId,employerId:o.employerId,campaignId:o.campaignId,templateId:assessmentTemplateId,rubricSnapshot:assessmentRubric,responseText:assessmentResponse,responseHash:hash(assessmentResponse),submittedAt:now,status:'pending_human_review'}});
 }

 if(acceptedOffer)writes.push({name:nameOf('offers',acceptedOffer.id),data:{...acceptedOffer,status:'accepted',acceptedAt:now,acceptedBy:input.actorUid}});
 if(next==='joined'){
   const s=await must('students',o.studentId);
   const compensationLpa=Number(joinedOffer.salaryLPA);
   const firstYearCompensationMinor=Math.round(compensationLpa*10_000_000);
   if(!Number.isSafeInteger(firstYearCompensationMinor)||firstYearCompensationMinor<0)throw new Error('Accepted offer compensation exceeds safe INR minor-unit precision');
   const feeRateBps=500;
   const feeAmountMinor=Math.floor(firstYearCompensationMinor*feeRateBps/10_000);
   if(!Number.isSafeInteger(feeAmountMinor))throw new Error('Calculated success fee exceeds safe INR minor-unit precision');
   writes.push({name:nameOf('offers',joinedOffer.id),data:{...joinedOffer,status:'joined',joinedAt:now,joinedConfirmedBy:input.actorUid}});
   writes.push({name:nameOf('students',o.studentId),data:{...s,placementStatus:'placed',placedCompany:o.employerName,placedSalaryLPA:compensationLpa,availability:'not_currently_available'}});
   const successFeeId=hash(`success-fee:${o.id}`); const existingFee=await read('successFees',successFeeId);
   if(existingFee){
     const existingMatches=Number(existingFee.firstYearCompensationMinor)===firstYearCompensationMinor&&Number(existingFee.feeRateBps)===feeRateBps&&Number(existingFee.feeAmountMinor)===feeAmountMinor&&String(existingFee.currency||'')==='INR';
     if(!existingMatches)throw new Error('Existing success fee differs from the accepted offer; finance reconciliation is required');
   }else{
     writes.push({name:nameOf('successFees',successFeeId),data:{id:successFeeId,opportunityId:o.id,campaignId:o.campaignId,employerId:o.employerId,studentId:o.studentId,joinedAt:now,firstYearCompensationMinor,currency:'INR',feeRateBps,feeAmountMinor,status:'earned',createdAt:now,updatedAt:now}});
   }
 }
 ids.push(o.id,c.id);
 break;
}
   default:throw new Error('Unsupported recruitment transition');
  }
  writes.push({name:an,data:{eventId:aid,requestId:input.requestId,requestFingerprint,actorUid:input.actorUid,actorRole:actor.role,action:input.action,ids,timestamp:now,immutable:true}});await commit(t,writes);return {replayed:false,auditEventId:aid,ids};
 }catch(e){await rollback(t);throw e;}});
}
