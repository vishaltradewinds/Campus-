#!/usr/bin/env bash
# Non-activating acceptance only. Generate the reviewed backend and routes in a
# temporary archive of this checkout, never in the active repository.
set -euo pipefail
ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
[[ -x node_modules/.bin/tsx && -x node_modules/.bin/tsc ]] || { echo 'Locked dependencies required' >&2; exit 2; }
[[ $(git rev-parse HEAD:server/trustedBackend.ts) == f41bac56d2c08728f6e5accc6f7916b718d0bebd ]]
[[ $(git rev-parse HEAD:server/stakeholderRoutes.ts) == 8e229b7f0a35c0c65060aabd8899c3f71ff4cb14 ]]
[[ $(git rev-parse HEAD:server/postgresConnectionBudget.ts) == 3b21be8f95c6dc4230ebbd9e71bc5f9a1306469d ]]
WORK=$(mktemp -d)
trap 'rm -rf -- "$WORK"' EXIT
mkdir "$WORK/src" "$WORK/home"
git archive HEAD | tar -xf - -C "$WORK/src"
cd "$WORK/src"
ln -s "$ROOT/node_modules" node_modules
# Explicit environment allowlist; no provider credentials, no production modes.
# This is not an OS-level network sandbox. Fixture HTTP is loopback only.
run() { env -i PATH="$PATH" HOME="$WORK/home" TMPDIR="$WORK" CI=1 NODE_ENV=test NEXUSTALENT_RUNTIME_COMPOSITION_REHEARSAL=1 NEXUSTALENT_PG_BINDING_REHEARSAL=1 "$@"; }
run node scripts/generate-injected-backend.mjs server/trustedBackend.ts server/trustedBackendInjectedRehearsal.ts
run node scripts/generate-injected-routes.mjs server/stakeholderRoutes.ts server/stakeholderRoutesInjectedRehearsal.ts
cp tests/fixtures/native-stakeholder-route-rehearsal.ts.fixture tests/native-stakeholder-route-rehearsal.test.ts
cp tests/fixtures/injected-backend-rehearsal.ts.fixture tests/injected-backend-rehearsal.test.ts
run ./node_modules/.bin/tsc --noEmit
run ./node_modules/.bin/tsx --test tests/combined-composition.test.ts tests/native-stakeholder-route-rehearsal.test.ts tests/injected-backend-rehearsal.test.ts
echo 'INJECTED_RUNTIME_FIXTURE_ACCEPTANCE_COMPLETE; native PostgreSQL, institutional and independent approval still required.'
