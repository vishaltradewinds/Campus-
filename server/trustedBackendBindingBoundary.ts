import {runtimeScopes,type RuntimeScope} from './postgresConnectionBudget';
export type RecordScope=Exclude<RuntimeScope,'directory'|'login'|'session'|'enrollment'>;
const recordScopes=runtimeScopes.filter((s):s is RecordScope=>!['directory','login','session','enrollment'].includes(s));
type Fn=(...args:any[])=>any;
const methods=['begin','read','readWorkspaceOffers','listWorkspaceRecords','commit','rollback'] as const;
type RecordAdapter=Record<typeof methods[number],Fn>;
export type BackendComposition<R extends RecordAdapter,D extends {list:Fn}>={records:Record<RecordScope,R>;directory:D;close:()=>Promise<void>;qualification:{mode:string;datastore:string;recordScopes:number;identityAndDirectoryScopes:number;maximumConnectionsTarget:number;activatesRuntime:boolean;authorizesCutover:boolean;authorizesDeployment:boolean}};
/** Fixture-only composition boundary. No production startup, pool creation or network access. */
export function bindTrustedBackendRehearsal<R extends RecordAdapter,D extends {list:Fn}>(input:BackendComposition<R,D>,env:NodeJS.ProcessEnv){
 if(env.NODE_ENV!=='test'||env.NEXUSTALENT_RUNTIME_COMPOSITION_REHEARSAL!=='1'||env.NEXUSTALENT_PG_BINDING_REHEARSAL!=='1'||Object.entries(env).some(([k,v])=>!!v&&(k.startsWith('NEXUSTALENT_PROD_')||['DATABASE_URL','POSTGRES_URL','GOOGLE_APPLICATION_CREDENTIALS','FIREBASE_AUTH_EMULATOR_HOST','FIRESTORE_EMULATOR_HOST','NEXUSTALENT_EMULATOR_TEST'].includes(k))))throw Error('Trusted backend injection rehearsal only');
 const q=input?.qualification;
 if(!q||q.mode!=='fixture-only'||q.datastore!=='postgres'||q.recordScopes!==13||q.identityAndDirectoryScopes!==4||q.maximumConnectionsTarget!==18||q.activatesRuntime!==false||q.authorizesCutover!==false||q.authorizesDeployment!==false)throw Error('Invalid composition qualification');
 if(!input.records||Object.keys(input.records).length!==recordScopes.length||typeof input.close!=='function'||!input.directory||typeof input.directory.list!=='function')throw Error('Incomplete backend composition');
 const seen=new Set<unknown>([input.directory]);
 const table={} as Record<RecordScope,R>;
 for(const scope of recordScopes){
  const store=input.records[scope];
  if(!store||seen.has(store)||methods.some(k=>typeof store[k]!=='function'))throw Error('Missing or aliased record adapter');
  seen.add(store);table[scope]=store;
 }
 const close=input.close.bind(input);let closing:Promise<void>|undefined;
 // Begin delegated shutdown synchronously, not in a later microtask. Cache
 // the promise before delegation so concurrent/reentrant close calls agree.
 const shutdown=()=>{
  if(closing)return closing;
  let resolve!:()=>void,reject!:(reason:unknown)=>void;
  closing=new Promise<void>((ok,fail)=>{resolve=ok;reject=fail;});
  try{Promise.resolve(close()).then(resolve,reject);}catch(error){reject(error);}
  return closing;
 };
 return Object.freeze({records:Object.freeze(table),directory:input.directory,close:shutdown});
}
