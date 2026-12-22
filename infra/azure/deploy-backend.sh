#!/usr/bin/env bash
# Creates or updates the backend Container Apps (run by .github/workflows/deploy.yml after the images
# are pushed; works in Cloud Shell too with the same variables exported).
#
#   al-ai    AI engine, public HTTPS ingress; everything under /v1 needs X-Internal-Key, so only
#            AL-Core can use it (/health, /ready and /docs answer anyone)
#   al-core  AL-Core REST API, public HTTPS
#
# Why al-ai is not internal-only: our environment runs in the Container Apps "express" mode (Azure
# migrated it). Express has no service discovery between apps and no plain HTTP, and its internal
# ingress is only reachable through a VNet, which this environment has none of. An internal al-ai
# was therefore unreachable for al-core (December 2026: 404 from Azure, then a TLS hostname error
# on the .internal address). See docs/deploy.md, "AI engine ingress".
#
# Both scale to zero when idle, so they stay inside the Container Apps free grant
# (the first request after a pause takes a few seconds longer).
#
# Optional parts of AL-Core, switched on by their secrets (docs/deploy.md, "Payments" and "Blockchain"):
#   payments    STRIPE_SECRET_KEY + STRIPE_PUBLISHABLE_KEY + STRIPE_WEBHOOK_SECRET (test mode only)
#   blockchain  CHAIN_OPERATOR_PRIVATE_KEY + CHAIN_REF_SALT + CHAIN_NOTE_HOLDER, and the contracts'
#               chain/deployments/deployment.<CHAIN_ID>.json committed (80002 Polygon Amoy, 137 Polygon mainnet)
# Without them the endpoints answer 503 and everything else works.
set -euo pipefail

: "${RG:?}" "${ACA_ENV:?}" "${ACR_NAME:?}" "${PULL_IDENTITY:?}" "${API_IMAGE:?}" "${AI_IMAGE:?}"
: "${INTERNAL_API_KEY:?set the INTERNAL_API_KEY secret}"
: "${FIREBASE_SERVICE_ACCOUNT_JSON:?set the FIREBASE_SERVICE_ACCOUNT_JSON secret}"
API_APP="${API_APP:-al-core}"
AI_APP="${AI_APP:-al-ai}"
WEB_APP="${WEB_APP:-al-web}"
FIRESTORE_DATABASE="${FIRESTORE_DATABASE:-default}"

# shellcheck source=infra/azure/lib.sh
source "$(dirname "$0")/lib.sh"

# CORS: AL-Web's address (al-web.<environment domain>), unless given explicitly as a JSON list
WEB_ORIGINS="${WEB_ORIGINS:-[\"https://$WEB_APP.$(aca_domain)\"]}"

# Optional secrets: Container Apps rejects empty values, so only add the ones that are set
ai_secrets=("internal-key=$INTERNAL_API_KEY")
ai_env=("INTERNAL_API_KEY=secretref:internal-key" "ENVIRONMENT=production")
[ -n "${HF_TOKEN:-}" ] && ai_secrets+=("hf-token=$HF_TOKEN") && ai_env+=("HF_TOKEN=secretref:hf-token")
[ -n "${GROQ_API_KEY:-}" ] && ai_secrets+=("groq-key=$GROQ_API_KEY") && ai_env+=("GROQ_API_KEY=secretref:groq-key")
[ -n "${GEMINI_API_KEY:-}" ] && ai_secrets+=("gemini-key=$GEMINI_API_KEY") && ai_env+=("GEMINI_API_KEY=secretref:gemini-key")

aca_deploy "$AI_APP" "$AI_IMAGE" external 8001 0.5 1.0Gi ai_secrets ai_env
AI_URL="https://$(aca_fqdn "$AI_APP")"
echo "AI engine: $AI_URL"

# compact JSON: one line, safe as a single CLI argument
SA_JSON=$(python3 -c "import json,sys; print(json.dumps(json.loads(sys.stdin.read()), separators=(',', ':')))" \
  <<<"$FIREBASE_SERVICE_ACCOUNT_JSON")
# shellcheck disable=SC2034  # both arrays are passed to aca_deploy by name
api_secrets=("internal-key=$INTERNAL_API_KEY" "firebase-sa=$SA_JSON")
# shellcheck disable=SC2034
api_env=(
  "RUN_MODE=prod"
  "FIRESTORE_PROD_DATABASE_NAME=$FIRESTORE_DATABASE"
  "FIREBASE_SERVICE_ACCOUNT_JSON=secretref:firebase-sa"
  "INTERNAL_API_KEY=secretref:internal-key"
  "AI_ENGINE_URL=$AI_URL"
  "CORS_ORIGINS=$WEB_ORIGINS"
  # behind the Container Apps proxy: rate limiting must see the caller's IP, not the proxy's
  "FORWARDED_ALLOW_IPS=*"
)

# Payments (Stripe). Test mode only: AL-Core runs with RUN_MODE=prod here, which would accept live
# keys, and this is a student demo. All three are needed: without the webhook secret a payment
# would stay "pending" forever, because Stripe's webhook is what marks it paid or failed.
if [ -n "${STRIPE_SECRET_KEY:-}${STRIPE_PUBLISHABLE_KEY:-}${STRIPE_WEBHOOK_SECRET:-}" ]; then
  if [ -z "${STRIPE_SECRET_KEY:-}" ] || [ -z "${STRIPE_PUBLISHABLE_KEY:-}" ] || [ -z "${STRIPE_WEBHOOK_SECRET:-}" ]; then
    echo "::warning title=Payments stay off::set all three: STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET"
  else
    case "$STRIPE_SECRET_KEY" in sk_test_* | rk_test_*) ;; *)
      echo "STRIPE_SECRET_KEY must be a test-mode key (sk_test_... or rk_test_...)" >&2; exit 1 ;; esac
    case "$STRIPE_PUBLISHABLE_KEY" in pk_test_*) ;; *)
      echo "STRIPE_PUBLISHABLE_KEY must be a test-mode key (pk_test_...)" >&2; exit 1 ;; esac
    case "$STRIPE_WEBHOOK_SECRET" in whsec_*) ;; *)
      echo "STRIPE_WEBHOOK_SECRET must be the webhook's signing secret (whsec_...)" >&2; exit 1 ;; esac
    api_secrets+=("stripe-key=$STRIPE_SECRET_KEY" "stripe-webhook=$STRIPE_WEBHOOK_SECRET")
    api_env+=(
      "STRIPE_SECRET_KEY=secretref:stripe-key"
      "STRIPE_PUBLISHABLE_KEY=$STRIPE_PUBLISHABLE_KEY" # public by design: it goes to the app
      "STRIPE_WEBHOOK_SECRET=secretref:stripe-webhook"
    )
    echo "Payments: on (Stripe test mode)"
  fi
fi

# Blockchain (Polygon Amoy testnet by default). The workflow copies the committed
# chain/deployments/deployment.<id>.json into the AL-Core image; this switches it on.
CHAIN_ID="${CHAIN_ID:-80002}"
case "$CHAIN_ID" in
  # not publicnode.com: on mainnet it answers 403 for a transaction that is not mined yet
  137) chain_rpc_default=https://polygon.drpc.org ;;
  *) chain_rpc_default=https://polygon-amoy-bor-rpc.publicnode.com ;;
esac
chain_deployment="chain/deployments/deployment.$CHAIN_ID.json"
if [ -n "${CHAIN_OPERATOR_PRIVATE_KEY:-}" ]; then
  if [ ! -f "$chain_deployment" ]; then
    echo "::warning title=Blockchain stays off::$chain_deployment is not in the repository; deploy the contracts first (chain/README.md)"
  elif [ -z "${CHAIN_REF_SALT:-}" ] || [ -z "${CHAIN_NOTE_HOLDER:-}" ]; then
    echo "::warning title=Blockchain stays off::set the CHAIN_REF_SALT secret and the CHAIN_NOTE_HOLDER variable"
  else
    api_secrets+=(
      "chain-key=$CHAIN_OPERATOR_PRIVATE_KEY"
      "chain-salt=$CHAIN_REF_SALT"
      # may carry a provider's API key (Alchemy, Infura), so it is a secret too
      "chain-rpc=${CHAIN_RPC_URL:-$chain_rpc_default}"
    )
    api_env+=(
      "CHAIN_RPC_URL=secretref:chain-rpc"
      "CHAIN_DEPLOYMENT_FILE=/app/src/blockchain/deployments/deployment.$CHAIN_ID.json"
      "CHAIN_OPERATOR_PRIVATE_KEY=secretref:chain-key"
      "CHAIN_REF_SALT=secretref:chain-salt"
      "CHAIN_NOTE_HOLDER=$CHAIN_NOTE_HOLDER"
    )
    echo "Blockchain: on (chain $CHAIN_ID)"
  fi
fi

aca_deploy "$API_APP" "$API_IMAGE" external 8000 0.25 0.5Gi api_secrets api_env
API_URL="https://$(aca_fqdn "$API_APP")"
echo "AL-Core: $API_URL"

echo "Waiting for AL-Core (scaled to zero, first start can take a while)"
for _ in $(seq 1 30); do
  if curl -fsS --max-time 20 "$API_URL/health" >/dev/null 2>&1; then
    deps=$(curl -fsS --max-time 60 "$API_URL/health/dependencies") || deps='{}'
    echo "$deps"
    # A cold AI engine can time out once; anything else is worth a look, so say it in the run summary
    if ! python3 -c 'import json,sys; sys.exit(0 if json.loads(sys.argv[1]).get("ai_engine_client",{}).get("internal_key_accepted") else 1)' "$deps"; then
      echo "::warning title=AI engine not reachable from AL-Core::$(python3 -c 'import json,sys; print(json.loads(sys.argv[1]).get("ai_engine_client"))' "$deps")"
    fi
    exit 0
  fi
  sleep 10
done
echo "AL-Core did not answer /health in time: az containerapp logs show -n $API_APP -g $RG --follow" >&2
exit 1
