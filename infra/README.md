# PrepAloud Infrastructure (GCP + Cloudflare)

Modular Terraform configuration for deploying PrepAloud to Google Cloud Platform and routing `prepaloud.com` via Cloudflare DNS.

## What Terraform Provisions

| Module | GCP / Cloudflare Resource | Purpose |
| :--- | :--- | :--- |
| `artifact_registry` | Artifact Registry (Docker) | Stores `web`, `migrator`, and `agent` images, keeps last 10 versions |
| `database` | Cloud SQL PostgreSQL 17 + Secret Manager | Managed Postgres + auto-generated `DATABASE_URL` stored in Secret Manager (mounted over Cloud Run's built-in `/cloudsql` Unix socket — no VPC Connector cost) |
| `storage` | Private Cloud Storage bucket | Stores uploaded resumes and future interview audio recordings (public access blocked) |
| `livekit` | Compute Engine VM + Static IP + Firewall + Secret Manager + Cloudflare DNS | Self-hosted open-source LiveKit SFU + Caddy Layer4 automatic TLS & TURN/TLS on `livekit.prepaloud.com` / `turn.prepaloud.com` (100% on GCP credits, zero LiveKit Cloud dependency) |
| `web` | Cloud Run v2 Service + `db-migrate` Job + IAM | Serves Next.js (`web/Dockerfile`), scales to zero when idle, runs Drizzle migrations, and dispatches voice rooms |
| `agent` | Private Cloud Run v2 Service (`cpu_idle = false`, `min = 1`) | Runs the Python LiveKit Gemini voice interviewer (`agent/Dockerfile`), auto-deployed via Cloud Build |
| `domain` | Cloud Run Domain Mapping + Cloudflare v5 DNS | Maps `prepaloud.com` and `www.prepaloud.com` to Cloud Run with Google-managed TLS |

---

## Prerequisites

```bash
# Install Terraform (macOS)
brew tap hashicorp/tap && brew install hashicorp/tap/terraform

# Authenticate gcloud & Application Default Credentials
gcloud auth login
gcloud auth application-default login
gcloud config set project <YOUR_GCP_PROJECT_ID>
```

Create your environment config:

```bash
cd infra/terraform/environments/prod
cp terraform.tfvars.example terraform.tfvars
# Edit terraform.tfvars and set project_id (and region if needed)
```

---

## Step 1: Bootstrap Artifact Registry & Push Images

Create the Docker registry first:

```bash
cd infra/terraform/environments/prod
terraform init
terraform apply -target=google_project_service.apis -target=module.artifact_registry
```

Configure Docker auth and build/push **linux/amd64** images (required by Cloud Run when building on Apple Silicon):

```bash
# Run from the repository root
REGION="us-central1"
PROJECT_ID="<YOUR_GCP_PROJECT_ID>"
REPO="${REGION}-docker.pkg.dev/${PROJECT_ID}/prepaloud"

gcloud auth configure-docker "${REGION}-docker.pkg.dev"

# Build & push the Next.js production image
docker buildx build --platform linux/amd64 \
  -f web/Dockerfile --target runner \
  --build-arg NEXT_PUBLIC_APP_URL=https://prepaloud.com \
  --build-arg NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN="<YOUR_POSTHOG_PROJECT_TOKEN>" \
  --build-arg NEXT_PUBLIC_POSTHOG_HOST="https://us.i.posthog.com" \
  -t "${REPO}/web:latest" --push .

# Build & push the Drizzle migration runner image
docker buildx build --platform linux/amd64 \
  -f web/Dockerfile --target migrator \
  -t "${REPO}/migrator:latest" --push .
```

Update `infra/terraform/environments/prod/terraform.tfvars` with both image URIs:

```hcl
web_image      = "us-central1-docker.pkg.dev/<YOUR_GCP_PROJECT_ID>/prepaloud/web:latest"
migrator_image = "us-central1-docker.pkg.dev/<YOUR_GCP_PROJECT_ID>/prepaloud/migrator:latest"
```

---

## Step 2: Provision Cloud SQL, Cloud Run, & Run Migrations

```bash
cd infra/terraform/environments/prod
terraform apply
```

Run the Drizzle SQL migrations against Cloud SQL using the Cloud Run Job:

```bash
gcloud run jobs execute prepaloud-db-migrate-prod --region us-central1 --wait
```

Verify the default `*.run.app` URL printed by `terraform output web_service_url`:

```bash
curl "$(terraform output -raw web_service_url)/api/health"
```

---

## Step 3: Connect `prepaloud.com` on Cloudflare

1. **Verify domain ownership with Google (one-time):**
   - Run `gcloud domains verify prepaloud.com` (or open Google Search Console → Add property `prepaloud.com`).
   - Add the verification `TXT` record in Cloudflare DNS.
2. **Enable Cloud Run Domain Mapping & Cloudflare DNS in `terraform.tfvars`:**
   - Create a Cloudflare API Token scoped to **Zone → DNS → Edit** for `prepaloud.com`, and copy your **Zone ID** from the Cloudflare dashboard overview page.
   - Update `terraform.tfvars`:
     ```hcl
     enable_domain_mapping = true
     enable_cloudflare_dns = true
     cloudflare_zone_id    = "<YOUR_CLOUDFLARE_ZONE_ID>"
     cloudflare_proxied    = false # Keep false until Cloud Run issues its TLS cert
     ```
   - Apply:
     ```bash
     export CLOUDFLARE_API_TOKEN="<YOUR_CLOUDFLARE_API_TOKEN>"
     terraform apply
     ```
3. **Wait for TLS certificate provisioning (~10–20 minutes):**
   - Check status with:
     ```bash
     gcloud beta run domain-mappings describe --domain prepaloud.com --region us-central1
     ```
   - Once `CertificateProvisioned` is `True`, `https://prepaloud.com` and `https://www.prepaloud.com` are live.
4. **(Optional) Enable Cloudflare Proxy (Orange Cloud):**
   - In Cloudflare → **SSL/TLS**, set encryption mode to **Full (strict)**.
   - Set `cloudflare_proxied = true` in `terraform.tfvars` and run `terraform apply`.

---

## Step 4: Deploy Self-Hosted LiveKit SFU & Voice Agent (100% on GCP)

Everything runs inside your GCP project (zero LiveKit Cloud account required):

- **LiveKit SFU (`module.livekit`)**: Compute Engine VM (`e2-standard-2`) with static IP, firewall (`80/tcp`, `443/tcp`, `7881/tcp`, `3478/udp`, `50000-60000/udp`), auto-generated Secret Manager keys, and Caddy Layer4 automatic Let's Encrypt TLS + TURN/TLS on `livekit.prepaloud.com` and `turn.prepaloud.com` (unproxied Cloudflare `A` records).
- **Voice Agent (`module.agent`)**: Private Cloud Run v2 service (`min_instance_count = 1`, `cpu_idle = false`, `2 vCPU / 4Gi`) running `agent/Dockerfile` with pre-baked Silero VAD and `turn-detector-v1-mini` weights.

1. **Build and push the initial `linux/amd64` voice agent image to Artifact Registry:**

   ```bash
   REGION="us-central1"
   PROJECT_ID="<YOUR_GCP_PROJECT_ID>"
   REPO="${REGION}-docker.pkg.dev/${PROJECT_ID}/prepaloud"

   docker buildx build --platform linux/amd64 \
     -f agent/Dockerfile --target runner \
     -t "${REPO}/agent:latest" --push agent
   ```

2. **Provision the LiveKit SFU VM + DNS + web LiveKit secrets first** (so Caddy acquires TLS certificates for `livekit.prepaloud.com` and `turn.prepaloud.com`):

   In `infra/terraform/environments/prod/terraform.tfvars`:

   ```hcl
   enable_livekit = true
   ```

   ```bash
   cd infra/terraform/environments/prod
   export CLOUDFLARE_API_TOKEN="<YOUR_CLOUDFLARE_API_TOKEN>"
   terraform apply
   ```

   Wait ~60–90 seconds for the VM startup script and Caddy ACME certificate issuance, then verify TLS is live:

   ```bash
   curl -i https://livekit.prepaloud.com
   # Expect HTTP/1.1 200 OK ("OK")
   ```

3. **Enable the Cloud Run voice agent & automated Cloud Build rollouts:**

   In `infra/terraform/environments/prod/terraform.tfvars`:

   ```hcl
   enable_agent = true
   agent_image  = "us-central1-docker.pkg.dev/<YOUR_GCP_PROJECT_ID>/prepaloud/agent:latest"
   ```

   ```bash
   terraform apply
   ```

   Once applied, `prepaloud-agent-prod` connects to `wss://livekit.prepaloud.com` and registers `prepaloud-interviewer`. Subsequent merges to `main` automatically build and deploy both `web` and `agent` via `prepaloud-deploy-prod`.
