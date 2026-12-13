# PrepAloud Infrastructure (GCP + Cloudflare)

Modular Terraform configuration for deploying PrepAloud to Google Cloud Platform and routing `prepaloud.com` via Cloudflare DNS.

## What Terraform Provisions

| Module | GCP / Cloudflare Resource | Purpose |
| :--- | :--- | :--- |
| `artifact_registry` | Artifact Registry (Docker) | Stores `web` & `migrator` (and future `agent`) images, keeps last 10 versions |
| `database` | Cloud SQL PostgreSQL 17 + Secret Manager | Managed Postgres + auto-generated `DATABASE_URL` stored in Secret Manager (mounted over Cloud Run's built-in `/cloudsql` Unix socket — no VPC Connector cost) |
| `storage` | Private Cloud Storage bucket | Ready for future interview audio recordings & resumes (public access blocked) |
| `web` | Cloud Run v2 Service + `db-migrate` Job + IAM | Serves Next.js (`web/Dockerfile`), scales to zero when idle, plus a Cloud Run Job for Drizzle SQL migrations |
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
