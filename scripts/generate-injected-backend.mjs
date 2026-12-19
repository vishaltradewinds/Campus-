import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
export const expectedBlob='f41bac56d2c08728f6e5accc6f7916b718d0bebd';
export const gitBlobHash=bytes=>createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
export const scopes=['reader','registrar','demand','institution','consent','assessment','offer','joining','verification','academic','evidence','disclosure','profile'];
export const api=['checkTrustedRecruitmentRead','readOwnAccount','registerOwnStakeholder','listRegistrationInstitutions','readStakeholderWorkspacePage','readStakeholderWorkspace','readCareerEvidenceQueue','closePostgresIntegrationStore','executeTrustedProfileMutation','submitCareerEvidence','authorizeCommercialCampaign','provisionCandidateProjection','readEmployerAssessment','executeRecruitmentTransition'];
export function transformExactSource(source){
 if(gitBlobHash(Buffer.from(source))!==expectedBlob)throw Error('Unexpected authoritative trustedBackend.ts blob');
 const l=source.split('\n'),s=(a,b)=>l.slice(a-1,b).join('\n');
 if(l.length!==800||!l[5].includes('gatedPostgresStore')||!l[45].startsWith('export class DatastoreUnavailable')||!l[275].startsWith('export async function closePostgresIntegrationStore')||!l[291].startsWith('export interface CandidateProjectionRequest')||!l[615].startsWith('export type RecruitmentTransitionAction'))throw Error('Unexpected source anchors');
 const functions=l.filter(x=>x.startsWith('export async function ')).map(x=>x.match(/^export async function (\w+)/)[1]);
 if(functions.join('|')!==api.join('|'))throw Error('Unexpected service export inventory');
 const imports=[s(1,4),"import {postgresDocumentPath,type PostgresTransaction,type createPostgresRecordStore,type createPostgresDirectory} from './postgresRecordStore';",s(22,23),"import {bindTrustedBackendRehearsal,type BackendComposition} from './trustedBackendBindingBoundary';"].join('\n');
 const types=[s(46,48),s(292,324),s(616,618)].join('\n');
 const declarations=scopes.map(x=>` const postgres${x[0].toUpperCase()+x.slice(1)}=bound.records.${x};`).join('\n');
 const header=`export function createInjectedTrustedBackendRehearsal(input:BackendComposition<Omit<ReturnType<typeof createPostgresRecordStore>,'close'>,Pick<ReturnType<typeof createPostgresDirectory>,'list'>>,env:NodeJS.ProcessEnv){\n const bound=bindTrustedBackendRehearsal(input,env);\n const postgresMode:boolean=true;\n const postgresDirectory=bound.directory;\n${declarations}\n const BASE='';`;
 const body=[s(31,40),"const nameOf=postgresDocumentPath;","async function request<T>(_url:string,_init:RequestInit={}):Promise<T>{throw new DatastoreUnavailable();}",s(58,275),'async function closePostgresIntegrationStore(){await bound.close();}',s(277,291),s(325,615),s(619,800)].join('\n').replace(/^export async function /gm,'async function ');
 return [imports,types,header,body,`return Object.freeze({${api.join(',')}});\n}\n`].join('\n');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==4)throw Error('Usage: node generate-injected-backend.mjs exact-trustedBackend.ts output.ts');
 const source=await readFile(process.argv[2],'utf8');const output=transformExactSource(source);await writeFile(process.argv[3],output,{flag:'wx'});console.log('Generated inert candidate; original unchanged.');
}
