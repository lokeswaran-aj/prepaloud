variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "region" {
  description = "GCP region for the Cloud Storage bucket."
  type        = string
}

variable "environment" {
  description = "Environment name (e.g. prod, dev)."
  type        = string
}

resource "google_storage_bucket" "media" {
  project                     = var.project_id
  name                        = "${var.project_id}-prepaloud-media-${var.environment}"
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = var.environment != "prod"

  versioning {
    enabled = var.environment == "prod"
  }
}

output "bucket_name" {
  value = google_storage_bucket.media.name
}

output "bucket_url" {
  value = google_storage_bucket.media.url
}
