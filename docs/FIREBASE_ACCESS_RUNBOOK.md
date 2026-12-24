# NexusTalent Firebase Access Runbook

**Purpose:** operate and qualify the existing Firebase Authentication + Cloud Firestore architecture without the ChatGPT Firebase connector.
**Repository:** `vishaltradewinds/Campus-`
**Current release posture:** production HOLD; no provider billing or deployment changes are authorized by this runbook.

## 1. Supported access paths

Use the path appropriate to the task:

| Task | Access path | Scope |
|---|---|---|
| Firestore Security Rules and Auth integration tests | Firebase Local Emulator Suite | Synthetic local/CI data only; no production project access |
| Local trusted-backend integration | Google Application Default Credentials (ADC) | Only the explicitly selected non-production project |
| Hosted trusted-backend runtime | Host workload identity where supported; otherwise a dedicated least-privilege service-account secret | Non-production project until live qualification is approved |

The application already uses Firebase Web SDK for browser auth/data and `google-auth-library` in `server/trustedBackend.ts` for server-owned Firestore REST operations. The server obtains its own Google access token. It must not elevate an end-user Firebase ID token into server-side Firestore credentials.

## 2. Emulator-only qualification (no Google account required)

From the repository root:

```bash
npm ci
npm install --no-save @firebase/rules-unit-testing@5.0.2
npm install --global firebase-tools
firebase emulators:exec --project nexustalent-rules-test --only auth,firestore "npm run test:firestore"
```

The production-gate workflow runs the same Auth/Firestore emulator test command with the explicit test-only project ID `nexustalent-rules-test`. The Firebase CLI project ID is deliberately not the configured application project (`quadratic-button-s8gvj`), so the rules test job cannot silently select the app project through a default project alias. The emulator ports are explicitly set in `firebase.json` (Auth `9099`, Firestore `8080`). Current checked-in workflow evidence is recorded in the PR and GitHub Actions run. Emulator tests use synthetic data and do not verify production IAM, deployed rules, indexes, quotas, billing or availability.

Use a demo project ID for manual emulator work where practical. Do not point un-emulated services at a real project: the Firebase CLI warns that services not emulated can still communicate with live resources.

## 3. Local trusted-backend access with ADC

For a developer workstation, install the Google Cloud CLI and authenticate with a dedicated Google identity that has access only to the intended non-production Firebase project:

```powershell
gcloud auth application-default login
$env:FIREBASE_PROJECT_ID = "<non-production-project-id>"
$env:FIREBASE_DATABASE_ID = "<configured-database-id>"
npm run dev
```

ADC credentials are local to the developer environment. Do not copy the ADC file into the repository, CI artifacts, chat, issue comments, or logs. Do not use a production project for routine development.

The backend calls Firestore REST with the `https://www.googleapis.com/auth/datastore` scope. The Google identity needs only the IAM permissions required for the exact server-owned document reads, queries, transactions and writes. Start from the narrowest applicable Firestore data role and validate denied administrative operations; do not grant Owner or Editor as a shortcut.

## 4. Hosted non-production runtime

Prefer host-provided workload identity / federation where the host supports it. If the selected host does not support workload identity, use a dedicated service account restricted to the non-production project and a narrowly scoped Firestore data role.

The current backend supports:
- `GOOGLE_SERVICE_ACCOUNT_JSON`: a server-only JSON credential supplied through the hosting provider's secret manager; or
- `GOOGLE_APPLICATION_CREDENTIALS`: a file path available only to the runtime process, using standard ADC discovery.

For a host secret, store the complete JSON only in the provider's encrypted secret/environment facility. Never commit it, expose it through `VITE_*`, put it in a build argument, print it, or send it in chat. Rotate/revoke it if exposure is suspected. Do not create a new cloud project or attach billing to enable this path.

Before configuring any hosted service, confirm the project, database, IAM principal, allowed operations, plan and billing state. This runbook does not authorize changes to Render service settings or secrets.

## 5. Security boundary: client rules vs server IAM

- Browser/mobile Firebase client SDK requests are governed by deployed Firestore Security Rules.
- Server Google-authenticated Firestore REST requests are authorized by Google Cloud IAM and bypass Firestore Security Rules.
- The trusted backend must therefore authenticate the end-user separately, derive the actor identity from a verified Firebase ID token, enforce role/ownership/consent/business rules in server code, and use a server-owned IAM principal for the actual Firestore transaction.
- Never accept a client-supplied actor UID as proof of identity. Never use a broad project Owner/Editor service account for the application.
- Keep service credentials and access tokens out of logs and responses.

The repository's trusted-backend tests include a regression proving the Firestore Authorization header uses the server credential rather than the end-user Firebase ID token. This is a code-level test, not a live IAM proof.

## 6. Live qualification gates (still blocked)

Before any live non-production integration test:
1. Confirm the exact project ID and database ID with the owner.
2. Confirm project billing is still on the approved no-billing plan and no billing account is linked; do not change it.
3. Confirm the target database's quota eligibility and current usage.
4. Confirm the exact service identity and least-privilege IAM grants.
5. Use synthetic records only, with a documented collection/path allowlist and cleanup plan.
6. Test read, transaction, write, rollback, token refresh, permission-denied behavior and audit evidence.
7. Verify actual reads/writes and usage in the provider console after the test.

If any billing, quota, project, identity or permission state is unknown, stop before live calls. No production reads/writes, index/rules deployment, billing activation, plan upgrade, merge or deployment is authorized by this runbook.

## 7. Current evidence and limitations

- The PR's exact candidate SHA and workflow result are the authoritative repository CI evidence; check the latest run before relying on it.
- Emulator authorization tests do not prove live project access, IAM, deployed rules, named-database free-tier eligibility, index deployment, production usage or billing.
- No Google credentials are stored in this repository. Do not add them.
- The Desktop Commander local inspection route is currently unavailable due to its monthly tool usage limit; no local ADC state has been inspected.
