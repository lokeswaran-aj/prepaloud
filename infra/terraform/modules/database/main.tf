variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "region" {
  description = "GCP region for Cloud SQL."
  type        = string
}

variable "environment" {
  description = "Environment name (e.g. prod, dev)."
  type        = string
}

variable "tier" {
  description = "Cloud SQL machine tier (e.g. db-f1-micro for early beta, db-custom-1-3840 for growth)."
  type        = string
  default     = "db-f1-micro"
}

variable "deletion_protection" {
  description = "Prevent accidental Cloud SQL instance deletion."
  type        = bool
  default     = true
}

variable "db_name" {
  description = "PostgreSQL database name."
  type        = string
  default     = "prepaloud"
}

variable "db_user" {
  description = "PostgreSQL application user."
  type        = string
  default     = "prepaloud"
}

resource "random_password" "db_password" {
  length  = 32
  special = false
}

resource "google_sql_database_instance" "postgres" {
  project             = var.project_id
  name                = "prepaloud-pg-${var.environment}"
  region              = var.region
  database_version    = "POSTGRES_17"
  deletion_protection = var.deletion_protection

  settings {
    tier              = var.tier
    edition           = "ENTERPRISE"
    availability_type = "ZONAL"
    disk_autoresize   = true
    disk_size         = 10
    disk_type         = "PD_SSD"

    backup_configuration {
      enabled                        = true
      start_time                     = "03:00"
      point_in_time_recovery_enabled = var.environment == "prod"
    }

    ip_configuration {
      ipv4_enabled = true
      ssl_mode     = "ENCRYPTED_ONLY"
    }

    insights_config {
      query_insights_enabled = true
    }
  }
}

resource "google_sql_database" "app" {
  project  = var.project_id
  instance = google_sql_database_instance.postgres.name
  name     = var.db_name
}

resource "google_sql_user" "app" {
  project  = var.project_id
  instance = google_sql_database_instance.postgres.name
  name     = var.db_user
  password = random_password.db_password.result
}

# Store the Cloud Run Unix-socket DATABASE_URL directly in Secret Manager
locals {
  database_url = "postgresql://${var.db_user}:${random_password.db_password.result}@localhost/${var.db_name}?host=/cloudsql/${google_sql_database_instance.postgres.connection_name}"
}

resource "google_secret_manager_secret" "database_url" {
  project   = var.project_id
  secret_id = "prepaloud-database-url-${var.environment}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "database_url" {
  secret      = google_secret_manager_secret.database_url.id
  secret_data = local.database_url
}

output "instance_name" {
  value = google_sql_database_instance.postgres.name
}

output "connection_name" {
  description = "Cloud SQL connection name (project:region:instance)."
  value       = google_sql_database_instance.postgres.connection_name
}

output "database_url_secret_id" {
  description = "Secret Manager secret_id holding DATABASE_URL for Cloud Run."
  value       = google_secret_manager_secret.database_url.secret_id
}

output "database_url_secret_name" {
  description = "Full Secret Manager resource name."
  value       = google_secret_manager_secret.database_url.id
}

output "database_url_secret_version" {
  value = google_secret_manager_secret_version.database_url.id
}
