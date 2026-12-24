import { createHash } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { GoogleAuth } from 'google-auth-library';

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT;
const DATABASE = process.env.FIREBASE_DATABASE_ID || '(default)';
const BASE = PROJECT_ID ? `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(PROJECT_ID)}/databases/${encodeURIComponent(DATABASE)}/documents` : '';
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
const googleAuth = new GoogleAuth({
 scopes: ['https://www.googleapis.com/auth/datastore'],
 ...(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ? {credentials:JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON)} : {}),
});
async function token(){
 if(process.env.NODE_ENV==='test'&&process.env.GOOGLE_OAUTH_ACCESS_TOKEN)return process.env.GOOGLE_OAUTH_ACCESS_TOKEN;
 const client=await googleAuth.getClient();
 const result=await client.getAccessToken();
 const accessToken=typeof result==='string'?result:result?.token;
 if(!accessToken)throw new Error('Google Cloud access token was not returned; configure workload identity or GOOGLE_SERVICE_ACCOUNT_JSON');
 return accessToken;
}
async function request<T>(url:string,init:RequestInit={}):Promise<T>{ const r=await fetch(url,{...init,headers:{Authorization:`Bearer ${await token()}`,'Content-Type':'application/json',...(init.headers||{})}}); if(!r.ok){const b=await r.text();throw new Error(`Firestore trusted request failed (${r.status}): ${b.slice(0,500)}`)} return r.status===204?{} as T:await r.json() as T; }
async function begin(){const r=await request<{transaction?:string}>(`${BASE}:beginTransaction`,{method:'POST',body:JSON.stringify({options:{readWrite:{}}})});if(!r.transaction)throw new Error('Firestore transaction was not created');return r.transaction;}
async function readTx(n:string,t:string){try{return fromDoc(await request<Doc>(`${n}?transaction=${encodeURIComponent(t)}`));}catch(e){if(String(e).includes('(404)'))return null;throw e;}}
async function commit(t:string,w:Array<{name:string,data:Record<string,unknown>}>){await request(`${BASE}:commit`,{method:'POST',body:JSON.stringify({transaction:t,writes:w.map(x=>({update:toDoc(x.name,x.data)}))})});}
async function rollback(t:string){try{await request(`${BASE}:rollback`,{method:'POST',body:JSON.stringify({transaction:t})});}catch{}}
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const RE=/^[A-Za-z0-9._:-]{8,128}$/;
const DOC_ID=/^[A-Za-z0-9._:-]{1,128}$/;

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
  | 'REQUEST_SUPER_ADMIN_ROLE_CHANGE'
  | 'APPROVE_SUPER_ADMIN_ROLE_CHANGE'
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

export async function executeTrustedProfileMutation(input:TrustedProfileMutationRequest):Promise<{replayed:boolean;auditEventId:string;ids:string[]}>{
 return firebaseIdTokenContext.run(input.firebaseIdToken||'',async()=>{
  if(!RE.test(input.requestId))throw new Error('Invalid requestId');
  const t=await begin();
  try{
   const aid=hash(`${input.requestId}:${input.actorUid}:${input.action}`),an=nameOf('auditEvents',aid),existing=await readTx(an,t);
   if(existing){await rollback(t);return {replayed:true,auditEventId:aid,ids:[]};}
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
     const inst=await must('institutions',id); const count=Number(p.count); const batchYear=Number(p.batchYear); const branch=String(p.branch||'').trim(),description=String(p.description||'').trim();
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
     admin(); const id=String(p.studentId||''); const s=await must('students',id),skill=p.skill||{}; if(!DOC_ID.test(id)||typeof skill.name!=='string'||!skill.name.trim()||skill.name.trim().length>120||!['technical','domain','communication','tools'].includes(skill.category)||!Number.isFinite(Number(skill.score)))throw new Error('Invalid verified skill');
     const score=Math.max(0,Math.min(100,Number(skill.score))),existingSkills=Array.isArray(s.skills)?s.skills.filter((x:any)=>String(x.name).toLowerCase()!==String(skill.name).toLowerCase()):[];
     const verified={name:String(skill.name),category:skill.category,score,percentile:Math.min(99,Math.round(score*1.05)),badge:['Gold','Silver','Bronze','Verified'].includes(skill.badge)?skill.badge:'Verified',verifiedAt:now.slice(0,10),verifiedBy:input.actorUid};
     writes.push({name:nameOf('students',id),data:{...s,skills:[verified,...existingSkills]}}); ids.push(id); break;
    }
    case 'UPDATE_EMPLOYER_VERIFICATION':{
     admin(); const id=String(p.employerId||''),status=String(p.status); const e=await must('employers',id); if(!['pending','verified','rejected'].includes(status))throw new Error('Invalid employer verification status');
     writes.push({name:nameOf('employers',id),data:{...e,verificationStatus:status,verifiedByAdmin:status==='verified',verificationNotes:p.notes!==undefined?String(p.notes):e.verificationNotes}}); writes.push({name:nameOf('publicEmployers',id),data:{id,name:e.name||'',industry:e.industry||'',headquarters:e.headquarters||'',verified:status==='verified',verificationStatus:status}}); ids.push(id); break;
    }
    case 'UPDATE_INSTITUTION_EMPANELMENT':{
     admin(); const id=String(p.institutionId||''),status=String(p.status); const inst=await must('institutions',id); if(!['pending','empanelled','rejected'].includes(status))throw new Error('Invalid institution empanelment status');
     const tier=['Tier-1 High Assurance','Tier-2 Verified','Tier-3 Provisional'].includes(p.tier)?p.tier:(inst.tier||'Tier-3 Provisional');
     writes.push({name:nameOf('institutions',id),data:{...inst,empanelmentStatus:status,verifiedByAdmin:status==='empanelled',tier,empanelmentNotes:p.notes!==undefined?String(p.notes):inst.empanelmentNotes}}); writes.push({name:nameOf('publicInstitutions',id),data:{id,name:inst.name||'',code:inst.code||'',type:inst.type||'',state:inst.state||'',city:inst.city||'',empanelmentStatus:status}}); ids.push(id); break;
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
     const d=p.candidateData||{},credentials=d.independentCredentials;
     if(!d.name||typeof d.name!=='string'||d.name.trim().length>120||!d.email||String(d.email).toLowerCase()!==String(actor.email||'').toLowerCase()||!d.program||String(d.program).length>120||!d.branch||String(d.branch).length>120||!credentials||typeof credentials!=='object'||Array.isArray(credentials))throw new Error('Required independent candidate data is missing or does not match the authenticated account');
     const allowedCredentialKeys=['collegeName','state','city','degree','branch','graduationYear','cgpa'];
     if(Object.keys(credentials).some(k=>!allowedCredentialKeys.includes(k))||Object.entries(credentials).some(([k,v])=>typeof v!=='string'&&typeof v!=='number'))throw new Error('Independent credential fields are invalid');
     const cleanText=(v:any,max:number)=>typeof v==='string'?v.trim().slice(0,max):'';
     const graduationYear=Number(d.graduationYear||credentials.graduationYear||0),cgpa=Number(d.cgpa??credentials.cgpa??0);
     if(!Number.isInteger(graduationYear)||(graduationYear!==0&&(graduationYear<1900||graduationYear>2100))||!Number.isFinite(cgpa)||cgpa<0||cgpa>10)throw new Error('Independent candidate academic values are outside allowed bounds');
     const selfDeclaredSkills=Array.from(new Set((Array.isArray(d.selfDeclaredSkills)?d.selfDeclaredSkills:[]).filter((x:any)=>typeof x==='string'&&x.trim().length<=120).map((x:any)=>x.trim()))).slice(0,100);
     const projects=Array.isArray(d.projects)?d.projects.slice(0,20).filter((x:any)=>x&&typeof x==='object'&&!Array.isArray(x)).map((x:any)=>({id:cleanText(x.id,80),title:cleanText(x.title,160),description:cleanText(x.description,1000),technologies:Array.isArray(x.technologies)?x.technologies.filter((v:any)=>typeof v==='string').slice(0,30).map((v:any)=>v.slice(0,80)):[],githubUrl:cleanText(x.githubUrl,2000),verifiedScore:0})):[];
     const student={id,name:String(d.name).trim(),email:String(d.email),candidateType:'independent_direct',isEmpanelledCampus:false,institutionId:'',institutionName:credentials.collegeName?cleanText(credentials.collegeName,160)+' (Direct)':'Direct Independent Candidate',institutionCode:'DIRECT-IND',state:cleanText(d.state||credentials.state,100),program:cleanText(d.program,120),branch:cleanText(d.branch,120),graduationYear,cgpa,rollNumber:cleanText(d.rollNumber,80),skills:[],selfDeclaredSkills,projects,institutionVerificationStatus:'not_applicable',platformVerificationStatus:'pending',verificationNotes:'Direct candidate submission on '+now.slice(0,10)+'. Pending Platform Admin credential review.',independentCredentials:{collegeName:cleanText(credentials.collegeName,160),state:cleanText(credentials.state,100),city:cleanText(credentials.city,100),degree:cleanText(credentials.degree,120),branch:cleanText(credentials.branch,120),graduationYear,cgpa,submissionDate:now.slice(0,10)},availability:'actively_seeking',placementStatus:'in_process',globalDataPrivacy:{allowUnsolicitedPings:false,anonymizeProfileUntilConsent:true,shareVerifiedBadgesGlobally:false,autoDeclineBelowMinSalary:false}};
     writes.push({name:nameOf('students',id),data:student}); ids.push(id); break;
    }
    case 'REQUEST_SUPER_ADMIN_ROLE_CHANGE':{
     admin();
     const targetUid=String(p.targetUid||''),targetRole=String(p.targetRole||'');
     if(!DOC_ID.test(targetUid)||targetUid===input.actorUid)throw new Error('A valid, different target user is required');
     if(!['employer','institution','student','simulation','super_admin'].includes(targetRole))throw new Error('Invalid target role');
     const target=await must('users',targetUid);
     if(target.role===targetRole)throw new Error('Target already has the requested role');
     const requestId=hash(`super-admin-role-change:${input.requestId}:${input.actorUid}`);
     const requestName=nameOf('adminRoleChangeRequests',requestId);
     if(await read('adminRoleChangeRequests',requestId))throw new Error('Role change request already exists');
     const expiresAt=new Date(Date.now()+24*60*60*1000).toISOString();
     writes.push({name:requestName,data:{id:requestId,targetUid,targetRole,previousRole:String(target.role||''),requestedBy:input.actorUid,status:'pending',requestedAt:now,expiresAt,requestAuditId:aid}});
     ids.push(requestId,targetUid);break;
    }
    case 'APPROVE_SUPER_ADMIN_ROLE_CHANGE':{
     admin();
     const requestId=String(p.changeRequestId||'');
     if(!/^[a-f0-9]{64}$/.test(requestId))throw new Error('A valid role change request ID is required');
     const request=await must('adminRoleChangeRequests',requestId);
     if(request.status!=='pending')throw new Error('Role change request is no longer pending');
     if(request.requestedBy===input.actorUid)throw new Error('A different super-admin must approve this request');
     if(request.targetUid===input.actorUid)throw new Error('Approver cannot be the target account');
     if(!request.expiresAt||new Date(request.expiresAt).getTime()<=Date.now())throw new Error('Role change request has expired');
     const target=await must('users',String(request.targetUid));
     if(String(target.role||'')!==String(request.previousRole||''))throw new Error('Target role changed after this request was submitted');
     if(!['employer','institution','student','simulation','super_admin'].includes(request.targetRole)||request.targetRole===target.role)throw new Error('Requested target role is no longer valid');
     writes.push({name:nameOf('users',request.targetUid),data:{...target,role:request.targetRole,updatedAt:now,roleChangedBy:input.actorUid,roleChangeRequestId:requestId}});
     writes.push({name:nameOf('adminRoleChangeRequests',requestId),data:{...request,status:'approved',approvedBy:input.actorUid,approvedAt:now}});
     ids.push(requestId,String(request.targetUid));break;
    }
    case 'PROVISION_USER_ROLE':{
     admin(); const id=String(p.targetUid||''); if(!DOC_ID.test(id))throw new Error('A valid target user is required'); if(id===input.actorUid)throw new Error('Administrators cannot change their own role'); const target=await must('users',id); if(!['employer','institution','student','simulation'].includes(p.targetRole))throw new Error('Super-admin role changes require a separate dual-control workflow'); if(target.role==='super_admin')throw new Error('Existing super-admin accounts cannot be modified through single-actor role provisioning');
     writes.push({name:nameOf('users',id),data:{...target,role:p.targetRole,updatedAt:now}}); ids.push(id); break;
    }
    case 'REVIEW_CAREER_EVIDENCE':{
     admin(); const id=String(p.evidenceId||''),next=String(p.status); if(!DOC_ID.test(id))throw new Error('Invalid evidence identifier'); const evidence=await must('careerEvidence',id);
     const allowed=['submitted','under_review','verified','rejected','expired']; if(!allowed.includes(next))throw new Error('Invalid evidence verification status');
     const current=String(evidence.status);
     const transitions:Record<string,string[]>={submitted:['under_review','rejected'],under_review:['verified','rejected'],verified:['under_review','expired'],expired:['under_review'],rejected:[]};
     if(!(transitions[current]||[]).includes(next))throw new Error(`Invalid evidence transition from ${current} to ${next}`);
     // Until an independently governed provider registry exists, only currently empanelled institutions and verified employers can be authoritative evidence issuers.
     if(next==='verified' && (!evidence.sourceId || !DOC_ID.test(String(evidence.sourceId)) || !['institution','employer'].includes(String(evidence.sourceType))))throw new Error('Verified evidence requires a registered institution or verified employer source');
     if(next==='verified' && evidence.sourceType==='institution'){
       const authority=await read('institutions',String(evidence.sourceId)); if(!authority||authority.empanelmentStatus!=='empanelled')throw new Error('Institution authority is not verified');
     }
     if(next==='verified' && evidence.sourceType==='employer'){
       const authority=await read('employers',String(evidence.sourceId)); if(!authority||authority.verificationStatus!=='verified')throw new Error('Employer authority is not verified');
     }
     if(next==='rejected' && (String(p.rejectionReason||'').trim().length<10 || String(p.rejectionReason||'').length>4000))throw new Error('A meaningful rejection reason of at most 4000 characters is required');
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
     role(actor,['student']); const id=String(p.evidenceId||''); if(!DOC_ID.test(id))throw new Error('Invalid evidence identifier'); const evidence=await must('careerEvidence',id);
     if(evidence.studentId!==input.actorUid)throw new Error('Student is not authorized to dispute this evidence');
     if(!['verified','rejected','expired','under_review'].includes(String(evidence.status)))throw new Error('Evidence is not disputable in its current state');
     const reason=String(p.reason||'').trim(); if(reason.length<10||reason.length>4000)throw new Error('A meaningful dispute reason of at most 4000 characters is required');
     const updated={...evidence,disputeStatus:'open',disputeReason:reason,disputeOpenedAt:now,disputeOpenedBy:input.actorUid,lineageHash:hash(JSON.stringify({previousLineageHash:evidence.lineageHash,action:'DISPUTE_OPENED',actorUid:input.actorUid,timestamp:now}))};
     writes.push({name:nameOf('careerEvidence',id),data:updated}); ids.push(id); break;
    }
    case 'RESOLVE_CAREER_EVIDENCE_DISPUTE':{
     admin(); const id=String(p.evidenceId||''); if(!DOC_ID.test(id))throw new Error('Invalid evidence identifier'); const evidence=await must('careerEvidence',id);
     if(evidence.disputeStatus!=='open')throw new Error('Evidence does not have an open dispute');
     const resolution=String(p.resolution||'').trim(); if(resolution.length<10||resolution.length>4000)throw new Error('A meaningful dispute resolution of at most 4000 characters is required');
     if(!['reopen','uphold','reject'].includes(p.outcome))throw new Error('Invalid dispute resolution outcome');
     const outcome=String(p.outcome);
     const nextStatus=outcome==='reopen'?'under_review':outcome==='uphold'?String(evidence.status):'rejected';
     const updated={...evidence,status:nextStatus,disputeStatus:'resolved',disputeReason:resolution,disputeResolvedAt:now,disputeResolvedBy:input.actorUid,reviewedAt:now,reviewedBy:input.actorUid,rejectionReason:outcome==='reject'?resolution:'',lineageHash:hash(JSON.stringify({previousLineageHash:evidence.lineageHash,action:'DISPUTE_RESOLVED',outcome,actorUid:input.actorUid,timestamp:now}))};
     writes.push({name:nameOf('careerEvidence',id),data:updated}); ids.push(id); break;
    }
    default: throw new Error('Unsupported trusted profile mutation');
   }
   writes.push({name:an,data:{eventId:aid,requestId:input.requestId,actorUid:input.actorUid,actorRole:actor.role,action:input.action,ids,timestamp:now,immutable:true}});
   await commit(t,writes); return {replayed:false,auditEventId:aid,ids};
  }catch(e){await rollback(t);throw e;}
 });
}

export async function submitCareerEvidence(input:CareerEvidenceRequest & {firebaseIdToken?:string}):Promise<{evidenceId:string;replayed:boolean}>{
 return firebaseIdTokenContext.run(input.firebaseIdToken || '', async()=>{ 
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
   if(existing){await rollback(t);return {evidenceId:input.evidenceId,replayed:true};}
   const now=new Date().toISOString();
   const lineageHash=hash(JSON.stringify({studentId:input.studentId,claimType:input.claimType,claimKey:input.claimKey,claimValue:input.claimValue,sourceType:input.sourceType,sourceId:input.sourceId||'',evidenceUri:input.evidenceUri||'',submittedAt:now}));
   const evidence={id:input.evidenceId,studentId:input.studentId,claimType:input.claimType,claimKey:input.claimKey,claimValue:input.claimValue,sourceType:input.sourceType,sourceId:input.sourceId||'',evidenceUri:input.evidenceUri||'',submittedAt:now,status:'submitted',expiresAt:input.expiresAt||'',lineageHash};
   const auditIdValue=hash(input.requestId+':'+input.actorUid+':CAREER_EVIDENCE_SUBMITTED');
   const audit={eventId:auditIdValue,requestId:input.requestId,actorUid:input.actorUid,actorRole:actor.role,subjectStudentId:input.studentId,action:'CAREER_EVIDENCE_SUBMITTED',evidenceId:input.evidenceId,timestamp:now,immutable:true};
   await commit(t,[{name:nameOf('careerEvidence',input.evidenceId),data:evidence},{name:nameOf('auditEvents',auditIdValue),data:audit}]);
   return {evidenceId:input.evidenceId,replayed:false};
  }catch(e){await rollback(t);throw e;}
 });
}



export async function authorizeCommercialCampaign(actorUid:string,campaignId:string,firebaseIdToken?:string){
 return firebaseIdTokenContext.run(firebaseIdToken||'',async()=>{ const t=await begin(); try{ const actor=await readTx(nameOf('users',actorUid),t); const campaign=await readTx(nameOf('campaigns',campaignId),t); if(!actor||actor.role!=='employer')throw new Error('Only an employer can purchase a hiring campaign'); if(!campaign)throw new Error('Campaign was not found'); if(campaign.employerId!==actorUid)throw new Error('Employer is not authorized for this campaign'); await rollback(t); return {campaignId}; }catch(e){await rollback(t);throw e;} });
}

export async function reserveCommercialInvoice(input:{actorUid:string;requestId:string;invoiceId:string;ownerUid:string;amountMinor:number;currency:string;description:string;campaignId?:string;firebaseIdToken?:string}):Promise<{invoiceId:string;replayed:boolean;status:string;providerOrderId?:string}>{
 return firebaseIdTokenContext.run(input.firebaseIdToken||'',async()=>{
  if(!RE.test(input.requestId)||!RE.test(input.invoiceId))throw new Error('Invalid commercial identifier');
  if(input.actorUid!==input.ownerUid)throw new Error('Commercial invoice ownership mismatch');
  if(!Number.isInteger(input.amountMinor)||input.amountMinor<=0)throw new Error('Invoice amount must be a positive integer in minor currency units');
  const t=await begin();try{
   const actor=await readTx(nameOf('users',input.actorUid),t);
   if(!actor||actor.role!=='employer')throw new Error('Commercial invoicing is not authorized');
   if(input.campaignId){const campaign=await readTx(nameOf('campaigns',input.campaignId),t);if(!campaign)throw new Error('Campaign was not found');if(campaign.employerId!==input.actorUid)throw new Error('Employer is not authorized for this campaign');}
   const existing=await readTx(nameOf('invoices',input.invoiceId),t);
   if(existing){
    if(existing.ownerUid!==input.ownerUid||existing.requestId!==input.requestId||existing.amountMinor!==input.amountMinor||existing.currency!==input.currency||existing.description!==input.description||existing.campaignId!==(input.campaignId||''))throw new Error('Commercial idempotency key conflicts with an existing invoice');
    await rollback(t);
    return {invoiceId:input.invoiceId,replayed:true,status:String(existing.status||'unknown'),providerOrderId:existing.providerOrderId||undefined};
   }
   const now=new Date().toISOString();
   const invoice={id:input.invoiceId,ownerUid:input.ownerUid,requestId:input.requestId,amountMinor:input.amountMinor,currency:input.currency,description:input.description,campaignId:input.campaignId||'',provider:'razorpay',providerOrderId:'',status:'creating_order',createdAt:now};
   await commit(t,[{name:nameOf('invoices',input.invoiceId),data:invoice}]);
   return {invoiceId:input.invoiceId,replayed:false,status:'creating_order'};
  }catch(e){await rollback(t);throw e;}
 });
}

export async function createCommercialInvoice(input:{actorUid:string;requestId:string;invoiceId:string;ownerUid:string;amountMinor:number;currency:string;description:string;providerOrderId:string;campaignId?:string;firebaseIdToken?:string}){
 return firebaseIdTokenContext.run(input.firebaseIdToken||'',async()=>{ if(!RE.test(input.requestId)||!RE.test(input.invoiceId))throw new Error('Invalid commercial identifier'); if(input.actorUid!==input.ownerUid)throw new Error('Commercial invoice ownership mismatch'); if(!Number.isInteger(input.amountMinor)||input.amountMinor<=0||!input.providerOrderId)throw new Error('Invoice amount and provider order are required');
  const t=await begin(); try{
   const actor=await readTx(nameOf('users',input.actorUid),t); if(!actor||actor.role!=='employer')throw new Error('Commercial invoicing is not authorized');
   const existing=await readTx(nameOf('invoices',input.invoiceId),t);
   if(!existing)throw new Error('Commercial invoice reservation was not found');
   if(existing.ownerUid!==input.ownerUid||existing.requestId!==input.requestId||existing.amountMinor!==input.amountMinor||existing.currency!==input.currency||existing.description!==input.description||existing.campaignId!==(input.campaignId||''))throw new Error('Commercial invoice reservation does not match the order');
   if(existing.providerOrderId){
    if(existing.providerOrderId!==input.providerOrderId)throw new Error('Commercial invoice is already bound to another provider order');
    await rollback(t);return {invoiceId:input.invoiceId,replayed:true};
   }
   if(existing.status!=='creating_order')throw new Error('Commercial invoice is not awaiting provider order creation');
   const now=new Date().toISOString(); const auditId=hash(input.requestId+':'+input.actorUid+':COMMERCIAL_INVOICE');
   const invoice={...existing,description:input.description,providerOrderId:input.providerOrderId,status:'issued',orderCreatedAt:now};
   const event={id:auditId,eventId:auditId,ownerUid:input.ownerUid,type:'invoice_issued',invoiceId:input.invoiceId,providerOrderId:input.providerOrderId,amountMinor:input.amountMinor,currency:input.currency,timestamp:now,immutable:true};
   const writes:any[]=[{name:nameOf('invoices',input.invoiceId),data:invoice},{name:nameOf('billingEvents',auditId),data:event}];
   if(input.campaignId)writes.push({name:nameOf('campaignCharges',input.invoiceId),data:{id:input.invoiceId,invoiceId:input.invoiceId,campaignId:input.campaignId,employerId:input.ownerUid,amountMinor:input.amountMinor,currency:input.currency,status:'pending',provider:'razorpay',providerOrderId:input.providerOrderId,createdAt:now}});
   await commit(t,writes);return {invoiceId:input.invoiceId,replayed:false};
  }catch(e){await rollback(t);throw e;}
 });
}
export async function assertCommercialInvoiceOwner(input:{actorUid:string;invoiceId:string;firebaseIdToken?:string}){
 return firebaseIdTokenContext.run(input.firebaseIdToken||'',async()=>{
  if(!RE.test(input.invoiceId))throw new Error('Invalid commercial invoice identifier');
  const t=await begin();try{
   const [actor,invoice]=await Promise.all([readTx(nameOf('users',input.actorUid),t),readTx(nameOf('invoices',input.invoiceId),t)]);
   if(!actor||actor.role!=='employer')throw new Error('Only an employer can reconcile its commercial invoice');
   if(!invoice)throw new Error('Commercial invoice reservation was not found');
   if(invoice.ownerUid!==input.actorUid)throw new Error('Employer is not authorized to reconcile this invoice');
   await rollback(t);return {invoiceId:invoice.id,status:invoice.status};
  }catch(e){await rollback(t);throw e;}
 });
}

export async function reconcileCommercialOrder(input:{actorUid:string;invoiceId:string;providerOrder:{id:string;amount:number;currency:string;receipt:string;status:string;amountPaid:number;notes:Record<string,string>};firebaseIdToken?:string}){
 return firebaseIdTokenContext.run(input.firebaseIdToken||'',async()=>{
  if(!RE.test(input.invoiceId)||!/^order_[A-Za-z0-9]+$/.test(input.providerOrder.id))throw new Error('Invalid payment reconciliation identifier');
  const order=input.providerOrder;
  if(!Number.isSafeInteger(order.amount)||order.amount<=0||!Number.isSafeInteger(order.amountPaid)||order.amountPaid<0||order.amountPaid>order.amount)throw new Error('Provider order amount is invalid');
  if(!/^[A-Z]{3}$/.test(String(order.currency||'').toUpperCase()))throw new Error('Provider order currency is invalid');
  if(!['created','attempted','paid'].includes(order.status))throw new Error('Provider order status cannot be reconciled');
  const t=await begin();try{
   const [actor,invoice]=await Promise.all([readTx(nameOf('users',input.actorUid),t),readTx(nameOf('invoices',input.invoiceId),t)]);
   if(!actor||actor.role!=='employer')throw new Error('Only an employer can reconcile its commercial invoice');
   if(!invoice)throw new Error('Commercial invoice reservation was not found');
   if(invoice.ownerUid!==input.actorUid)throw new Error('Employer is not authorized to reconcile this invoice');
   if(order.receipt!==input.invoiceId.slice(0,40)||order.notes?.invoiceId!==input.invoiceId||order.notes?.ownerUid!==input.actorUid||String(order.notes?.campaignId||'')!==String(invoice.campaignId||''))throw new Error('Provider order receipt or ownership notes do not match the reserved invoice');
   if(order.amount!==invoice.amountMinor||String(order.currency).toUpperCase()!==String(invoice.currency||'').toUpperCase())throw new Error('Provider order amount or currency does not match the reserved invoice');
   if(invoice.providerOrderId){
    if(invoice.providerOrderId!==order.id)throw new Error('Commercial invoice is already linked to another provider order');
    await rollback(t);return {invoiceId:invoice.id,providerOrderId:order.id,providerOrderStatus:order.status,replayed:true,statusApplied:false};
   }
   if(invoice.status!=='creating_order')throw new Error('Commercial invoice cannot be reconciled from its current state');
   const now=new Date().toISOString(),eventId=hash(`razorpay-order-reconciled:${invoice.id}:${order.id}`);
   const updated={...invoice,providerOrderId:order.id,status:'issued',providerOrderStatus:order.status,providerOrderAmountPaid:order.amountPaid,orderCreatedAt:now,reconciledAt:now};
   const event={id:eventId,eventId,ownerUid:invoice.ownerUid,type:'invoice_order_reconciled',invoiceId:invoice.id,provider:'razorpay',providerOrderId:order.id,providerOrderStatus:order.status,amountMinor:order.amount,currency:String(order.currency).toUpperCase(),timestamp:now,immutable:true};
   const writes:any[]=[{name:nameOf('invoices',invoice.id),data:updated},{name:nameOf('billingEvents',eventId),data:event}];
   if(invoice.campaignId)writes.push({name:nameOf('campaignCharges',invoice.id),data:{id:invoice.id,invoiceId:invoice.id,campaignId:invoice.campaignId,employerId:invoice.ownerUid,amountMinor:invoice.amountMinor,currency:invoice.currency,status:'pending',provider:'razorpay',providerOrderId:order.id,createdAt:now}});
   await commit(t,writes);
   return {invoiceId:invoice.id,providerOrderId:order.id,providerOrderStatus:order.status,replayed:false,statusApplied:false,awaitingPaymentWebhook:order.status==='paid'};
  }catch(e){await rollback(t);throw e;}
 });
}

async function findInvoiceByProviderOrderId(orderId:string, transaction:string){
 const rows=await request<Array<{document?:Doc}>>(`${BASE}:runQuery`,{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'invoices'}],where:{fieldFilter:{field:{fieldPath:'providerOrderId'},op:'EQUAL',value:{stringValue:orderId}}},limit:2},transaction})});
 const matches=(rows||[]).map(row=>row.document).filter(Boolean) as Doc[];
 if(matches.length>1)throw new Error('Multiple invoices are linked to the same payment order');
 return matches.length?fromDoc(matches[0]):null;
}

export async function recordRazorpayWebhook(input:{eventId:string;eventType:string;orderId?:string;paymentId?:string;invoiceId?:string;status:string;amountMinor?:number;currency?:string}){
 const t=await begin(); try{
  if(!input.eventId||input.eventId.length>200)throw new Error('Invalid webhook event identifier');
  const supportedEvents=['payment.authorized','payment.captured','payment.failed','order.paid'];
  if(!supportedEvents.includes(input.eventType))throw new Error('Unsupported Razorpay webhook event');
  if(!input.orderId||input.orderId.length>128||/[\\/]/.test(input.orderId))throw new Error('Payment webhook is missing a valid provider order identifier');
  if(input.eventType.startsWith('payment.')&&(!input.paymentId||input.paymentId.length>128||/[\\/]/.test(input.paymentId)))throw new Error('Payment webhook is missing a valid provider payment identifier');
  const expectedStatus:Record<string,string>={'payment.authorized':'authorized','payment.captured':'captured','payment.failed':'failed','order.paid':'paid'};
  if(input.status!==expectedStatus[input.eventType])throw new Error('Payment status does not match the webhook event type');
  if(!Number.isSafeInteger(input.amountMinor)||Number(input.amountMinor)<=0)throw new Error('Payment webhook amount is invalid');
  if(!/^[A-Z]{3}$/.test(String(input.currency||'').toUpperCase()))throw new Error('Payment webhook currency is invalid');
  // Provider event IDs are external input. Hash before using as a Firestore document ID.
  const eventDocumentId=hash(`razorpay-webhook:${input.eventId}`);
  const existing=await readTx(nameOf('billingEvents',eventDocumentId),t); if(existing){await rollback(t);return {replayed:true};}
  const invoice=input.invoiceId?await readTx(nameOf('invoices',input.invoiceId),t):await findInvoiceByProviderOrderId(input.orderId,t);
  if(!invoice)throw new Error('Invoice for payment order was not found');
  if(invoice.providerOrderId!==input.orderId)throw new Error('Payment order does not match the invoice');
  if(!Number.isInteger(input.amountMinor)||input.amountMinor!==invoice.amountMinor)throw new Error('Payment amount does not match the invoice');
  if(String(input.currency||'').toUpperCase()!==String(invoice.currency||'').toUpperCase())throw new Error('Payment currency does not match the invoice');
  const now=new Date().toISOString();
  const event={id:eventDocumentId,eventId:input.eventId,ownerUid:invoice.ownerUid,type:input.eventType,provider:'razorpay',orderId:input.orderId,paymentId:input.paymentId||'',invoiceId:invoice.id,status:input.status,amountMinor:input.amountMinor,currency:String(input.currency).toUpperCase(),timestamp:now,immutable:true};
  const writes:any[]=[{name:nameOf('billingEvents',eventDocumentId),data:event}];
  const nextStatus=input.eventType==='payment.captured'||input.eventType==='order.paid'?'paid':input.eventType==='payment.failed'?'payment_failed':input.eventType==='payment.authorized'?'authorized':null;
  const currentStatus=String(invoice.status||'issued');
  const canAdvance=nextStatus==='paid'
    ? ['issued','authorized','payment_failed'].includes(currentStatus)
    : nextStatus==='authorized'
      ? currentStatus==='issued'||currentStatus==='payment_failed'
      : nextStatus==='payment_failed'
        ? currentStatus==='issued'
        : false;
  if(nextStatus&&canAdvance){
    writes.push({name:nameOf('invoices',invoice.id),data:{...invoice,status:nextStatus,lastPaymentId:input.paymentId||invoice.lastPaymentId,lastProviderEventId:input.eventId,updatedAt:now}});
    if(invoice.campaignId) {
      const charge=await readTx(nameOf('campaignCharges',invoice.id),t);
      if(charge) writes.push({name:nameOf('campaignCharges',invoice.id),data:{...charge,status:nextStatus,updatedAt:now,lastProviderEventId:input.eventId}});
    }
  }
  await commit(t,writes); return {replayed:false,statusApplied:!!nextStatus&&canAdvance};
 }catch(e){await rollback(t);throw e;}
}

const MAX_CANDIDATE_PROJECTION_EVIDENCE_READS = 100;

export async function provisionCandidateProjection(input:CandidateProjectionRequest & {firebaseIdToken?:string}):Promise<{projectionId:string;replayed:boolean}>{
 return firebaseIdTokenContext.run(input.firebaseIdToken || '', async()=>{ if(!RE.test(input.requestId))throw new Error('Invalid requestId'); const t=await begin(); try{
  const [actor,campaign,student]=await Promise.all([readTx(nameOf('users',input.actorUid),t),readTx(nameOf('campaigns',input.campaignId),t),readTx(nameOf('students',input.studentId),t)]);
  if(!actor||!campaign||!student)throw new Error('Required recruitment records were not found');
  if(!['employer','institution'].includes(actor.role))throw new Error('Only employers or institutions may provision candidate projections');
  if(actor.role==='employer'&&campaign.employerId!==input.actorUid)throw new Error('Employer is not authorized for this campaign');
  if(actor.role==='employer'){const employer=await readTx(nameOf('employers',input.actorUid),t);if(!employer||employer.verificationStatus!=='verified')throw new Error('Only a verified employer may provision candidate profiles');}
  if(actor.role==='institution'&&(!Array.isArray(campaign.targetedInstitutionIds)||!campaign.targetedInstitutionIds.includes(input.actorUid)))throw new Error('Institution is not targeted by this campaign');
  if(actor.role==='institution'){const institution=await readTx(nameOf('institutions',input.actorUid),t);if(!institution||institution.empanelmentStatus!=='empanelled')throw new Error('Only an empanelled institution may provision candidate profiles');}
  if(actor.role==='institution'&&student.institutionId!==input.actorUid)throw new Error('Institution is not authorized for this student');
  const consent=student.campaignConsents?.[input.campaignId]; if(!consent||consent.status!=='approved')throw new Error('Explicit campaign consent is required before projection'); if(consent.employerId!==campaign.employerId)throw new Error('Consent does not match the campaign employer'); if(typeof consent.updatedAt!=='string'||!consent.updatedAt)throw new Error('Current consent timestamp is required before projection');
  const id=hash(`${campaign.employerId}:${input.campaignId}:${input.studentId}`), pn=nameOf('candidateProfiles',id), an=nameOf('auditEvents',hash(`${input.requestId}:${input.actorUid}:${input.campaignId}:${input.studentId}`));
  const [existing,existingAudit]=await Promise.all([readTx(pn,t),readTx(an,t)]); if(existingAudit){await rollback(t);return {projectionId:id,replayed:true};}
  const evidenceIds=Array.isArray(student.evidenceIds)?student.evidenceIds:[]; if(evidenceIds.length>MAX_CANDIDATE_PROJECTION_EVIDENCE_READS)throw new Error(`Candidate evidence exceeds safe projection limit (${MAX_CANDIDATE_PROJECTION_EVIDENCE_READS}); reduce the verified evidence set before projection`); const evidenceRecords=(await Promise.all(evidenceIds.map((eid:string)=>readTx(nameOf('careerEvidence',eid),t)))).filter(Boolean) as any[];
  const verifiedEvidence=evidenceRecords.filter((e:any)=>e.status==='verified' && (!e.expiresAt || new Date(e.expiresAt).getTime()>Date.now()) && e.studentId===input.studentId);
  const scope={academicDataShared:consent.academicDataShared===true,skillBenchmarksShared:consent.skillBenchmarksShared===true,projectReposShared:consent.projectReposShared===true,contactInfoShared:consent.contactInfoShared===true};
  const evidenceScope:Record<string,string>={institution:'academicDataShared',education:'academicDataShared',skill:'skillBenchmarksShared',assessment:'skillBenchmarksShared',project:'projectReposShared'};
  const visibleEvidence=verifiedEvidence.filter((e:any)=>{const requiredScope=evidenceScope[e.claimType];return !!requiredScope&&scope[requiredScope as keyof typeof scope];});
  const projection:any={studentId:input.studentId,employerId:campaign.employerId,campaignId:input.campaignId,role:campaign.requirement?.role||'Hiring Opportunity',name:student.name||'Candidate',candidateType:student.candidateType||'unknown',consentStatus:'approved',consentUpdatedAt:consent.updatedAt,consentScope:scope,projectionVersion:3,updatedAt:new Date().toISOString()};
  if(scope.academicDataShared)Object.assign(projection,{institutionId:student.institutionId||'',institutionName:student.institutionName||'',program:student.program||'',branch:student.branch||'',graduationYear:student.graduationYear||0,cgpa:student.cgpa||0});
  if(scope.skillBenchmarksShared){
    const verifiedSkillEvidence=visibleEvidence.filter((e:any)=>e.claimType==='skill').map((e:any)=>({claimKey:e.claimKey,claimValue:e.claimValue,evidenceId:e.id,sourceType:e.sourceType,verifiedAt:e.reviewedAt,expiresAt:e.expiresAt||null}));
    projection.verifiedSkills=verifiedSkillEvidence;
  }
  projection.verifiedEvidence=visibleEvidence.map((e:any)=>({id:e.id,claimType:e.claimType,claimKey:e.claimKey,claimValue:e.claimValue,sourceType:e.sourceType,reviewedAt:e.reviewedAt,expiresAt:e.expiresAt||null}));
  if(scope.projectReposShared)projection.projects=Array.isArray(student.projects)?student.projects:[]; if(scope.contactInfoShared)projection.email=student.email||'';
  const audit={eventId:an.split('/').pop(),requestId:input.requestId,actorUid:input.actorUid,actorRole:actor.role,subjectStudentId:input.studentId,employerId:campaign.employerId,campaignId:input.campaignId,action:'CANDIDATE_PROJECTION_PROVISIONED',consentScope:{academicDataShared:!!consent.academicDataShared,skillBenchmarksShared:!!consent.skillBenchmarksShared,projectReposShared:!!consent.projectReposShared,contactInfoShared:!!consent.contactInfoShared},projectionId:id,timestamp:new Date().toISOString(),immutable:true};
  await commit(t,[{name:pn,data:projection},{name:an,data:audit}]); return {projectionId:id,replayed:false};
 }catch(e){await rollback(t);throw e;}});
}

export type RecruitmentTransitionAction='CREATE_REQUIREMENT_CAMPAIGN'|'SEND_CALLS'|'RESPOND_CALL'|'ACTIVATE_STUDENTS'|'SUBMIT_CONSENT'|'UPDATE_CONSENT_SCOPE'|'GLOBAL_CONSENT'|'ADVANCE_CANDIDATE_STAGE';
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
 assessment_completed:['student','employer'],
 shortlisted:['employer'],
 interviewing:['employer'],
 offered:['employer'],
 accepted:['student'],
 joined:['employer','institution'],
 declined:['student'],
 rejected:['employer'],
};
const counted:Record<string,string>={assessment_completed:'assessmentsCompleted',shortlisted:'shortlisted',interviewing:'interviewed',offered:'offersMade',accepted:'offersAccepted',joined:'joined'};
const scoreAssessmentResponse=(response:string)=>{const text=response.trim();if(text.length<80)throw new Error('Assessment response is too short to score');const words=text.split(/\\s+/).filter(Boolean).length;const sentences=(text.match(/[.!?]/g)||[]).length;const paragraphs=(text.match(/\\n\\s*\\n/g)||[]).length+1;return Math.min(100,Math.max(20,20+Math.min(35,Math.floor(words/12)*5)+Math.min(30,Math.floor(text.length/160)*5)+Math.min(15,sentences*2)+Math.min(10,paragraphs*2)));};

export async function executeRecruitmentTransition(input:RecruitmentTransitionRequest & {firebaseIdToken?:string}):Promise<RecruitmentTransitionResult>{
 return firebaseIdTokenContext.run(input.firebaseIdToken || '', async()=>{ if(!RE.test(input.requestId))throw new Error('Invalid requestId'); const t=await begin(); try{
  const aid=auditId(input),an=nameOf('auditEvents',aid),existing=await readTx(an,t); if(existing){await rollback(t);return {replayed:true,auditEventId:aid,ids:[]};}
  const actor=await readTx(nameOf('users',input.actorUid),t); if(!actor)throw new Error('Actor record was not found'); const p=input.payload||{},now=new Date().toISOString(); const writes:any[]=[],ids:string[]=[];
  const read=async(c:string,id:string)=>readTx(nameOf(c,id),t); const must=async(c:string,id:string)=>{const v=await read(c,id);if(!v)throw new Error(`${c}/${id} was not found`);return v;};
  switch(input.action){
   case 'CREATE_REQUIREMENT_CAMPAIGN':{role(actor,['employer']);const employer=await must('employers',input.actorUid);if(employer.verificationStatus!=='verified')throw new Error('Employer verification is required before creating recruitment campaigns');const r=clone(p.requirement),c=clone(p.campaign);if(!DOC_ID.test(String(r?.id||''))||!DOC_ID.test(String(c?.id||''))||c.requirementId!==r.id)throw new Error('Valid requirement and campaign identifiers are required and must match');if(!r.title||!c.title||!Array.isArray(c.targetedInstitutionIds)||c.targetedInstitutionIds.length>500||new Set(c.targetedInstitutionIds).size!==c.targetedInstitutionIds.length||c.targetedInstitutionIds.some((id:any)=>typeof id!=='string'||!DOC_ID.test(id)))throw new Error('Campaign title and bounded, unique institution targets are required');if(r.employerId!==input.actorUid||c.employerId!==input.actorUid)throw new Error('Employer ownership mismatch');if(await read('requirements',r.id)||await read('campaigns',c.id))throw new Error('Recruitment identifiers already exist; refusing to overwrite');writes.push({name:nameOf('requirements',r.id),data:r},{name:nameOf('campaigns',c.id),data:c});ids.push(r.id,c.id);break;}
   case 'SEND_CALLS':{role(actor,['employer']);const employer=await must('employers',input.actorUid);if(employer.verificationStatus!=='verified')throw new Error('Employer verification is required before sending institutional calls');const c=await must('campaigns',p.campaignId);if(c.employerId!==input.actorUid)throw new Error('Employer is not authorized for this campaign');const calls=Array.isArray(p.calls)?p.calls:[];if(!calls.length||calls.length>100)throw new Error('Between one and 100 calls are required per batch');const seen=new Set<string>(),seenInstitutions=new Set<string>();for(const call of calls){if(!DOC_ID.test(String(call?.id||''))||call.campaignId!==c.id||call.employerId!==input.actorUid||!DOC_ID.test(String(call.institutionId||''))||seenInstitutions.has(call.institutionId))throw new Error('Call ownership, identifiers or institution uniqueness are invalid');seenInstitutions.add(call.institutionId);const institution=await must('institutions',String(call.institutionId));if(institution.empanelmentStatus!=='empanelled')throw new Error('Calls may only be sent to empanelled institutions');if(seen.has(call.id)||await read('calls',call.id))throw new Error('One or more call identifiers already exist');seen.add(call.id);writes.push({name:nameOf('calls',call.id),data:call});}const targeted=Array.from(new Set([...(Array.isArray(c.targetedInstitutionIds)?c.targetedInstitutionIds:[]),...calls.map((x:any)=>x.institutionId)]));writes.push({name:nameOf('campaigns',c.id),data:{...c,targetedInstitutionIds:targeted,callsSent:[...(Array.isArray(c.callsSent)?c.callsSent:[]),...calls],funnel:{...c.funnel,institutionsInvited:targeted.length}}});ids.push(...calls.map((x:any)=>x.id),c.id);break;}
   case 'RESPOND_CALL':{role(actor,['institution']);const institution=await must('institutions',input.actorUid);if(institution.empanelmentStatus!=='empanelled')throw new Error('Only an empanelled institution may respond to employer calls');const call=await must('calls',p.callId);if(call.institutionId!==input.actorUid)throw new Error('Institution is not authorized for this call');const c=await must('campaigns',call.campaignId);if(c.employerId!==call.employerId||!Array.isArray(c.targetedInstitutionIds)||!c.targetedInstitutionIds.includes(input.actorUid))throw new Error('Campaign and institution authorization do not match the call');if(call.status!=='pending')throw new Error('Call has already been responded to');if(!['accepted','declined','countered'].includes(p.status))throw new Error('Invalid call status');const offeredCount=p.offeredCandidatesCount??call.vacanciesRequested*2;const extension=p.counterDaysExtension??0;if(!Number.isSafeInteger(offeredCount)||offeredCount<0||offeredCount>10000||!Number.isSafeInteger(extension)||extension<0||extension>90||String(p.responseNotes||'').length>4000)throw new Error('Call response values exceed allowed limits');const updated={...call,status:p.status,responseNotes:String(p.responseNotes||''),offeredCandidatesCount:offeredCount,counterDaysExtension:extension,respondedAt:now};const f={...c.funnel,institutionsAccepted:Number(c.funnel?.institutionsAccepted||0)+(p.status==='declined'?0:1)};writes.push({name:nameOf('calls',call.id),data:updated},{name:nameOf('campaigns',c.id),data:{...c,funnel:f}});ids.push(call.id,c.id);break;}
   case 'ACTIVATE_STUDENTS':{role(actor,['institution']);if(!DOC_ID.test(String(p.callId||'')))throw new Error('Invalid call identifier');const call=await must('calls',p.callId);if(call.institutionId!==input.actorUid)throw new Error('Institution is not authorized for this call');if(!['accepted','countered'].includes(call.status))throw new Error('Institution must accept or counter the employer call before activating students');const c=await must('campaigns',call.campaignId);if(c.employerId!==call.employerId||!Array.isArray(c.targetedInstitutionIds)||!c.targetedInstitutionIds.includes(input.actorUid))throw new Error('Campaign and institution authorization do not match the call');const institution=await must('institutions',input.actorUid);if(institution.empanelmentStatus!=='empanelled')throw new Error('Only an empanelled institution can activate students');const studentIds=Array.isArray(p.studentIds)?Array.from(new Set(p.studentIds)):[];if(!studentIds.length||studentIds.length>100||studentIds.some((sid:any)=>typeof sid!=='string'||!DOC_ID.test(sid)))throw new Error('Between one and 100 valid student identifiers are required');const opps:any[]=[];for(const sid of studentIds){const s=await must('students',sid);if(s.institutionId!==input.actorUid)throw new Error('Institution is not authorized for one or more students');const id=String(p.opportunityIds?.[sid]||hash(`${call.id}:${sid}`));if(await read('opportunities',id))throw new Error('Opportunity already exists; refusing to duplicate');opps.push({id,callId:call.id,campaignId:c.id,employerId:call.employerId,employerName:call.employerName,role:call.role,salaryLPA:c.requirement?.salaryMinLPA||0,locations:call.locations,joiningWindow:call.joiningWindow,studentId:sid,studentName:s.name||'Student',institutionId:call.institutionId,institutionName:call.institutionName,matchScore:0,matchBreakdown:{skillMatchScore:0,academicMatchScore:0,preferenceMatchScore:0,aiRationale:'Candidate activated through institutional workflow; human evaluation required.'},stage:'invited',consentGranted:false,invitedAt:now,stageUpdatedAt:now});}for(const o of opps)writes.push({name:nameOf('opportunities',o.id),data:o});const campaignWithoutPrivateCandidates={...c}; delete campaignWithoutPrivateCandidates.candidateOpportunities; writes.push({name:nameOf('campaigns',c.id),data:{...campaignWithoutPrivateCandidates,funnel:{...c.funnel,studentsInvited:Number(c.funnel?.studentsInvited||0)+opps.length}}});ids.push(...opps.map(o=>o.id),c.id);break;}
   case 'SUBMIT_CONSENT':{role(actor,['student']);if(!DOC_ID.test(String(p.opportunityId||'')))throw new Error('Invalid opportunity identifier');const o=await must('opportunities',p.opportunityId);if(o.studentId!==input.actorUid)throw new Error('Student is not authorized for this opportunity');const c=await must('campaigns',o.campaignId);const student=await must('students',input.actorUid);if(o.employerId!==c.employerId||!Array.isArray(c.targetedInstitutionIds)||!c.targetedInstitutionIds.includes(o.institutionId)||student.institutionId!==o.institutionId)throw new Error('Opportunity campaign, institution or student ownership is inconsistent');if(typeof p.consented!=='boolean')throw new Error('Consent decision must be an explicit boolean');const yes=p.consented;if(yes){const employer=await must('employers',String(c.employerId));if(employer.verificationStatus!=='verified')throw new Error('Employer verification is no longer active for this campaign');}const next=yes?'assessment_pending':'declined';if(!['invited','declined','assessment_pending'].includes(o.stage))throw new Error('Opportunity is not in a consentable state');const f={...c.funnel};if(yes&&o.stage!=='assessment_pending')f.applicationsConsented=Number(f.applicationsConsented||0)+1;if(!yes&&o.stage==='assessment_pending')f.applicationsConsented=Math.max(0,Number(f.applicationsConsented||0)-1);writes.push({name:nameOf('opportunities',o.id),data:{...o,stage:next,consentGranted:yes,consentedAt:yes?now:undefined,stageUpdatedAt:now}},{name:nameOf('campaigns',c.id),data:{...c,funnel:f}});ids.push(o.id,c.id);break;}
   case 'UPDATE_CONSENT_SCOPE':{role(actor,['student']);const cid=String(p.campaignId||'');if(!DOC_ID.test(cid))throw new Error('Invalid campaign identifier');const s=await must('students',input.actorUid),cons={...(s.campaignConsents||{})},cur=cons[cid];const campaign=await must('campaigns',cid);if(!cur||cur.status!=='approved'||cur.employerId!==campaign.employerId||!s.institutionId||!Array.isArray(campaign.targetedInstitutionIds)||!campaign.targetedInstitutionIds.includes(s.institutionId))throw new Error('Current approved consent and campaign eligibility are required before changing scope');if(!['academicDataShared','skillBenchmarksShared','projectReposShared','contactInfoShared'].includes(p.scopeKey))throw new Error('Invalid consent scope');if(typeof p.value!=='boolean')throw new Error('Consent scope value must be an explicit boolean');cons[cid]={...cur,[p.scopeKey]:p.value,updatedAt:now};writes.push({name:nameOf('students',input.actorUid),data:{...s,campaignConsents:cons}});ids.push(input.actorUid,cid);break;}
   case 'GLOBAL_CONSENT':{role(actor,['student']);if(typeof p.approved!=='boolean')throw new Error('Global consent decision must be an explicit boolean');const s=await must('students',input.actorUid);const idsRequested=Array.isArray(p.campaignIds)?p.campaignIds:Array.isArray(p.campaigns)?p.campaigns.map((c:any)=>c?.id):[];if(!idsRequested.length||idsRequested.length>100||idsRequested.some((x:any)=>typeof x!=='string'||!DOC_ID.test(x)))throw new Error('Between one and 100 valid campaign identifiers are required');const unique=Array.from(new Set(idsRequested)) as string[];if(!unique.length)throw new Error('At least one campaign is required');const cons={...(s.campaignConsents||{})};for(const cid of unique){const c=await must('campaigns',cid);const eligible=Array.isArray(c.targetedInstitutionIds)&&s.institutionId&&c.targetedInstitutionIds.includes(s.institutionId);if(!eligible)throw new Error('Student is not eligible for one or more requested campaigns');cons[cid]={campaignId:cid,employerId:c.employerId,employerName:c.employerName,role:c.requirement?.role||'Hiring Opportunity',salaryLPA:`₹${c.requirement?.salaryMinLPA||0} - ${c.requirement?.salaryMaxLPA||0} LPA`,status:p.approved?'approved':'denied',academicDataShared:p.approved,skillBenchmarksShared:p.approved,projectReposShared:p.approved,contactInfoShared:p.approved,updatedAt:now,...(p.approved?{}:{reasonForDenial:'Student engaged Global Privacy Lock.'})};}writes.push({name:nameOf('students',input.actorUid),data:{...s,campaignConsents:cons}});ids.push(input.actorUid,...unique);break;}
   case 'ADVANCE_CANDIDATE_STAGE':{
 if(!DOC_ID.test(String(p.opportunityId||'')))throw new Error('Invalid opportunity identifier');
 const o=await must('opportunities',p.opportunityId);
 role(actor,['employer','institution','student']);
 if(actor.role==='employer'&&o.employerId!==input.actorUid)throw new Error('Employer is not authorized for this opportunity');
 const campaignEmployer=await must('employers',String(o.employerId));if(campaignEmployer.verificationStatus!=='verified')throw new Error('The campaign employer is not currently verified');
 if(actor.role==='employer'&&campaignEmployer.verificationStatus!=='verified')throw new Error('Only a verified employer may advance candidate stages');
 if(actor.role==='institution'&&o.institutionId!==input.actorUid)throw new Error('Institution is not authorized for this opportunity');
 if(actor.role==='institution'){const institution=await must('institutions',input.actorUid);if(institution.empanelmentStatus!=='empanelled')throw new Error('Only an empanelled institution may advance candidate stages');}
 if(actor.role==='student'&&o.studentId!==input.actorUid)throw new Error('Student is not authorized for this opportunity');
 const next=String(p.nextStage);
 if(o.consentGranted!==true && !(actor.role==='student' && o.stage==='invited' && next==='declined'))throw new Error('Candidate consent is required before advancing an opportunity');
 if(!stages.includes(next))throw new Error('Invalid recruitment stage');
 if(!(allowedTransitions[o.stage]||[]).includes(next))throw new Error(`Invalid transition from ${o.stage} to ${next}`);
 if(!(stageRoles[next]||[]).includes(actor.role))throw new Error(`Role ${actor.role} cannot advance to ${next}`);
 if(next==='assessment_completed'&&actor.role!=='student')throw new Error('Only the student may submit assessment evidence');
 const assessmentScore=next==='assessment_completed'?scoreAssessmentResponse(String(p.meta?.assessmentResponse||'')):undefined;
 if(next==='offered'&&actor.role!=='employer')throw new Error('Only the employer may issue an offer');
 if(next==='offered'&&(!p.meta?.offer || typeof p.meta.offer.salaryLPA!=='number' || !Number.isFinite(p.meta.offer.salaryLPA) || p.meta.offer.salaryLPA<0 || p.meta.offer.salaryLPA>10000 || String(p.meta.offer.terms||'').length>4000 || String(p.meta.offer.offerLetterUrl||'').length>2000))throw new Error('Valid, bounded offer terms are required before offered stage');
 if(String(p.meta?.interviewFeedback||'').length>4000 || String(p.meta?.assessmentResponse||'').length>4000)throw new Error('Candidate workflow feedback or assessment response exceeds 4000 characters');
 const c=await must('campaigns',o.campaignId);if(c.employerId!==o.employerId||!Array.isArray(c.targetedInstitutionIds)||!c.targetedInstitutionIds.includes(o.institutionId))throw new Error('Opportunity campaign ownership or institution targeting is inconsistent');if(actor.role==='student'){const student=await must('students',input.actorUid);if(student.institutionId!==o.institutionId)throw new Error('Student institution does not match this opportunity');}const f={...c.funnel},old=o.stage;
 if(counted[next]&&old!==next){
   const markers={...(o.funnelCountedStages||{})};
   if(!markers[next]){f[counted[next]]=Number(f[counted[next]]||0)+1;markers[next]=true;}
 }
 const offerRecordId=next==='offered'?hash(`offer:${o.id}:${input.requestId}`):undefined;
 const existingOffer=next==='accepted'||next==='joined'?await must('offers',String(o.offerRecordId||'')):null;
 if(next==='accepted'&&(!existingOffer||existingOffer.opportunityId!==o.id||existingOffer.studentId!==o.studentId||existingOffer.employerId!==o.employerId||existingOffer.status!=='issued'))throw new Error('A valid issued offer is required before acceptance');
 if(next==='joined'&&(!existingOffer||existingOffer.opportunityId!==o.id||existingOffer.status!=='accepted'))throw new Error('An accepted offer is required before confirming joining');
 const offerRecord=next==='offered'?{id:offerRecordId,opportunityId:o.id,campaignId:o.campaignId,employerId:o.employerId,studentId:o.studentId,institutionId:o.institutionId,role:o.role,salaryLPA:Number(p.meta.offer.salaryLPA),currency:'INR',joiningWindow:o.joiningWindow,terms:String(p.meta.offer.terms||'Standard employer offer terms; subject to candidate acceptance.'),offerLetterUrl:p.meta.offer.offerLetterUrl?String(p.meta.offer.offerLetterUrl):'',status:'issued',issuedAt:now,issuedBy:input.actorUid}:undefined;
 const updated={...o,stage:next,assessmentScore:next==='assessment_completed'?assessmentScore:o.assessmentScore,assessmentEvidenceHash:next==='assessment_completed'?hash(String(p.meta.assessmentResponse||'')):o.assessmentEvidenceHash,assessmentTemplateId:next==='assessment_completed'?String(p.meta.assessmentTemplateId||'platform-deterministic'):o.assessmentTemplateId,interviewFeedback:p.meta?.interviewFeedback??o.interviewFeedback,offerLetterUrl:p.meta?.offer?.offerLetterUrl?String(p.meta.offer.offerLetterUrl):o.offerLetterUrl,offerRecordId:offerRecordId||o.offerRecordId,stageUpdatedAt:now,funnelCountedStages:{...(o.funnelCountedStages||{}),...(old!==next&&counted[next]?{[next]:true}:{})}};
 writes.push({name:nameOf('opportunities',o.id),data:updated},{name:nameOf('campaigns',c.id),data:{...c,funnel:f}});if(next==='accepted'&&existingOffer)writes.push({name:nameOf('offers',existingOffer.id),data:{...existingOffer,status:'accepted',acceptedAt:now,acceptedBy:input.actorUid}});if(next==='joined'&&existingOffer)writes.push({name:nameOf('offers',existingOffer.id),data:{...existingOffer,status:'joined',joinedAt:now,joinedConfirmedBy:input.actorUid}});
 if(offerRecord)writes.push({name:nameOf('offers',offerRecord.id),data:offerRecord});
 if(next==='joined'){
   const s=await must('students',o.studentId);
   writes.push({name:nameOf('students',o.studentId),data:{...s,placementStatus:'placed',placedCompany:o.employerName,placedSalaryLPA:Number(existingOffer?.salaryLPA??o.salaryLPA),availability:'not_currently_available'}});
   const successFeeId=hash(`success-fee:${o.id}`); const existingFee=await read('successFees',successFeeId);
   if(!existingFee){
     const compensationLpa=Number(existingOffer?.salaryLPA??o.salaryLPA??0); const compensationMinor=Math.max(0,Math.floor(compensationLpa*100000)); const feeAmountMinor=Math.floor(compensationMinor*500/10000);
     writes.push({name:nameOf('successFees',successFeeId),data:{id:successFeeId,opportunityId:o.id,campaignId:o.campaignId,employerId:o.employerId,studentId:o.studentId,compensationMinor,feeRateBps:500,feeAmountMinor,currency:'INR',status:'earned',earnedAt:now}});
   }
 }
 ids.push(o.id,c.id);
 break;
}
   default:throw new Error('Unsupported recruitment transition');
  }
  writes.push({name:an,data:{eventId:aid,requestId:input.requestId,actorUid:input.actorUid,actorRole:actor.role,action:input.action,ids,timestamp:now,immutable:true}});await commit(t,writes);return {replayed:false,auditEventId:aid,ids};
 }catch(e){await rollback(t);throw e;}});
}


export interface PendingSuperAdminRoleChange {
 id:string; targetUid:string; targetRole:string; previousRole:string; requestedBy:string;
 requestedAt:string; expiresAt:string; status:'pending';
}
export async function listPendingSuperAdminRoleChanges(actorUid:string,firebaseIdToken:string):Promise<PendingSuperAdminRoleChange[]>{
 return firebaseIdTokenContext.run(firebaseIdToken,async()=>{
  const t=await begin();
  try{
   const actor=await readTx(nameOf('users',actorUid),t);
   if(!actor||actor.role!=='super_admin')throw new Error('Super admin authorization is required');
   const rows=await request<Array<{document?:Doc}>>(`${BASE}:runQuery`,{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'adminRoleChangeRequests'}],where:{fieldFilter:{field:{fieldPath:'status'},op:'EQUAL',value:{stringValue:'pending'}}},limit:100},transaction:t})});
   const requests=(rows||[]).map(row=>fromDoc(row.document)).filter((row):row is Record<string,any>=>!!row);
   return requests.map(row=>({id:String(row.id||''),targetUid:String(row.targetUid||''),targetRole:String(row.targetRole||''),previousRole:String(row.previousRole||''),requestedBy:String(row.requestedBy||''),requestedAt:String(row.requestedAt||''),expiresAt:String(row.expiresAt||''),status:'pending' as const})).filter(row=>/^[a-f0-9]{64}$/.test(row.id)&&row.targetUid&&row.requestedBy);
  }finally{await rollback(t);}
 });
}
