import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runtimeGrantRoles,runtimeLogins} from '../scripts/check-live-neon-roles.mjs';
import {productionRolePrivilegeAuditSql,assessProductionPrivilegeRows,disposablePrivilegeAuditJsonSql,assessDisposablePrivilegeRows} from '../scripts/audit-production-pg-privileges.mjs';
const scopes=Object.keys(runtimeGrantRoles);
function rows(){return scopes.map(purpose=>({
 database_name:'nexustalent',purpose,login_role:runtimeLogins[purpose],grant_role:runtimeGrantRoles[purpose],
 can_login:true,inherits:true,superuser:false,bypass_rls:false,can_create_role:false,can_create_db:false,replication:false,
 grant_can_login:false,grant_elevated:false,grant_parent_memberships:0,has_membership_admin_option:false,
 inherits_expected_grant:true,total_direct_memberships:1,
 owner_member:false,table_owner:false,dangerous_table_privilege:false,dangerous_column_privilege:false,unexpected_app_role_count:0,forced_rls:true,
 function_only_record_access:false,identity_direct_table_access:false,offline_operator_access:false,expected_function_access:true,
 direct_role_memberships:[runtimeGrantRoles[purpose]]
}));}
test('SQL catalog query is read-only, scoped and includes every expected runtime role',()=>{
 const sql=productionRolePrivilegeAuditSql();
 assert.match(sql,/FROM pg_auth_members/);assert.match(sql,/LEFT JOIN pg_roles/);
 assert.match(sql,/m\.member=gr\.oid\) AS grant_parent_memberships/);
 assert.match(sql,/m\.admin_option\) AS has_membership_admin_option/);
 assert.match(sql,/gr\.rolbypassrls/);
 assert.match(sql,/c\.relrowsecurity AND c\.relforcerowsecurity/);
 assert.match(sql,/has_table_privilege/);
 assert.doesNotMatch(sql,/\b(CREATE|ALTER|DROP|INSERT|DELETE|UPDATE|REVOKE|GRANT|CALL)\s+(?:TABLE|ROLE|FUNCTION|SCHEMA|INTO|FROM|\w)/i);
 for(const purpose of scopes){assert.ok(sql.includes(runtimeLogins[purpose]));assert.ok(sql.includes(runtimeGrantRoles[purpose]));}
});
test('complete synthetic results still do not attest provider, approval or cutover',()=>{
 const a=assessProductionPrivilegeRows(rows());
 assert.deepEqual(a.blockers,['PROVIDER_ATTESTATION_AND_NEGATIVE_TESTS_REQUIRED']);
 assert.equal(a.auditedScopes,17);assert.equal(a.authorizesCutover,false);assert.equal(a.executesSql,false);assert.equal(a.writes,0);
});
test('missing, duplicate, spoofed role names and metadata leaks fail closed',()=>{
 const v=rows();
 for(const changed of [
  v.slice(0,-1),
  [...v,v[0]],
  v.map((r,i)=>i===0?{...r,login_role:'nexustalent_owner'}:r),
  v.map((r,i)=>i===0?{...r,token:'PRIVATE_VALUE'}:r),
  v.map((r,i)=>i===0?{...r,database_name:'postgres'}:r)
 ]){const a=assessProductionPrivilegeRows(changed);assert.ok(a.blockers.length>1);assert.ok(!JSON.stringify(a).includes('PRIVATE_VALUE'));}
});
test('owner membership, excessive grants, unsafe flags and disabled RLS are rejected',()=>{
 const c=rows();
 for(const change of [
  {owner_member:true},{table_owner:true},{dangerous_table_privilege:true},{forced_rls:false},
  {superuser:true},{bypass_rls:true},{can_create_role:true},{can_create_db:true},
  {replication:true},{can_login:false},{inherits:false},
  {grant_can_login:true},{inherits_expected_grant:false},{total_direct_memberships:2},
  {function_only_record_access:true},{identity_direct_table_access:true},{expected_function_access:false},
  {direct_role_memberships:[runtimeGrantRoles.reader,'nexustalent_owner']},
  {direct_role_memberships:[runtimeGrantRoles.reader,'neon_superuser']}
 ]){
  const changed=c.map((r,i)=>i===0?{...r,...change}:r);
  const a=assessProductionPrivilegeRows(changed);
  assert.ok(a.blockers.length>1,JSON.stringify(change));
 }
});

test('guarded disposable role fixture maps all 17 grant purposes with no secrets',async()=>{
 const source=await readFile('db/neon/tests/production_role_shape_rehearsal.sql','utf8');
 assert.match(source,/current_database\(\) <> 'nexustalent_ci'/);
 assert.match(source,/current_user <> 'postgres'/);
 assert.match(source,/inet_server_addr\(\)/);
 assert.match(source,/inet '172\.16\.0\.0\/12'/);
 assert.match(source,/inet_server_addr\(\) IS NULL/);
 assert.match(source,/current_user <> 'postgres'/);
 assert.match(source,/PASSWORD NULL/);
 assert.match(source,/WITH INHERIT TRUE/);
 for(const purpose of scopes){
  assert.ok(source.includes("'nexustalent_app_"+purpose+"'"),purpose);
  assert.ok(source.includes("'"+runtimeGrantRoles[purpose]+"'"),purpose);
 }
 assert.doesNotMatch(source,/synthetic-.*password|PASSWORD '[^']+'/i);
});
test('disposable catalog query is only a JSON SELECT wrapper, never a role operation',()=>{
 const sql=disposablePrivilegeAuditJsonSql();
 assert.match(sql,/^SELECT COALESCE\(json_agg\(row_to_json\(a\)\)/);
 assert.match(sql,/FROM \(WITH expected/);
 assert.match(sql,/pg_auth_members/);
 assert.doesNotMatch(sql,/\b(?:CREATE|ALTER|DROP|GRANT|REVOKE|INSERT|UPDATE|DELETE)\s+(?:ROLE|TABLE|USER|ON|INTO)\b/i);
});
test('disposable privilege rehearsal is never accepted as production attestation',()=>{
 const x=rows().map(r=>({...r,database_name:'nexustalent_ci'}));
 const ci=assessDisposablePrivilegeRows(x);
 assert.deepEqual(ci.blockers,['PROVIDER_ATTESTATION_AND_NEGATIVE_TESTS_REQUIRED']);
 assert.equal(ci.auditedScopes,17);
 assert.equal(ci.authorizesCutover,false);
 assert.equal(ci.productionAuthorized,false);
 const production=assessProductionPrivilegeRows(x);
 assert.ok(production.blockers.includes('WRONG_SQL_ROLE_OR_DATABASE'));
});
test('disposable privilege audit still rejects owner grants, bypass RLS and extra memberships',()=>{
 for(const change of [{superuser:true},{bypass_rls:true},{direct_role_memberships:['neon_superuser']},
                      {grant_can_login:true},{function_only_record_access:true},{expected_function_access:false},
                      {total_direct_memberships:2},{owner_member:true},{forced_rls:false}]){
  const x=rows().map(r=>({...r,database_name:'nexustalent_ci'}));
  Object.assign(x[0],change);
  const ci=assessDisposablePrivilegeRows(x);
  assert.ok(ci.blockers.length>1,JSON.stringify(change));
  assert.equal(ci.productionAuthorized,false);
 }
});

test('both audit modes reject indirect memberships, elevated grant roles, delegated administration and missing evidence',()=>{
 for(const mode of [assessProductionPrivilegeRows,assessDisposablePrivilegeRows]){
  for(const change of [{grant_parent_memberships:1},{grant_elevated:true},{has_membership_admin_option:true},{grant_parent_memberships:undefined},{grant_elevated:undefined},{has_membership_admin_option:undefined}]){
   const x=rows().map(r=>({...r,database_name:mode===assessDisposablePrivilegeRows?'nexustalent_ci':'nexustalent'}));
   Object.assign(x[0],change);
   assert.ok(mode(x).blockers.includes('UNSAFE_SQL_GRANT_CHAIN'),JSON.stringify(change));
  }
 }
});

test('all runtime scopes must be denied identity table and offline operator privileges',()=>{
 const sql=productionRolePrivilegeAuditSql();
 for(const fn of ['issue_enrollment','cancel_enrollment','recover_ordinary_credential'])assert.ok(sql.includes('nexustalent_identity.'+fn+'('));
 assert.ok(sql.includes("ns.nspname='nexustalent_identity'"));
 assert.ok(sql.includes('has_any_column_privilege(r.oid,ic.oid'));
 for(const mode of [assessProductionPrivilegeRows,assessDisposablePrivilegeRows]){
  for(const purpose of scopes){
   for(const value of [true,undefined]){
    const x=rows().map(r=>({...r,database_name:mode===assessDisposablePrivilegeRows?'nexustalent_ci':'nexustalent'}));
    x.find(r=>r.purpose===purpose).offline_operator_access=value;
    assert.ok(mode(x).blockers.includes('OFFLINE_OPERATOR_BOUNDARY_UNSAFE'));
   }
  }
 }
});

// NT-CON-02.3: retain independent auditor coverage in the existing suite.
{
const scopes=Object.keys(runtimeGrantRoles);
const hold='PROVIDER_ATTESTATION_AND_NEGATIVE_TESTS_REQUIRED';
const fixture=db=>scopes.map(purpose=>({database_name:db,purpose,login_role:runtimeLogins[purpose],grant_role:runtimeGrantRoles[purpose],can_login:true,inherits:true,superuser:false,bypass_rls:false,can_create_role:false,can_create_db:false,replication:false,grant_can_login:false,grant_elevated:false,grant_parent_memberships:0,has_membership_admin_option:false,inherits_expected_grant:true,total_direct_memberships:1,owner_member:false,table_owner:false,dangerous_table_privilege:false,dangerous_column_privilege:false,unexpected_app_role_count:0,function_only_record_access:false,identity_direct_table_access:false,offline_operator_access:false,expected_function_access:true,forced_rls:true,direct_role_memberships:[runtimeGrantRoles[purpose]]}));
const modes=[['production',assessProductionPrivilegeRows,'nexustalent'],['disposable',assessDisposablePrivilegeRows,'nexustalent_ci']];
function unchangedHold(result){assert.equal(result.authorizesMigration,false);assert.equal(result.authorizesCutover,false);assert.equal(result.executesSql,false);assert.equal(result.writes,0);assert.ok(result.blockers.includes(hold));}
test('SQL preserves all expected identities, adds catalog-only column and exact literal prefix roster checks',()=>{const q=productionRolePrivilegeAuditSql();assert.match(q,/has_any_column_privilege\(r.oid,c.oid,'REFERENCES'\) END AS dangerous_column_privilege/);assert.match(q,/starts_with\(extra.rolname::text,'nexustalent_app_'\)/);assert.match(q,/NOT EXISTS\(SELECT 1 FROM expected x WHERE x.login_role=extra.rolname::text\)/);for(const scope of scopes){assert.ok(q.includes(runtimeGrantRoles[scope]));assert.ok(q.includes(runtimeLogins[scope]));}assert.equal(q.includes(';'),false);assert.ok(disposablePrivilegeAuditJsonSql().includes(q));});
for(const [label,mode,db] of modes){
 test(label+' baseline remains hold',()=>{const r=mode(fixture(db));assert.deepEqual(r.blockers,[hold]);assert.equal(r.auditedScopes,17);unchangedHold(r);});
 for(const scope of scopes){
  test(label+' '+scope+' rejects effective column REFERENCES',()=>{const x=fixture(db);x.find(r=>r.purpose===scope).dangerous_column_privilege=true;const r=mode(x);assert.ok(r.blockers.includes('EXCESS_SQL_COLUMN_PRIVILEGE'));unchangedHold(r);});
 }
 for(const [field,values,blocker] of [['dangerous_column_privilege',[null,undefined,0,'false'],'EXCESS_SQL_COLUMN_PRIVILEGE'],['unexpected_app_role_count',[1,-1,null,undefined,'0',false],'UNRECONCILED_SQL_RUNTIME_ROLES']]){
  for(const [i,value] of values.entries())test(label+' '+field+' unsafe value '+i,()=>{const x=fixture(db);x[0][field]=value;const r=mode(x);assert.ok(r.blockers.includes(blocker));unchangedHold(r);});
 }
 test(label+' preserves earlier grant chain and offline operator denials',()=>{for(const patch of [{grant_elevated:true},{grant_parent_memberships:1},{has_membership_admin_option:true},{offline_operator_access:true},{identity_direct_table_access:true},{forced_rls:false},{owner_member:true},{total_direct_memberships:2}]){const x=fixture(db);Object.assign(x[0],patch);const r=mode(x);assert.ok(r.blockers.length>1);unchangedHold(r);}});
 test(label+' refuses wrong database and unknown result metadata',()=>{const x=fixture(db);x[0].database_name='other';x[1].secret='NOT_A_REAL_SECRET';const r=mode(x);assert.ok(r.blockers.includes('WRONG_SQL_ROLE_OR_DATABASE'));assert.ok(r.blockers.includes('UNSAFE_SQL_AUDIT_RESULT'));assert.ok(!JSON.stringify(r).includes('NOT_A_REAL_SECRET'));unchangedHold(r);});
}
}
