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
  description = "Optional Cloud Build 2nd-gen GitHub connection ID in this region (e.g. prepaloud-github). When set, Terraform creates the repository link and CI/CD triggers."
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
  description = "Cloud Run runtime service account email that Cloud Build may act as."
  type        = string
}

variable "web_service_name" {
  description = "Cloud Run web service name."
  type        = string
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

# Required by Cloud Build 2nd-gen GitHub connections to store the GitHub OAuth token in Secret Manager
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

# Allow Cloud Run deployments to attach ONLY the dedicated PrepAloud runtime SA
resource "google_service_account_iam_member" "cloudbuild_act_as_web" {
  service_account_id = "projects/${var.project_id}/serviceAccounts/${var.runtime_service_account_email}"
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.cloudbuild.email}"
}

locals {
  enable_triggers = var.github_connection_id != ""
  repo_slug       = replace(var.github_repository, "/", "-")
}

resource "google_cloudbuildv2_repository" "prepaloud" {
  count             = local.enable_triggers ? 1 : 0
  project           = var.project_id
  location          = var.region
  name              = local.repo_slug
  parent_connection = "projects/${var.project_id}/locations/${var.region}/connections/${var.github_connection_id}"
  remote_uri        = "https://github.com/${var.github_repository}.git"
}

# Automatic pre-checks on Pull Requests targeting main
resource "google_cloudbuild_trigger" "ci" {
  count           = local.enable_triggers ? 1 : 0
  project         = var.project_id
  location        = var.region
  name            = "prepaloud-ci-${var.environment}"
  description     = "Run web lint/typecheck/build and Terraform fmt/validate on PRs to main."
  service_account = google_service_account.cloudbuild.id
  filename        = "cloudbuild/ci.yaml"

  repository_event_config {
    repository = google_cloudbuildv2_repository.prepaloud[0].id
    pull_request {
      branch          = "^main$"
      comment_control = "COMMENTS_ENABLED_FOR_EXTERNAL_CONTRIBUTORS_ONLY"
    }
  }
}

# Manually-approved production deploy on push to main
resource "google_cloudbuild_trigger" "deploy" {
  count           = local.enable_triggers ? 1 : 0
  project         = var.project_id
  location        = var.region
  name            = "prepaloud-deploy-${var.environment}"
  description     = "Build, migrate (if needed), and deploy PrepAloud web to Cloud Run after manual approval."
  service_account = google_service_account.cloudbuild.id
  filename        = "cloudbuild/deploy.yaml"

  included_files = [
    "web/**",
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "cloudbuild/deploy.yaml",
  ]

  approval_config {
    approval_required = true
  }

  repository_event_config {
    repository = google_cloudbuildv2_repository.prepaloud[0].id
    push {
      branch = "^main$"
    }
  }

  substitutions = {
    _REGION                = var.region
    _AR_REPO               = var.artifact_registry_url
    _SERVICE               = var.web_service_name
    _MIGRATE_JOB           = var.migrate_job_name
    _APP_URL               = var.app_url
    _POSTHOG_PROJECT_TOKEN = var.posthog_project_token
    _POSTHOG_HOST          = var.posthog_host
    _RUN_MIGRATIONS        = "auto"
  }
}

output "service_account_email" {
  description = "Least-privilege Cloud Build CI/CD service account email."
  value       = google_service_account.cloudbuild.email
}

output "ci_trigger_id" {
  value = local.enable_triggers ? google_cloudbuild_trigger.ci[0].trigger_id : null
}

output "deploy_trigger_id" {
  value = local.enable_triggers ? google_cloudbuild_trigger.deploy[0].trigger_id : null
}
