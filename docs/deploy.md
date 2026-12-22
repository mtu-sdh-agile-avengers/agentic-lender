# Deploy and CI/CD

Free for students: GitHub Actions (public repo), Azure for Students, Firebase Spark.

```
GitHub ── CI (every PR) ── tests, builds, Docker smoke test
   │
   └── Deploy (manual) ──► Azure for Students
                             ├─ Container Apps: al-web ........ AL-Web (nginx, public HTTPS)
                             ├─ Container Apps: al-core ....... AL-Core (public HTTPS)
                             ├─ Container Apps: al-ai ......... AI engine (/v1 needs the internal key)
                             └─ Container Registry ............ images
                         ──► GitHub Releases .................. AL-Mobile APK
Firebase (agentic-lender) .... sign-in (Auth) + database (Firestore), as before
```

## What it costs

Nothing, as long as it stays a student demo:

| Piece | Free because |
|-------|--------------|
| GitHub Actions | free on public repositories |
| Container Apps | always-free grant (180,000 vCPU-s, 360,000 GiB-s, 2 M requests a month); all three apps scale to zero when idle |
| Container Registry | Standard registry free for 12 months in Azure for Students |
| Anything else | paid from the $100 Azure for Students credit; no credit card, so no surprise bill. When the credit or the year runs out, Azure stops the services until the subscription is renewed |
| Firebase | Spark plan for Auth; Firestore within its free quota |

Trade-off of scale to zero: the first request after ~5 idle minutes takes a few extra seconds.
Check spending any time in the Azure portal → Cost Management.

## CI: `.github/workflows/ci.yml`

Runs on every pull request and every push to `main`, in parallel:

| Job | What |
|-----|------|
| AI engine · tests | `pytest` on Python 3.11 |
| AL-Core · tests | `uv sync --frozen` + `pytest` on Python 3.14 |
| AL-Web · build | `npm ci` + `vite build` on Node 24 |
| AL-Mobile · build + unit tests | `assembleDebug testDebugUnitTest`; the APK is attached to the run for 7 days |
| Docker stack · smoke test | `docker compose up` (emulators), seeds the demo accounts, then `infra/ci/smoke-test.sh`: sign-in for all three roles → AL-Core `/users/me`, and AL-Core → AI engine with the shared key and the model loaded |

No secrets are needed for CI.

## One-time setup (≈15 minutes)

### 1. Azure for Students

Sign up at <https://azure.microsoft.com/free/students> with your MTU email (no credit card).

### 2. Create the Azure resources

Open <https://shell.azure.com> (Bash) and run:

```bash
git clone https://github.com/mtu-sdh-agile-avengers/agentic-lender.git
cd agentic-lender && git switch feat/ALG4-XXX-integration
bash infra/azure/setup.sh
```

Azure for Students only allows a few regions. If a step fails with `RequestDisallowedByAzure` or
`RequestDisallowedByPolicy`, list the allowed ones and run again with one of them (safe to re-run):

```bash
az policy assignment list --disable-scope-strict-match \
  --query "[].parameters.listOfAllowedLocations.value" -o json
LOCATION=swedencentral bash infra/azure/setup.sh
```

Our subscription allows `francecentral` (the default), `switzerlandnorth`, `belgiumcentral`,
`germanywestcentral` and `denmarkeast`. That is also why AL-Web is a container app and not an
Azure Static Web App: Static Web Apps exists in none of those regions.

The script prints the values for step 3.

### 3. GitHub environment `production`

Repo → Settings → Environments → New environment → `production` (needs repo admin).
Optionally add yourself as a required reviewer, so every deploy waits for a click.

**Variables** (printed by the script, plus the Firebase web app config):

| Name | Value |
|------|-------|
| `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | from the script |
| `AZURE_RESOURCE_GROUP`, `AZURE_CONTAINERAPPS_ENV`, `AZURE_ACR_NAME`, `AZURE_PULL_IDENTITY` | from the script |
| `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_APP_ID` | Firebase Console → Project settings → Your apps → Web app |
| `CHAIN_NOTE_HOLDER` | optional, blockchain: the admin wallet's address (see [Blockchain](#6-blockchain-polygon-amoy)) |
| `CHAIN_ID` | optional, blockchain: `80002` (Polygon Amoy) when not set; `137` for Polygon mainnet |

**Secrets:**

| Name | Value |
|------|-------|
| `FIREBASE_SERVICE_ACCOUNT_JSON` | the whole content of `api/secrets/service-account.json` |
| `INTERNAL_API_KEY` | a new random value, e.g. `python -c "import secrets; print(secrets.token_urlsafe(32))"` (not the dev default) |
| `GOOGLE_SERVICES_JSON` | the whole content of `mobile/app/google-services.json` |
| `HF_TOKEN`, `GROQ_API_KEY`, `GEMINI_API_KEY` | optional; without an LLM key the AI committee gives no final recommendation |
| `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` | optional, all three or none: see [Payments](#5-payments-stripe-test-mode) |
| `CHAIN_OPERATOR_PRIVATE_KEY`, `CHAIN_REF_SALT`, `CHAIN_RPC_URL` | optional: see [Blockchain](#6-blockchain-polygon-amoy) (`CHAIN_RPC_URL` only for a provider other than the public Amoy RPC) |

With the GitHub CLI, from the repo folder:

```bash
gh secret set FIREBASE_SERVICE_ACCOUNT_JSON --env production < api/secrets/service-account.json
gh secret set GOOGLE_SERVICES_JSON --env production < mobile/app/google-services.json
gh secret set INTERNAL_API_KEY --env production --body "$(python -c 'import secrets; print(secrets.token_urlsafe(32))')"
```

Azure login uses OIDC: no Azure password or key is stored in GitHub, and only jobs in the
`production` environment of this repo can log in.

### 4. Firebase Console

- Authentication → Sign-in method: **Email/Password** enabled
- Authentication → Settings → Authorized domains: add the web address printed by the script
  (`al-web.<environment domain>`)
- Demo accounts in the real project, once (from your machine, `FIREBASE_MODE=cloud` in `.env`):
  `docker compose run --rm seed python -m src.scripts.seed_demo_accounts --cloud`

### 5. Payments (Stripe test mode)

Optional. Without it the payment endpoints answer 503 and everything else works.

1. Stripe Dashboard, **test mode** → Developers → API keys: `sk_test_...` and `pk_test_...` go into
   the secrets `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY`. The deploy refuses live keys.
2. Developers → Webhooks → add an endpoint:
   - URL: `https://al-core.<environment domain>/api/v1/payments/webhooks/stripe`
   - events (the five AL-Core handles): `payment_intent.succeeded`, `payment_intent.payment_failed`,
     `payment_intent.canceled`, `charge.succeeded`, `charge.refunded`
3. The endpoint's signing secret (`whsec_...`) goes into `STRIPE_WEBHOOK_SECRET`. It differs from
   the one `stripe listen` prints locally.

All three are needed: the webhook is what marks a payment paid or failed. Test cards:
`4242 4242 4242 4242`, any future date, any CVC.

### 6. Blockchain (Polygon Amoy)

Optional. Without it settlement answers 503 and everything else works. The local Hardhat chain is
not an option on Azure: it forgets everything when the container restarts, and in the express
environment its JSON-RPC (with publicly known dev keys) would be open to the internet. So Azure
uses Polygon's public testnet, Amoy: free test POL, and every record is visible on
[amoy.polygonscan.com](https://amoy.polygonscan.com) (AL-Web links there).

Once, from your machine (Docker is enough, no Node.js needed); details in `chain/README.md`:

1. Two wallets: `docker compose run --rm --no-deps chain sh -c "npm install --no-audit --no-fund && node scripts/new-wallets.mjs"`.
   Keep both keys in a password manager.
2. Test POL for both addresses from a faucet: 0.15 POL in the admin wallet for the deployment, and
   some in the AL-Core wallet, which pays about 0.035 POL for every approved loan.
3. Deploy the contracts with `npm run deploy:amoy` (chain/README.md), then commit
   `chain/deployments/deployment.80002.json` (addresses and ABIs, no secrets).
4. GitHub, environment `production`:
   - secret `CHAIN_OPERATOR_PRIVATE_KEY`: the AL-Core wallet's key
   - secret `CHAIN_REF_SALT`: a new random value, e.g.
     `python -c "import secrets; print(secrets.token_urlsafe(32))"`. **Never change it** once loans
     are on-chain: borrower and officer references are hashed with it.
   - variable `CHAIN_NOTE_HOLDER`: the admin wallet's address
   - secret `CHAIN_RPC_URL`: only for a provider such as Alchemy; the public
     `https://polygon-amoy-bor-rpc.publicnode.com` is used otherwise

**Polygon mainnet instead.** Amoy faucets often want a balance on Ethereum mainnet. When they refuse,
the same contracts run on Polygon mainnet for a few cents: deploy with `npm run deploy:polygon`
(chain/README.md), commit `chain/deployments/deployment.137.json` and set the variable `CHAIN_ID` to
`137`; the wallets, secrets and `CHAIN_NOTE_HOLDER` work the same way. The records are then public and
permanent: loan amount, rate and term in plain numbers, everything about people only as salted
hashes. Use demo loans only.

The deploy copies `chain/deployments/deployment.<CHAIN_ID>.json` into the AL-Core image and switches the
blockchain on. `/health/dependencies` then shows `"blockchain": {"configured": true, ...}` with the
AL-Core wallet's balance; top it up from a faucet when it runs low. The admin key is not needed on
Azure.

## Deploying

Actions → **Deploy (Azure)** → Run workflow → pick the branch → tick what to deploy.

`workflow_dispatch` buttons only appear once the workflow file is on the default branch (`main`).
Until then, deploy any branch by pushing a tag:

```bash
git tag deploy-2026-11-20 && git push origin deploy-2026-11-20
```

The run ends with the addresses:

- **Web**: `https://al-web.<random>.francecentral.azurecontainerapps.io`
- **AL-Core**: `https://al-core.<random>.francecentral.azurecontainerapps.io` (`/docs/swagger`, `/health/dependencies`)
- **APK**: GitHub → Releases → `mobile-<run number>` (pre-release). Android: allow installing from
  this source; uninstall an older demo build first if it refuses to update.

The AI engine has a public address too, but everything under `/v1` (valuations, committee, risk,
market) needs the `X-Internal-Key` that only AL-Core has; without it the answer is 401. See below.

### AI engine ingress

The plan was an internal-only AI engine. It does not work in our environment: Azure migrated it to
the Container Apps **express** mode, and express has no service discovery between apps
(`http://al-ai` does not resolve), no plain HTTP (`allowInsecure` is refused), and internal ingress
only through a VNet, which this environment does not have. With an internal al-ai, AL-Core got 404
from Azure on the public address and a TLS hostname error on `al-ai.internal.<domain>`.

So `deploy-backend.sh` deploys al-ai with external ingress (and sets the ingress type on every
deploy), and AL-Core calls it at its public HTTPS address. Check it after a deploy:

```bash
curl https://al-core.<random>.francecentral.azurecontainerapps.io/health/dependencies
# "ai_engine_client": {"reachable": true, "internal_key_accepted": true, "model_loaded": true, ...}
```

The first call after an idle period can say `ReadTimeout` while the AI engine starts; ask again.
If the deploy log shows the warning "AI engine not reachable from AL-Core" twice in a row, look
at `az containerapp show -n al-ai -g agentic-lender-rg --query properties.configuration.ingress`.

## Operating it

```bash
az containerapp logs show -n al-core -g agentic-lender-rg --follow   # live logs
az containerapp logs show -n al-ai   -g agentic-lender-rg --follow
az containerapp revision list -n al-core -g agentic-lender-rg -o table
```

Roll back: run the deploy workflow on an older commit (each deploy is tagged with its commit SHA).

"Re-run" of a deploy keeps its run number, so the mobile job replaces the APK of that run's release
(`mobile-<run number>`) instead of creating a new one. "Run workflow" starts a new number.

Production settings differ from Docker Compose: AL-Core runs with `RUN_MODE=prod` (real Firebase,
rate limiting on), and the AI engine key is the `INTERNAL_API_KEY` secret.
