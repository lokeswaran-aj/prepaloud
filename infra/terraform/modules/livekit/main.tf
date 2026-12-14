terraform {
  required_providers {
    google = {
      source = "hashicorp/google"
    }
    cloudflare = {
      source = "cloudflare/cloudflare"
    }
    random = {
      source = "hashicorp/random"
    }
  }
}

variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "region" {
  description = "GCP region where the LiveKit VM and static IP live."
  type        = string
}

variable "zone" {
  description = "Optional GCE zone (defaults to <region>-a)."
  type        = string
  default     = ""
}

variable "environment" {
  description = "Environment label (e.g. prod)."
  type        = string
}

variable "domain" {
  description = "Root apex domain (e.g. prepaloud.com). LiveKit uses livekit.<domain> and turn.<domain>."
  type        = string
  default     = "prepaloud.com"
}

variable "machine_type" {
  description = "GCE machine type for the self-hosted LiveKit SFU VM."
  type        = string
  default     = "e2-standard-2"
}

variable "livekit_image" {
  description = "Open-source LiveKit server Docker image."
  type        = string
  default     = "livekit/livekit-server:v1.9"
}

variable "caddy_image" {
  description = "LiveKit Caddy Layer4 Docker image for automatic TLS and TURN/TLS multiplexing on port 443."
  type        = string
  default     = "livekit/caddyl4:latest"
}

variable "enable_cloudflare_dns" {
  description = "Automatically manage unproxied Cloudflare A records for livekit.<domain> and turn.<domain>."
  type        = bool
  default     = false
}

variable "cloudflare_zone_id" {
  description = "Cloudflare Zone ID for var.domain (required when enable_cloudflare_dns = true)."
  type        = string
  default     = ""
}

locals {
  zone           = var.zone != "" ? var.zone : "${var.region}-a"
  livekit_domain = "livekit.${var.domain}"
  turn_domain    = "turn.${var.domain}"
  network_tag    = "prepaloud-livekit-${var.environment}"
}

# Dedicated least-privilege Service Account for the LiveKit GCE VM
resource "google_service_account" "livekit" {
  project      = var.project_id
  account_id   = "prepaloud-livekit-${var.environment}"
  display_name = "PrepAloud LiveKit SFU (${var.environment})"
}

resource "google_project_iam_member" "livekit_logs" {
  project = var.project_id
  role    = "roles/logging.logWriter"
  member  = "serviceAccount:${google_service_account.livekit.email}"
}

resource "google_project_iam_member" "livekit_metrics" {
  project = var.project_id
  role    = "roles/monitoring.metricWriter"
  member  = "serviceAccount:${google_service_account.livekit.email}"
}

# Auto-generated LiveKit API key & secret stored in GCP Secret Manager
resource "random_string" "api_key_suffix" {
  length  = 16
  special = false
  upper   = true
  lower   = true
  numeric = true
}

resource "random_password" "api_secret" {
  length  = 48
  special = false
}

resource "google_secret_manager_secret" "api_key" {
  project   = var.project_id
  secret_id = "prepaloud-livekit-api-key-${var.environment}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "api_key" {
  secret      = google_secret_manager_secret.api_key.id
  secret_data = "API${random_string.api_key_suffix.result}"
}

resource "google_secret_manager_secret_iam_member" "livekit_api_key_access" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.api_key.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.livekit.email}"
}

resource "google_secret_manager_secret" "api_secret" {
  project   = var.project_id
  secret_id = "prepaloud-livekit-api-secret-${var.environment}"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "api_secret" {
  secret      = google_secret_manager_secret.api_secret.id
  secret_data = random_password.api_secret.result
}

resource "google_secret_manager_secret_iam_member" "livekit_api_secret_access" {
  project   = var.project_id
  secret_id = google_secret_manager_secret.api_secret.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.livekit.email}"
}

# Static regional external IPv4 for DNS (livekit.<domain> & turn.<domain>)
resource "google_compute_address" "livekit" {
  project = var.project_id
  region  = var.region
  name    = "prepaloud-livekit-ip-${var.environment}"
}

# Firewall rules scoped strictly to the LiveKit VM network tag
resource "google_compute_firewall" "livekit_ingress" {
  project = var.project_id
  name    = "prepaloud-livekit-ingress-${var.environment}"
  network = "default"

  direction     = "INGRESS"
  source_ranges = ["0.0.0.0/0"]
  target_tags   = [local.network_tag]

  # 80: ACME HTTP-01 TLS issuance, 443: HTTPS/WSS signaling + TURN/TLS, 7881: WebRTC/TCP
  allow {
    protocol = "tcp"
    ports    = ["80", "443", "7881"]
  }

  # 3478: TURN/UDP, 50000-60000: WebRTC ICE/UDP media
  allow {
    protocol = "udp"
    ports    = ["3478", "50000-60000"]
  }
}

# Unproxied Cloudflare A records (WebRTC/TURN & ACME TLS require direct IP, never Cloudflare proxy)
resource "cloudflare_dns_record" "livekit_a" {
  count   = var.enable_cloudflare_dns ? 1 : 0
  zone_id = var.cloudflare_zone_id
  name    = local.livekit_domain
  type    = "A"
  content = google_compute_address.livekit.address
  ttl     = 1
  proxied = false
  comment = "Managed by Terraform: PrepAloud self-hosted LiveKit SFU"
}

resource "cloudflare_dns_record" "turn_a" {
  count   = var.enable_cloudflare_dns ? 1 : 0
  zone_id = var.cloudflare_zone_id
  name    = local.turn_domain
  type    = "A"
  content = google_compute_address.livekit.address
  ttl     = 1
  proxied = false
  comment = "Managed by Terraform: PrepAloud self-hosted LiveKit TURN/TLS"
}

resource "google_compute_instance" "livekit" {
  project      = var.project_id
  zone         = local.zone
  name         = "prepaloud-livekit-${var.environment}"
  machine_type = var.machine_type
  tags         = [local.network_tag]

  allow_stopping_for_update = true

  boot_disk {
    initialize_params {
      image = "ubuntu-os-cloud/ubuntu-2404-lts-amd64"
      size  = 30
      type  = "pd-balanced"
    }
  }

  network_interface {
    network = "default"
    access_config {
      nat_ip = google_compute_address.livekit.address
    }
  }

  service_account {
    email  = google_service_account.livekit.email
    scopes = ["cloud-platform"]
  }

  metadata_startup_script = templatefile("${path.module}/startup-script.sh.tftpl", {
    project_id           = var.project_id
    api_key_secret_id    = google_secret_manager_secret.api_key.secret_id
    api_secret_secret_id = google_secret_manager_secret.api_secret.secret_id
    livekit_domain       = local.livekit_domain
    turn_domain          = local.turn_domain
    livekit_image        = var.livekit_image
    caddy_image          = var.caddy_image
  })

  depends_on = [
    google_secret_manager_secret_iam_member.livekit_api_key_access,
    google_secret_manager_secret_iam_member.livekit_api_secret_access,
    google_secret_manager_secret_version.api_key,
    google_secret_manager_secret_version.api_secret,
    google_compute_firewall.livekit_ingress,
  ]
}

output "livekit_url" {
  description = "Public WebSocket URL for the self-hosted LiveKit server."
  value       = "wss://${local.livekit_domain}"
}

output "livekit_domain" {
  value = local.livekit_domain
}

output "turn_domain" {
  value = local.turn_domain
}

output "static_ip" {
  description = "Static external IPv4 address of the LiveKit VM."
  value       = google_compute_address.livekit.address
}

output "instance_name" {
  value = google_compute_instance.livekit.name
}

output "instance_zone" {
  value = google_compute_instance.livekit.zone
}

output "api_key_secret_id" {
  description = "Secret Manager secret_id for LIVEKIT_API_KEY."
  value       = google_secret_manager_secret.api_key.secret_id
}

output "api_key_secret_name" {
  description = "Full Secret Manager resource ID for LIVEKIT_API_KEY."
  value       = google_secret_manager_secret.api_key.id
}

output "api_secret_secret_id" {
  description = "Secret Manager secret_id for LIVEKIT_API_SECRET."
  value       = google_secret_manager_secret.api_secret.secret_id
}

output "api_secret_secret_name" {
  description = "Full Secret Manager resource ID for LIVEKIT_API_SECRET."
  value       = google_secret_manager_secret.api_secret.id
}
