export const stakeholderServiceMethods=['readCareerEvidenceQueue','readEmployerAssessment','readStakeholderWorkspace','readStakeholderWorkspacePage','listRegistrationInstitutions','registerOwnStakeholder','readOwnAccount','checkTrustedRecruitmentRead','provisionCandidateProjection','executeRecruitmentTransition','executeTrustedProfileMutation','submitCareerEvidence','authorizeCommercialCampaign'] as const;
type Method=typeof stakeholderServiceMethods[number];
type Service=Record<Method,(...args:any[])=>any>;
/** No HTTP listener or provider connection. Only explicit fixture service injection.
 * Error objects are intentionally not replaced: the route and service import the
 * same generated backend module, preserving instanceof DatastoreUnavailable.
 * This is a composition boundary, not proof of adapter trust or authorization.
 */
export function bindStakeholderServiceRehearsal<S extends Service>(service:S,env:NodeJS.ProcessEnv):Readonly<Pick<S,Method>>{
 if(env.NODE_ENV!=='test'||env.NEXUSTALENT_RUNTIME_COMPOSITION_REHEARSAL!=='1'||env.NEXUSTALENT_PG_BINDING_REHEARSAL!=='1'||Object.entries(env).some(([k,v])=>!!v&&(k.startsWith('NEXUSTALENT_PROD_')||['DATABASE_URL','POSTGRES_URL','GOOGLE_APPLICATION_CREDENTIALS','FIREBASE_AUTH_EMULATOR_HOST','FIRESTORE_EMULATOR_HOST','NEXUSTALENT_EMULATOR_TEST'].includes(k))))throw Error('Stakeholder service injection rehearsal only');
 if(!service||typeof service!=='object')throw Error('Missing stakeholder service');
 const entries=stakeholderServiceMethods.map(name=>{
  const fn=service[name];if(typeof fn!=='function')throw Error('Incomplete stakeholder service');
  return [name,fn.bind(service)] as const;
 });
 return Object.freeze(Object.fromEntries(entries)) as Readonly<Pick<S,Method>>;
}
