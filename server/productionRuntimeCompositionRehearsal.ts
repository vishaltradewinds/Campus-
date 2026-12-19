import {runtimeScopes, type RuntimeScope} from './postgresConnectionBudget';

type RecordScope=Exclude<RuntimeScope,'directory'|'login'|'session'|'enrollment'>;
const recordScopes=runtimeScopes.filter((s):s is RecordScope=>!['directory','login','session','enrollment'].includes(s));
const recordMethods=['begin','read','readWorkspaceOffers','listWorkspaceRecords','commit','rollback'] as const;
type RecordMethod=typeof recordMethods[number];
type Fn=(...args:any[])=>any;
type RecordAdapter=Record<RecordMethod,Fn>;
type Credentials=Record<'login'|'logout'|'changePassword',Fn>;
type Bindings<R extends RecordAdapter,D extends {list:Fn},C extends Credentials,V extends Fn,E extends Fn>={
 records:(scope:RecordScope)=>R;directory:D;credentials:C;verify:V;enroll:E;close:()=>Promise<void>;
};
function requireMethods(value:unknown,methods:readonly string[]){
 if(!value||typeof value!=='object'||methods.some(k=>typeof (value as Record<string,unknown>)[k]!=='function'))throw Error('Incomplete scoped adapter');
}
/** Inert composition contract for the existing binding rehearsal, not a server or an authorization boundary.
 * The caller must supply disposable fixtures. No environment credential lookup, backend import,
 * listener, provider call, or datastore fallback occurs in this module itself.
 */
export async function createRuntimeCompositionRehearsal<R extends RecordAdapter,D extends {list:Fn},C extends Credentials,V extends Fn,E extends Fn>(
 makeBindings:()=>Promise<Bindings<R,D,C,V,E>>,env:NodeJS.ProcessEnv
){
 if(env.NODE_ENV!=='test'||env.NEXUSTALENT_RUNTIME_COMPOSITION_REHEARSAL!=='1'||env.NEXUSTALENT_PG_BINDING_REHEARSAL!=='1'||
 Object.entries(env).some(([k,v])=>!!v&&(k.startsWith('NEXUSTALENT_PROD_')||['DATABASE_URL','POSTGRES_URL','FIREBASE_AUTH_EMULATOR_HOST','FIRESTORE_EMULATOR_HOST','GOOGLE_APPLICATION_CREDENTIALS'].includes(k))))throw Error('Isolated runtime composition rehearsal only');
 const bindings=await makeBindings();
 let closing:Promise<void>|undefined;
 const close=()=>closing??=(Promise.resolve().then(()=>bindings.close()).catch(()=>{throw Error('Scoped composition closure incomplete');}));
 const assertOpen=()=>{if(closing)throw Error('Scoped composition closed');};
 const wrap=<F extends Fn>(fn:F,owner:unknown,cleanup=false)=>((...args:Parameters<F>)=>{if(!cleanup)assertOpen();return fn.apply(owner,args);}) as F;
 try{
  requireMethods(bindings,['records','close']);
  requireMethods(bindings.directory,['list']);requireMethods(bindings.credentials,['login','logout','changePassword']);
  if(typeof bindings.verify!=='function'||typeof bindings.enroll!=='function'||bindings.verify===bindings.enroll as unknown)throw Error('Invalid identity adapters');
  const raw=new Set<unknown>([bindings.directory,bindings.credentials]);
  if(raw.size!==2)throw Error('Aliased scoped adapter');
  const table={} as Record<RecordScope,Pick<R,RecordMethod>>;
  for(const scope of recordScopes){
   const store=bindings.records(scope);requireMethods(store,recordMethods);
   if(raw.has(store))throw Error('Aliased scoped adapter');raw.add(store);
   table[scope]=Object.freeze(Object.fromEntries(recordMethods.map(k=>[k,wrap(store[k],store,k==='rollback')])) as Pick<R,RecordMethod>);
  }
  const auth=Object.freeze({login:wrap(bindings.credentials.login,bindings.credentials),logout:wrap(bindings.credentials.logout,bindings.credentials),changePassword:wrap(bindings.credentials.changePassword,bindings.credentials),enroll:wrap(bindings.enroll,undefined)});
  return Object.freeze({records:Object.freeze(table),directory:Object.freeze({list:wrap(bindings.directory.list,bindings.directory)}),auth,verify:wrap(bindings.verify,undefined),close,
   qualification:Object.freeze({mode:'fixture-only',datastore:'postgres',recordScopes:recordScopes.length,identityAndDirectoryScopes:4,maximumConnectionsTarget:18,activatesRuntime:false,authorizesCutover:false,authorizesDeployment:false})});
 }catch{await close();throw Error('Scoped runtime composition rejected');}
}
