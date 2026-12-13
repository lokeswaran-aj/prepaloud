variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "region" {
  description = "GCP region where Artifact Registry and Cloud Run live."
  type        = string
}

variable "environment" {
  description = "Environment label (e.g. prod)."
  type        = string
}

variable "github_repository" {
  description = "GitHub repository in owner/repo format allowed to deploy via OIDC."
  type        = string
}

variable "github_environment" {
  description = "GitHub Actions environment name required for deployment OIDC tokens."
  type        = string
  default     = "production"
}

variable "artifact_registry_repository_id" {
  description = "Artifact Registry repository ID the deploy SA may push images to."
  type        = string
}

variable "runtime_service_account_email" {
  description = "Cloud Run runtime service account email that the deploy SA may act as."
  type        = string
}

resource "google_service_account" "github_deploy" {
  project      = var.project_id
  account_id   = "prepaloud-gh-deploy-${var.environment}"
  display_name = "PrepAloud GitHub Actions Deploy (${var.environment})"
}

# Push web and migrator container images only to the PrepAloud Artifact Registry repo
resource "google_artifact_registry_repository_iam_member" "deployer_ar_writer" {
  project    = var.project_id
  location   = var.region
  repository = var.artifact_registry_repository_id
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${google_service_account.github_deploy.email}"
}

# Update and execute Cloud Run services and jobs in this project
resource "google_project_iam_member" "deployer_run_developer" {
  project = var.project_id
  role    = "roles/run.developer"
  member  = "serviceAccount:${google_service_account.github_deploy.email}"
}

# Allow Cloud Run deployments to attach ONLY the dedicated PrepAloud runtime SA
resource "google_service_account_iam_member" "deployer_act_as_web" {
  service_account_id = "projects/${var.project_id}/serviceAccounts/${var.runtime_service_account_email}"
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.github_deploy.email}"
}

resource "google_iam_workload_identity_pool" "github" {
  project                   = var.project_id
  workload_identity_pool_id = "prepaloud-github-${var.environment}"
  display_name              = "PrepAloud GitHub Actions (${var.environment})"
  description               = "OIDC identity pool for GitHub Actions deployments from ${var.github_repository}."
}

resource "google_iam_workload_identity_pool_provider" "github" {
  project                            = var.project_id
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github-oidc"
  display_name                       = "GitHub Actions OIDC"

  attribute_mapping = {
    "google.subject"        = "assertion.sub"
    "attribute.actor"       = "assertion.actor"
    "attribute.repository"  = "assertion.repository"
    "attribute.ref"         = "assertion.ref"
    "attribute.environment" = "assertion.environment"
  }

  # Only approved jobs running on main inside the configured GitHub Environment may authenticate
  attribute_condition = "assertion.repository == '${var.github_repository}' && assertion.ref == 'refs/heads/main' && assertion.environment == '${var.github_environment}'"

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account_iam_member" "wif_impersonation" {
  service_account_id = google_service_account.github_deploy.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.repository/${var.github_repository}"
}

output "workload_identity_provider" {
  description = "Full Workload Identity Provider resource name for google-github-actions/auth."
  value       = google_iam_workload_identity_pool_provider.github.name
}

output "deploy_service_account_email" {
  description = "Service account email impersonated by GitHub Actions deploy jobs."
  value       = google_service_account.github_deploy.email
}
