variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "region" {
  description = "GCP region for Cloud Run."
  type        = string
}

variable "environment" {
  description = "Environment name (e.g. prod, dev)."
  type        = string
}

variable "web_image" {
  description = "Full container image URI for the Next.js web service."
  type        = string
}

variable "migrator_image" {
  description = "Optional container image URI built from the migrator Dockerfile target for running Drizzle migrations."
  type        = string
  default     = ""
}

variable "app_url" {
  description = "Public URL for NEXT_PUBLIC_APP_URL (e.g. https://prepaloud.com)."
  type        = string
}

variable "posthog_project_token" {
  description = "Optional PostHog project token for server-side analytics (NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN)."
  type        = string
  default     = ""
}

variable "posthog_host" {
  description = "Optional PostHog ingestion host (e.g. https://us.i.posthog.com or https://eu.i.posthog.com)."
  type        = string
  default     = ""
}

variable "cloud_sql_connection_name" {
  description = "Cloud SQL instance connection name."
  type        = string
}

variable "database_url_secret_id" {
  description = "Secret Manager secret_id for DATABASE_URL."
  type        = string
}

variable "database_url_secret_name" {
  description = "Full Secret Manager resource ID for IAM binding."
  type        = string
}

variable "storage_bucket_name" {
  description = "Private GCS bucket name for application media."
  type        = string
}

variable "min_instance_count" {
  description = "Minimum Cloud Run instances (0 scales to zero when idle)."
  type        = number
  default     = 0
}

variable "max_instance_count" {
  description = "Maximum Cloud Run instances."
  type        = number
  default     = 10
}

variable "auth_open_signup" {
  description = "Set true when launching publicly to allow any Google account to sign up without a waitlist invite."
  type        = bool
  default     = false
}

variable "enable_google_auth" {
  description = "Mount GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET from Secret Manager into Cloud Run (enable after adding secret versions or setting google_client_id/google_client_secret)."
  type        = bool
  default     = false
}

variable "google_client_id" {
  description = "Optional Google OAuth 2.0 Client ID. When provided, Terraform creates a Secret Manager version and mounts it into Cloud Run."
  type        = string
  sensitive   = true
  default     = ""
}

variable "google_client_secret" {
  description = "Optional Google OAuth 2.0 Client Secret. When provided, Terraform creates a Secret Manager version and mounts it into Cloud Run."
  type        = string
  sensitive   = true
  default     = ""
}

variable "gemini_api_key" {
  description = "Optional Gemini API key. When provided, Terraform creates a Secret Manager version."
  type        = string
  sensitive   = true
  default     = ""
}

variable "firecrawl_api_key" {
  description = "Optional Firecrawl API key. When provided, Terraform creates a Secret Manager version."
  type        = string
  sensitive   = true
  default     = ""
}

variable "enable_livekit" {
  description = "Mount self-hosted LiveKit credentials into the web Cloud Run service."
  type        = bool
  default     = false
}

variable "livekit_url" {
  description = "Public LiveKit WebSocket URL (e.g. wss://livekit.prepaloud.com)."
  type        = string
  default     = ""
}

variable "livekit_api_key_secret_id" {
  description = "Secret Manager secret_id for LIVEKIT_API_KEY."
  type        = string
  default     = ""
}

variable "livekit_api_key_secret_name" {
  description = "Full Secret Manager resource ID for LIVEKIT_API_KEY IAM binding."
  type        = string
  default     = ""
}

variable "livekit_api_secret_secret_id" {
  description = "Secret Manager secret_id for LIVEKIT_API_SECRET."
  type        = string
  default     = ""
}

variable "livekit_api_secret_secret_name" {
  description = "Full Secret Manager resource ID for LIVEKIT_API_SECRET IAM binding."
  type        = string
  default     = ""
}

variable "livekit_agent_name" {
  description = "LiveKit explicit agent dispatch name."
  type        = string
  default     = "prepaloud-interviewer"
}

# Dedicated least-privilege Service Account for the web app & migration job
resource "google_service_account" "web" {
  project      = var.project_id
  account_id   = "prepaloud-web-${var.environment}"
  display_name = "PrepAloud Web (${var.environment})"
}

resource "google_project_iam_member" "cloudsql_client" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.web.email}"
}

resource "google_secret_manager_secret_iam_member" "database_url_access" {
  project   = var.project_id
  secret_id = var.database_url_secret_name
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.web.email}"
}

resource "google_storage_bucket_iam_member" "media_access" {
  bucket = var.storage_bucket_name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.web.email}"
}

# Better Auth signing secret (auto-generated and stored in Secret Manager)
resource "random_password" "better_auth_secret" {
  length  = 48
  special = false
}

resource "google_secret_manager_secret" "better_auth_secret" {
  project   = var.project_id
  secret_id = "prepaloud-better-auth-secret-${var.environment}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "better_auth_secret" {
  secret      = google_secret_manager_secret.better_auth_secret.id
  secret_data = random_password.better_auth_secret.result
}

resource "google_secret_manager_secret_iam_member" "better_auth_secret_access" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.better_auth_secret.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.web.email}"
}

# Google OAuth 2.0 credentials (populate via TF_VAR_* or `gcloud secrets versions add`)
resource "google_secret_manager_secret" "google_client_id" {
  project   = var.project_id
  secret_id = "prepaloud-google-client-id-${var.environment}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "google_client_id" {
  count       = var.google_client_id != "" ? 1 : 0
  secret      = google_secret_manager_secret.google_client_id.id
  secret_data = var.google_client_id
}

resource "google_secret_manager_secret_iam_member" "google_client_id_access" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.google_client_id.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.web.email}"
}

resource "google_secret_manager_secret" "google_client_secret" {
  project   = var.project_id
  secret_id = "prepaloud-google-client-secret-${var.environment}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "google_client_secret" {
  count       = var.google_client_secret != "" ? 1 : 0
  secret      = google_secret_manager_secret.google_client_secret.id
  secret_data = var.google_client_secret
}

resource "google_secret_manager_secret_iam_member" "google_client_secret_access" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.google_client_secret.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.web.email}"
}

# Gemini API key for structured resume and job description parsing (populate via TF_VAR_* or `gcloud secrets versions add`)
resource "google_secret_manager_secret" "gemini_api_key" {
  project   = var.project_id
  secret_id = "prepaloud-gemini-api-key-${var.environment}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "gemini_api_key" {
  count       = var.gemini_api_key != "" ? 1 : 0
  secret      = google_secret_manager_secret.gemini_api_key.id
  secret_data = var.gemini_api_key
}

resource "google_secret_manager_secret_iam_member" "gemini_api_key_access" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.gemini_api_key.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.web.email}"
}

# Firecrawl API key for scraping job posting URLs (populate via TF_VAR_* or `gcloud secrets versions add`)
resource "google_secret_manager_secret" "firecrawl_api_key" {
  project   = var.project_id
  secret_id = "prepaloud-firecrawl-api-key-${var.environment}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "firecrawl_api_key" {
  count       = var.firecrawl_api_key != "" ? 1 : 0
  secret      = google_secret_manager_secret.firecrawl_api_key.id
  secret_data = var.firecrawl_api_key
}

resource "google_secret_manager_secret_iam_member" "firecrawl_api_key_access" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.firecrawl_api_key.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.web.email}"
}

# Shared internal secret authenticating Python voice agent callbacks to Next.js (/api/internal/sessions/*)
resource "random_password" "agent_internal_secret" {
  length  = 48
  special = false
}

resource "google_secret_manager_secret" "agent_internal_secret" {
  project   = var.project_id
  secret_id = "prepaloud-agent-internal-secret-${var.environment}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "agent_internal_secret" {
  secret      = google_secret_manager_secret.agent_internal_secret.id
  secret_data = random_password.agent_internal_secret.result
}

resource "google_secret_manager_secret_iam_member" "agent_internal_secret_access" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.agent_internal_secret.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.web.email}"
}

resource "google_secret_manager_secret_iam_member" "livekit_api_key_access" {
  count     = var.enable_livekit ? 1 : 0
  project   = var.project_id
  secret_id = var.livekit_api_key_secret_name
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.web.email}"
}

resource "google_secret_manager_secret_iam_member" "livekit_api_secret_access" {
  count     = var.enable_livekit ? 1 : 0
  project   = var.project_id
  secret_id = var.livekit_api_secret_secret_name
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.web.email}"
}

locals {
  mount_google_auth_secrets = var.enable_google_auth || (var.google_client_id != "" && var.google_client_secret != "")
}

resource "google_cloud_run_v2_service" "web" {
  project             = var.project_id
  name                = "prepaloud-web-${var.environment}"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = false

  template {
    service_account = google_service_account.web.email

    scaling {
      min_instance_count = var.min_instance_count
      max_instance_count = var.max_instance_count
    }

    volumes {
      name = "cloudsql"
      cloud_sql_instance {
        instances = [var.cloud_sql_connection_name]
      }
    }

    containers {
      image = var.web_image

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "1Gi"
        }
        # Keep CPU unthrottled while instances are alive so Next.js after() background tasks
        # (resume/job parsing and post-interview Gemini grading) finish reliably after 202 responses.
        cpu_idle          = false
        startup_cpu_boost = true
      }

      env {
        name  = "NEXT_PUBLIC_APP_URL"
        value = var.app_url
      }

      env {
        name  = "BETTER_AUTH_URL"
        value = var.app_url
      }

      env {
        name  = "AUTH_OPEN_SIGNUP"
        value = tostring(var.auth_open_signup)
      }

      env {
        name = "BETTER_AUTH_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.better_auth_secret.secret_id
            version = "latest"
          }
        }
      }

      dynamic "env" {
        for_each = local.mount_google_auth_secrets ? [1] : []
        content {
          name = "GOOGLE_CLIENT_ID"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.google_client_id.secret_id
              version = "latest"
            }
          }
        }
      }

      dynamic "env" {
        for_each = local.mount_google_auth_secrets ? [1] : []
        content {
          name = "GOOGLE_CLIENT_SECRET"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.google_client_secret.secret_id
              version = "latest"
            }
          }
        }
      }

      env {
        name = "GEMINI_API_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.gemini_api_key.secret_id
            version = "latest"
          }
        }
      }

      env {
        name = "FIRECRAWL_API_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.firecrawl_api_key.secret_id
            version = "latest"
          }
        }
      }

      env {
        name = "AGENT_INTERNAL_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.agent_internal_secret.secret_id
            version = "latest"
          }
        }
      }

      dynamic "env" {
        for_each = var.enable_livekit ? [1] : []
        content {
          name  = "LIVEKIT_URL"
          value = var.livekit_url
        }
      }

      dynamic "env" {
        for_each = var.enable_livekit ? [1] : []
        content {
          name  = "LIVEKIT_AGENT_NAME"
          value = var.livekit_agent_name
        }
      }

      dynamic "env" {
        for_each = var.enable_livekit ? [1] : []
        content {
          name = "LIVEKIT_API_KEY"
          value_source {
            secret_key_ref {
              secret  = var.livekit_api_key_secret_id
              version = "latest"
            }
          }
        }
      }

      dynamic "env" {
        for_each = var.enable_livekit ? [1] : []
        content {
          name = "LIVEKIT_API_SECRET"
          value_source {
            secret_key_ref {
              secret  = var.livekit_api_secret_secret_id
              version = "latest"
            }
          }
        }
      }

      env {
        name  = "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN"
        value = var.posthog_project_token
      }

      env {
        name  = "NEXT_PUBLIC_POSTHOG_HOST"
        value = var.posthog_host
      }

      env {
        name  = "GOOGLE_CLOUD_PROJECT"
        value = var.project_id
      }

      env {
        name  = "GCS_BUCKET_NAME"
        value = var.storage_bucket_name
      }

      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = var.database_url_secret_id
            version = "latest"
          }
        }
      }

      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }

      startup_probe {
        http_get {
          path = "/api/health"
        }
        initial_delay_seconds = 3
        period_seconds        = 5
        failure_threshold     = 10
      }

      liveness_probe {
        http_get {
          path = "/api/health"
        }
        period_seconds    = 30
        failure_threshold = 3
      }
    }
  }

  traffic {
    type    = "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST"
    percent = 100
  }

  # Image tag updates are rolled out by CI/CD with immutable commit SHAs
  lifecycle {
    ignore_changes = [
      template[0].containers[0].image,
    ]
  }

  depends_on = [
    google_project_iam_member.cloudsql_client,
    google_secret_manager_secret_iam_member.database_url_access,
    google_secret_manager_secret_iam_member.better_auth_secret_access,
    google_secret_manager_secret_iam_member.google_client_id_access,
    google_secret_manager_secret_iam_member.google_client_secret_access,
    google_secret_manager_secret_iam_member.gemini_api_key_access,
    google_secret_manager_secret_iam_member.firecrawl_api_key_access,
    google_secret_manager_secret_iam_member.agent_internal_secret_access,
    google_secret_manager_secret_iam_member.livekit_api_key_access,
    google_secret_manager_secret_iam_member.livekit_api_secret_access,
    google_secret_manager_secret_version.better_auth_secret,
    google_secret_manager_secret_version.google_client_id,
    google_secret_manager_secret_version.google_client_secret,
    google_secret_manager_secret_version.gemini_api_key,
    google_secret_manager_secret_version.firecrawl_api_key,
    google_secret_manager_secret_version.agent_internal_secret,
  ]
}

# Allow public HTTPS traffic to the Next.js landing page & waitlist API
resource "google_cloud_run_v2_service_iam_member" "public_invoker" {
  project  = google_cloud_run_v2_service.web.project
  location = google_cloud_run_v2_service.web.location
  name     = google_cloud_run_v2_service.web.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# Optional Cloud Run Job for running `pnpm db:migrate` cleanly inside GCP
resource "google_cloud_run_v2_job" "db_migrate" {
  count               = var.migrator_image != "" ? 1 : 0
  project             = var.project_id
  name                = "prepaloud-db-migrate-${var.environment}"
  location            = var.region
  deletion_protection = false

  template {
    template {
      service_account = google_service_account.web.email
      max_retries     = 1

      volumes {
        name = "cloudsql"
        cloud_sql_instance {
          instances = [var.cloud_sql_connection_name]
        }
      }

      containers {
        image = var.migrator_image

        resources {
          limits = {
            cpu    = "1"
            memory = "1Gi"
          }
        }

        env {
          name = "DATABASE_URL"
          value_source {
            secret_key_ref {
              secret  = var.database_url_secret_id
              version = "latest"
            }
          }
        }

        volume_mounts {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
      }
    }
  }

  # Migrator image tag updates are rolled out by CI/CD with immutable commit SHAs
  lifecycle {
    ignore_changes = [
      template[0].template[0].containers[0].image,
    ]
  }

  depends_on = [
    google_project_iam_member.cloudsql_client,
    google_secret_manager_secret_iam_member.database_url_access,
    google_secret_manager_secret_iam_member.better_auth_secret_access,
    google_secret_manager_secret_iam_member.google_client_id_access,
    google_secret_manager_secret_iam_member.google_client_secret_access,
    google_secret_manager_secret_version.better_auth_secret,
    google_secret_manager_secret_version.google_client_id,
    google_secret_manager_secret_version.google_client_secret,
  ]
}

output "service_name" {
  value = google_cloud_run_v2_service.web.name
}

output "service_url" {
  description = "Default *.run.app URL for the web service."
  value       = google_cloud_run_v2_service.web.uri
}

output "service_account_email" {
  value = google_service_account.web.email
}

output "migrate_job_name" {
  value = length(google_cloud_run_v2_job.db_migrate) > 0 ? google_cloud_run_v2_job.db_migrate[0].name : null
}

output "better_auth_secret_id" {
  description = "Secret Manager secret_id holding BETTER_AUTH_SECRET."
  value       = google_secret_manager_secret.better_auth_secret.secret_id
}

output "google_client_id_secret_id" {
  description = "Secret Manager secret_id holding GOOGLE_CLIENT_ID."
  value       = google_secret_manager_secret.google_client_id.secret_id
}

output "google_client_secret_secret_id" {
  description = "Secret Manager secret_id holding GOOGLE_CLIENT_SECRET."
  value       = google_secret_manager_secret.google_client_secret.secret_id
}

output "gemini_api_key_secret_id" {
  description = "Secret Manager secret_id holding GEMINI_API_KEY."
  value       = google_secret_manager_secret.gemini_api_key.secret_id
}

output "gemini_api_key_secret_name" {
  description = "Full Secret Manager resource ID holding GEMINI_API_KEY."
  value       = google_secret_manager_secret.gemini_api_key.id
}

output "firecrawl_api_key_secret_id" {
  description = "Secret Manager secret_id holding FIRECRAWL_API_KEY."
  value       = google_secret_manager_secret.firecrawl_api_key.secret_id
}

output "agent_internal_secret_id" {
  description = "Secret Manager secret_id holding AGENT_INTERNAL_SECRET."
  value       = google_secret_manager_secret.agent_internal_secret.secret_id
}

output "agent_internal_secret_name" {
  description = "Full Secret Manager resource ID holding AGENT_INTERNAL_SECRET."
  value       = google_secret_manager_secret.agent_internal_secret.id
}
