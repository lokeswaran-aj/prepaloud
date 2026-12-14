variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "region" {
  description = "GCP region where Cloud Build triggers and Cloud Run live."
  type        = string
}

variable "environment" {
  description = "Environment label (e.g. prod)."
  type        = string
}

variable "github_repository" {
  description = "GitHub repository in owner/repo format."
  type        = string
}

variable "github_connection_id" {
  description = "Optional Cloud Build 2nd-gen GitHub connection ID (kept for future SHA-1 repos; SHA-256 repos use the webhook triggers below)."
  type        = string
  default     = ""
}

variable "artifact_registry_repository_id" {
  description = "Artifact Registry repository ID."
  type        = string
}

variable "artifact_registry_url" {
  description = "Base Artifact Registry Docker URL."
  type        = string
}

variable "runtime_service_account_email" {
  description = "Cloud Run web runtime service account email that Cloud Build may act as."
  type        = string
}

variable "agent_runtime_service_account_email" {
  description = "Optional Cloud Run voice agent runtime service account email that Cloud Build may act as."
  type        = string
  default     = ""
}

variable "web_service_name" {
  description = "Cloud Run web service name."
  type        = string
}

variable "agent_service_name" {
  description = "Optional Cloud Run voice agent service name to build and deploy alongside web."
  type        = string
  default     = ""
}

variable "migrate_job_name" {
  description = "Cloud Run Drizzle migration job name."
  type        = string
}

variable "app_url" {
  description = "Public production URL (e.g. https://prepaloud.com)."
  type        = string
}

variable "posthog_project_token" {
  description = "Optional PostHog project token passed as a Docker build arg."
  type        = string
  default     = ""
}

variable "posthog_host" {
  description = "Optional PostHog ingestion host passed as a Docker build arg."
  type        = string
  default     = ""
}

data "google_project" "current" {
  project_id = var.project_id
}

# Required by Cloud Build to read webhook secrets and manage 2nd-gen GitHub tokens
resource "google_project_iam_member" "cloudbuild_p4sa_secret_admin" {
  project = var.project_id
  role    = "roles/secretmanager.admin"
  member  = "serviceAccount:service-${data.google_project.current.number}@gcp-sa-cloudbuild.iam.gserviceaccount.com"
}

resource "google_service_account" "cloudbuild" {
  project      = var.project_id
  account_id   = "prepaloud-cloudbuild-${var.environment}"
  display_name = "PrepAloud Cloud Build CI/CD (${var.environment})"
}

# Custom Cloud Build SAs require logging.logWriter for CLOUD_LOGGING_ONLY builds
resource "google_project_iam_member" "cloudbuild_logs" {
  project = var.project_id
  role    = "roles/logging.logWriter"
  member  = "serviceAccount:${google_service_account.cloudbuild.email}"
}

# Push web and migrator images only to the PrepAloud Artifact Registry repo
resource "google_artifact_registry_repository_iam_member" "cloudbuild_ar_writer" {
  project    = var.project_id
  location   = var.region
  repository = var.artifact_registry_repository_id
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${google_service_account.cloudbuild.email}"
}

# Deploy Cloud Run services and execute Drizzle migration jobs
resource "google_project_iam_member" "cloudbuild_run_developer" {
  project = var.project_id
  role    = "roles/run.developer"
  member  = "serviceAccount:${google_service_account.cloudbuild.email}"
}

# Allow Cloud Run deployments to attach ONLY the dedicated PrepAloud runtime SAs
resource "google_service_account_iam_member" "cloudbuild_act_as_web" {
  service_account_id = "projects/${var.project_id}/serviceAccounts/${var.runtime_service_account_email}"
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.cloudbuild.email}"
}

resource "google_service_account_iam_member" "cloudbuild_act_as_agent" {
  count              = var.agent_runtime_service_account_email != "" ? 1 : 0
  service_account_id = "projects/${var.project_id}/serviceAccounts/${var.agent_runtime_service_account_email}"
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.cloudbuild.email}"
}

# Webhook secret + restricted API key (Cloud Build API only) so GitHub webhooks can invoke
# Cloud Build directly without FETCHSOURCE (which does not yet support Git SHA-256 repos).
resource "random_password" "webhook_secret" {
  length  = 32
  special = false
}

resource "google_secret_manager_secret" "webhook_secret" {
  project   = var.project_id
  secret_id = "prepaloud-cloudbuild-webhook-${var.environment}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "webhook_secret" {
  secret      = google_secret_manager_secret.webhook_secret.id
  secret_data = random_password.webhook_secret.result
}

# Cloud Build's P4SA needs secretAccessor (not included in secretmanager.admin) to read webhook secrets
resource "google_secret_manager_secret_iam_member" "cloudbuild_p4sa_webhook_accessor" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.webhook_secret.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:service-${data.google_project.current.number}@gcp-sa-cloudbuild.iam.gserviceaccount.com"
}

resource "google_apikeys_key" "cloudbuild_webhook" {
  project      = var.project_id
  name         = "prepaloud-cloudbuild-webhook-${var.environment}"
  display_name = "PrepAloud Cloud Build Webhook (${var.environment})"

  restrictions {
    api_targets {
      service = "cloudbuild.googleapis.com"
    }
  }
}

# Automatic pre-checks on Pull Requests targeting main (via GitHub pull_request webhook)
resource "google_cloudbuild_trigger" "ci" {
  project         = var.project_id
  location        = var.region
  name            = "prepaloud-ci-${var.environment}"
  description     = "Run web, agent, and Terraform checks on PRs to main."
  service_account = google_service_account.cloudbuild.id

  webhook_config {
    secret = google_secret_manager_secret_version.webhook_secret.id
  }

  substitutions = {
    _PR_ACTION   = "$(body.action)"
    _BASE_BRANCH = "$(body.pull_request.base.ref)"
    _HEAD_SHA    = "$(body.pull_request.head.sha)"
    _CLONE_URL   = "$(body.repository.clone_url)"
    _APP_URL     = var.app_url
  }

  filter = "_PR_ACTION in ['opened', 'synchronize', 'reopened'] && _BASE_BRANCH == 'main'"

  build {
    timeout = "1200s"

    options {
      logging = "CLOUD_LOGGING_ONLY"
    }

    step {
      id         = "clone"
      name       = "alpine/git"
      entrypoint = "sh"
      args = [
        "-ceu",
        <<-EOT
          git clone "$_CLONE_URL" .
          git checkout "$_HEAD_SHA"
          git log -n 1 --oneline
        EOT
      ]
    }

    step {
      id         = "web-checks"
      name       = "node:24-alpine"
      wait_for   = ["clone"]
      entrypoint = "sh"
      env = [
        "COREPACK_ENABLE_DOWNLOAD_PROMPT=0",
        "NEXT_PUBLIC_APP_URL=$_APP_URL",
        "NEXT_TELEMETRY_DISABLED=1",
      ]
      args = [
        "-ceu",
        <<-EOT
          corepack enable
          corepack prepare pnpm@12.29.0 --activate
          pnpm install --frozen-lockfile --filter web...
          pnpm --filter web lint
          pnpm --filter web typecheck
          pnpm --filter web build
        EOT
      ]
    }

    step {
      id         = "agent-checks"
      name       = "ghcr.io/astral-sh/uv:python3.13-bookworm-slim"
      wait_for   = ["clone"]
      entrypoint = "sh"
      args = [
        "-ceu",
        <<-EOT
          cd agent
          uv sync --frozen --dev
          uv run ruff check .
          uv run ruff format --check .
          uv run mypy
          uv run pytest
        EOT
      ]
    }

    step {
      id         = "infra-checks"
      name       = "hashicorp/terraform:1.11"
      wait_for   = ["clone"]
      entrypoint = "sh"
      args = [
        "-ceu",
        <<-EOT
          terraform fmt -check -recursive infra/terraform
          terraform -chdir=infra/terraform/environments/prod init -backend=false
          terraform -chdir=infra/terraform/environments/prod validate
        EOT
      ]
    }
  }

  depends_on = [
    google_project_iam_member.cloudbuild_p4sa_secret_admin,
  ]
}

# Manually-approved production deploy on push to main (via GitHub push webhook)
resource "google_cloudbuild_trigger" "deploy" {
  project         = var.project_id
  location        = var.region
  name            = "prepaloud-deploy-${var.environment}"
  description     = "Build, migrate (if needed), and deploy PrepAloud web to Cloud Run after manual approval."
  service_account = google_service_account.cloudbuild.id

  webhook_config {
    secret = google_secret_manager_secret_version.webhook_secret.id
  }

  approval_config {
    approval_required = true
  }

  substitutions = {
    _REF                   = "$(body.ref)"
    _COMMIT_SHA            = "$(body.after)"
    _CLONE_URL             = "$(body.repository.clone_url)"
    _REGION                = var.region
    _AR_REPO               = var.artifact_registry_url
    _SERVICE               = var.web_service_name
    _AGENT_SERVICE         = var.agent_service_name
    _MIGRATE_JOB           = var.migrate_job_name
    _APP_URL               = var.app_url
    _POSTHOG_PROJECT_TOKEN = var.posthog_project_token
    _POSTHOG_HOST          = var.posthog_host
    _RUN_MIGRATIONS        = "auto"
  }

  filter = "_REF == 'refs/heads/main'"

  build {
    timeout = "1200s"

    options {
      logging = "CLOUD_LOGGING_ONLY"
    }

    step {
      id         = "clone"
      name       = "alpine/git"
      entrypoint = "sh"
      args = [
        "-ceu",
        <<-EOT
          git clone "$_CLONE_URL" .
          git checkout "$_COMMIT_SHA"
          git log -n 1 --oneline
        EOT
      ]
    }

    step {
      id         = "prechecks"
      name       = "node:24-alpine"
      wait_for   = ["clone"]
      entrypoint = "sh"
      env = [
        "COREPACK_ENABLE_DOWNLOAD_PROMPT=0",
        "NEXT_PUBLIC_APP_URL=$_APP_URL",
        "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN=$_POSTHOG_PROJECT_TOKEN",
        "NEXT_PUBLIC_POSTHOG_HOST=$_POSTHOG_HOST",
        "NEXT_TELEMETRY_DISABLED=1",
      ]
      args = [
        "-ceu",
        <<-EOT
          corepack enable
          corepack prepare pnpm@12.29.0 --activate
          pnpm install --frozen-lockfile --filter web...
          pnpm --filter web lint
          pnpm --filter web typecheck
          pnpm --filter web build
        EOT
      ]
    }

    step {
      id         = "agent-prechecks"
      name       = "ghcr.io/astral-sh/uv:python3.13-bookworm-slim"
      wait_for   = ["clone"]
      entrypoint = "sh"
      args = [
        "-ceu",
        <<-EOT
          if [ -z "$_AGENT_SERVICE" ]; then
            echo "Agent deploy disabled; skipping agent prechecks."
            exit 0
          fi
          cd agent
          uv sync --frozen --dev
          uv run ruff check .
          uv run ruff format --check .
          uv run mypy
          uv run pytest
        EOT
      ]
    }

    step {
      id         = "build-and-push-web"
      name       = "gcr.io/cloud-builders/docker"
      wait_for   = ["prechecks"]
      entrypoint = "sh"
      env        = ["DOCKER_BUILDKIT=1"]
      args = [
        "-ceu",
        <<-EOT
          docker build \
            --file web/Dockerfile \
            --target runner \
            --build-arg "NEXT_PUBLIC_APP_URL=$_APP_URL" \
            --build-arg "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN=$_POSTHOG_PROJECT_TOKEN" \
            --build-arg "NEXT_PUBLIC_POSTHOG_HOST=$_POSTHOG_HOST" \
            --tag "$_AR_REPO/web:$_COMMIT_SHA" \
            --tag "$_AR_REPO/web:latest" \
            .
          docker push "$_AR_REPO/web:$_COMMIT_SHA"
          docker push "$_AR_REPO/web:latest"
        EOT
      ]
    }

    step {
      id         = "build-and-push-agent"
      name       = "gcr.io/cloud-builders/docker"
      wait_for   = ["agent-prechecks"]
      entrypoint = "sh"
      env        = ["DOCKER_BUILDKIT=1"]
      args = [
        "-ceu",
        <<-EOT
          if [ -z "$_AGENT_SERVICE" ]; then
            echo "Agent deploy disabled; skipping agent image build."
            exit 0
          fi
          docker build \
            --file agent/Dockerfile \
            --target runner \
            --tag "$_AR_REPO/agent:$_COMMIT_SHA" \
            --tag "$_AR_REPO/agent:latest" \
            agent
          docker push "$_AR_REPO/agent:$_COMMIT_SHA"
          docker push "$_AR_REPO/agent:latest"
        EOT
      ]
    }

    step {
      id         = "detect-migrations"
      name       = "gcr.io/google.com/cloudsdktool/cloud-sdk:slim"
      wait_for   = ["prechecks"]
      entrypoint = "bash"
      args = [
        "-ceu",
        <<-EOT
          CURRENT_IMAGE=$$(gcloud run services describe "$_SERVICE" \
            --region="$_REGION" \
            --format='value(spec.template.spec.containers[0].image)')
          LAST_SHA=$$(echo "$$CURRENT_IMAGE" | awk -F: '{print $$NF}')
          echo "Currently deployed image: $$CURRENT_IMAGE (tag: $$LAST_SHA)"

          if [ "$_RUN_MIGRATIONS" = "always" ]; then
            echo "true" > /workspace/.run_migrations
            exit 0
          fi

          if [ "$_RUN_MIGRATIONS" = "skip" ]; then
            echo "false" > /workspace/.run_migrations
            exit 0
          fi

          if git cat-file -e "$$LAST_SHA^{commit}" 2>/dev/null; then
            SHORT_LAST=$$(echo "$$LAST_SHA" | cut -c1-7)
            if git diff --quiet "$$LAST_SHA" "$_COMMIT_SHA" -- web/drizzle/; then
              echo "false" > /workspace/.run_migrations
              echo "Migrations: skipped (no changes under web/drizzle/ since $$SHORT_LAST)"
              exit 0
            else
              echo "true" > /workspace/.run_migrations
              echo "Migrations: required (web/drizzle/ changed since $$SHORT_LAST)"
              exit 0
            fi
          fi

          echo "true" > /workspace/.run_migrations
          echo "Migrations: running idempotent migrate (could not diff against $$LAST_SHA)"
        EOT
      ]
    }

    step {
      id         = "build-and-push-migrator"
      name       = "gcr.io/cloud-builders/docker"
      wait_for   = ["detect-migrations", "build-and-push-web"]
      entrypoint = "sh"
      env        = ["DOCKER_BUILDKIT=1"]
      args = [
        "-ceu",
        <<-EOT
          if [ "$$(cat /workspace/.run_migrations)" != "true" ]; then
            echo "Skipping migrator image build."
            exit 0
          fi
          docker build \
            --file web/Dockerfile \
            --target migrator \
            --tag "$_AR_REPO/migrator:$_COMMIT_SHA" \
            --tag "$_AR_REPO/migrator:latest" \
            .
          docker push "$_AR_REPO/migrator:$_COMMIT_SHA"
          docker push "$_AR_REPO/migrator:latest"
        EOT
      ]
    }

    step {
      id         = "run-migrations"
      name       = "gcr.io/google.com/cloudsdktool/cloud-sdk:slim"
      wait_for   = ["build-and-push-migrator"]
      entrypoint = "bash"
      args = [
        "-ceu",
        <<-EOT
          if [ "$$(cat /workspace/.run_migrations)" != "true" ]; then
            echo "Skipping Cloud Run migration job."
            exit 0
          fi
          gcloud run jobs update "$_MIGRATE_JOB" \
            --region="$_REGION" \
            --image="$_AR_REPO/migrator:$_COMMIT_SHA"
          gcloud run jobs execute "$_MIGRATE_JOB" \
            --region="$_REGION" \
            --wait
        EOT
      ]
    }

    step {
      id         = "deploy-web"
      name       = "gcr.io/google.com/cloudsdktool/cloud-sdk:slim"
      wait_for   = ["build-and-push-web", "run-migrations"]
      entrypoint = "bash"
      args = [
        "-ceu",
        <<-EOT
          gcloud run services update "$_SERVICE" \
            --region="$_REGION" \
            --image="$_AR_REPO/web:$_COMMIT_SHA"
        EOT
      ]
    }

    step {
      id         = "deploy-agent"
      name       = "gcr.io/google.com/cloudsdktool/cloud-sdk:slim"
      wait_for   = ["build-and-push-agent", "deploy-web"]
      entrypoint = "bash"
      args = [
        "-ceu",
        <<-EOT
          if [ -z "$_AGENT_SERVICE" ]; then
            echo "Agent deploy disabled; skipping Cloud Run agent update."
            exit 0
          fi
          gcloud run services update "$_AGENT_SERVICE" \
            --region="$_REGION" \
            --image="$_AR_REPO/agent:$_COMMIT_SHA"
        EOT
      ]
    }

    step {
      id         = "smoke-test"
      name       = "gcr.io/google.com/cloudsdktool/cloud-sdk:slim"
      wait_for   = ["deploy-web"]
      entrypoint = "bash"
      args = [
        "-ceu",
        <<-EOT
          for i in 1 2 3 4 5; do
            HEALTH=$$(curl -sf "$_APP_URL/api/health" || true)
            HOME_STATUS=$$(curl -sS -o /dev/null -w "%%{http_code}" "$_APP_URL/" || true)
            if [ "$$HOME_STATUS" = "200" ] && echo "$$HEALTH" | grep -q '"status":"ok"'; then
              echo "Smoke test passed: / -> $$HOME_STATUS, /api/health -> $$HEALTH"
              exit 0
            fi
            echo "Attempt $$i not ready yet (home=$$HOME_STATUS, health=$$HEALTH); retrying..."
            sleep 3
          done
          echo "Smoke test failed after retries"
          exit 1
        EOT
      ]
    }
  }

  depends_on = [
    google_project_iam_member.cloudbuild_p4sa_secret_admin,
  ]
}

output "service_account_email" {
  description = "Least-privilege Cloud Build CI/CD service account email."
  value       = google_service_account.cloudbuild.email
}

output "ci_trigger_id" {
  value = google_cloudbuild_trigger.ci.trigger_id
}

output "deploy_trigger_id" {
  value = google_cloudbuild_trigger.deploy.trigger_id
}

output "ci_webhook_url" {
  description = "Authenticated Cloud Build webhook URL for GitHub pull_request events."
  value       = "https://cloudbuild.googleapis.com/v1/projects/${var.project_id}/locations/${var.region}/triggers/${google_cloudbuild_trigger.ci.name}:webhook?key=${google_apikeys_key.cloudbuild_webhook.key_string}&secret=${random_password.webhook_secret.result}&projectId=${var.project_id}&trigger=${google_cloudbuild_trigger.ci.name}"
  sensitive   = true
}

output "deploy_webhook_url" {
  description = "Authenticated Cloud Build webhook URL for GitHub push events."
  value       = "https://cloudbuild.googleapis.com/v1/projects/${var.project_id}/locations/${var.region}/triggers/${google_cloudbuild_trigger.deploy.name}:webhook?key=${google_apikeys_key.cloudbuild_webhook.key_string}&secret=${random_password.webhook_secret.result}&projectId=${var.project_id}&trigger=${google_cloudbuild_trigger.deploy.name}"
  sensitive   = true
}
