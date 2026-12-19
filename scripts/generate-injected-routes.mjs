import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
export const expectedBlob='8e229b7f0a35c0c65060aabd8899c3f71ff4cb14';
export const gitBlobHash=bytes=>createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
export const methods=['readCareerEvidenceQueue','readEmployerAssessment','readStakeholderWorkspace','readStakeholderWorkspacePage','listRegistrationInstitutions','registerOwnStakeholder','readOwnAccount','checkTrustedRecruitmentRead','provisionCandidateProjection','executeRecruitmentTransition','executeTrustedProfileMutation','submitCareerEvidence','authorizeCommercialCampaign'];
export const expectedRoutes=['get /api/account/me','get /api/account/registration-institutions','get /api/workspace','get /api/workspace/page','post /api/account/register','get /api/recruitment/connectivity','post /api/commercial/razorpay/order','post /api/commercial/campaign-quote','post /api/commercial/razorpay/webhook','post /api/candidate-projections','get /api/assessment-evidence/:submissionId','get /api/career-evidence','post /api/career-evidence','post /api/recruitment/transitions','post /api/profile/mutations','post /api/gemini/parse-demand','post /api/gemini/match-insights'];
export const routeInventory=source=>[...source.matchAll(/\bapp\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)/g)].map(m=>`${m[1]} ${m[2]}`);
export const oldImport='import { DatastoreUnavailable, '+methods.join(', ')+', type RecruitmentTransitionAction, type TrustedProfileMutationAction } from "./trustedBackend";';
export const oldMount='export function mountStakeholderRoutes(app:Express,rateLimit:RequestHandler,verifyIdentity:RequestHandler,aiRateLimit:RequestHandler){';
// Pure structural transform: exposed separately for fixture tests. Only the hash-gated
// entrypoint below may generate a candidate from the reviewed repository source.
export function transformRouteStructure(source){
 if(source.split(oldImport).length!==2||source.split(oldMount).length!==2||routeInventory(source).join('|')!==expectedRoutes.join('|'))throw Error('Unexpected stakeholder contract');
 const importLine='import { DatastoreUnavailable, type RecruitmentTransitionAction, type TrustedProfileMutationAction, type createInjectedTrustedBackendRehearsal } from "./trustedBackendInjectedRehearsal";\nimport { bindStakeholderServiceRehearsal } from "./stakeholderServiceRehearsal";';
 const mount='export function createInjectedStakeholderMountRehearsal(service:ReturnType<typeof createInjectedTrustedBackendRehearsal>,env:NodeJS.ProcessEnv){\n const bound=bindStakeholderServiceRehearsal(service,env);\n return function mountStakeholderRoutes(app:Express,rateLimit:RequestHandler,verifyIdentity:RequestHandler,aiRateLimit:RequestHandler){\n const {'+methods.join(', ')+'}=bound;';
 const generated=source.replace(oldImport,importLine).replace(oldMount,mount)+'\n}\n';
 if(routeInventory(generated).join('|')!==expectedRoutes.join('|'))throw Error('Route inventory changed');
 return generated;
}
export function transformExactSource(source){
 if(gitBlobHash(Buffer.from(source))!==expectedBlob)throw Error('Unexpected authoritative stakeholderRoutes.ts blob');
 if(source.split('\n').length!==157)throw Error('Unexpected source line inventory');
 return transformRouteStructure(source);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==4)throw Error('Usage: node generate-injected-routes.mjs exact-stakeholderRoutes.ts output.ts');
 const generated=transformExactSource(await readFile(process.argv[2],'utf8'));
 await writeFile(process.argv[3],generated,{flag:'wx'});console.log('Generated test-only injected route candidate; original unchanged.');
}
