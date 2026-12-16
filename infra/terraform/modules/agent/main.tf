terraform {
  required_providers {
    google = {
      source = "hashicorp/google"
    }
  }
}

variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "region" {
  description = "GCP region for the Cloud Run voice agent service."
  type        = string
}

variable "environment" {
  description = "Environment label (e.g. prod)."
  type        = string
}

variable "agent_image" {
  description = "Container image URI for the PrepAloud Python LiveKit voice agent."
  type        = string
}

variable "app_url" {
  description = "Public PrepAloud web URL used by the agent for internal session callbacks (PREPALOUD_API_URL)."
  type        = string
}

variable "livekit_url" {
  description = "Self-hosted LiveKit WebSocket URL (e.g. wss://livekit.prepaloud.com)."
  type        = string
}

variable "livekit_api_key_secret_id" {
  description = "Secret Manager secret_id for LIVEKIT_API_KEY."
  type        = string
}

variable "livekit_api_key_secret_name" {
  description = "Full Secret Manager resource ID for LIVEKIT_API_KEY IAM binding."
  type        = string
}

variable "livekit_api_secret_secret_id" {
  description = "Secret Manager secret_id for LIVEKIT_API_SECRET."
  type        = string
}

variable "livekit_api_secret_secret_name" {
  description = "Full Secret Manager resource ID for LIVEKIT_API_SECRET IAM binding."
  type        = string
}

variable "gemini_api_key_secret_id" {
  description = "Secret Manager secret_id for GEMINI_API_KEY."
  type        = string
}

variable "gemini_api_key_secret_name" {
  description = "Full Secret Manager resource ID for GEMINI_API_KEY IAM binding."
  type        = string
}

variable "agent_internal_secret_id" {
  description = "Secret Manager secret_id for AGENT_INTERNAL_SECRET."
  type        = string
}

variable "agent_internal_secret_name" {
  description = "Full Secret Manager resource ID for AGENT_INTERNAL_SECRET IAM binding."
  type        = string
}

variable "agent_name" {
  description = "LiveKit explicit agent dispatch name."
  type        = string
  default     = "prepaloud-interviewer"
}

variable "min_instance_count" {
  description = "Minimum warm Cloud Run voice agent instances (must be >= 1 so a worker stays registered with LiveKit)."
  type        = number
  default     = 1
}

variable "max_instance_count" {
  description = "Maximum Cloud Run voice agent instances. Keep equal to min_instance_count (1) because Cloud Run Services autoscale on inbound HTTP traffic and will SIGKILL transient extra outbound-WebSocket worker instances mid-call."
  type        = number
  default     = 1
}

variable "cpu" {
  description = "vCPU limit per agent instance."
  type        = string
  default     = "2"
}

variable "memory" {
  description = "Memory limit per agent instance (each prewarmed process loads ~450MB of VAD + turn-detector ONNX weights)."
  type        = string
  default     = "4Gi"
}

variable "num_idle_processes" {
  description = "Number of prewarmed idle worker processes per container."
  type        = number
  default     = 1
}

# Dedicated least-privilege Service Account for the Python voice agent worker
resource "google_service_account" "agent" {
  project      = var.project_id
  account_id   = "prepaloud-agent-${var.environment}"
  display_name = "PrepAloud Voice Agent (${var.environment})"
}

resource "google_secret_manager_secret_iam_member" "livekit_api_key_access" {
  project   = var.project_id
  secret_id = var.livekit_api_key_secret_name
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.agent.email}"
}

resource "google_secret_manager_secret_iam_member" "livekit_api_secret_access" {
  project   = var.project_id
  secret_id = var.livekit_api_secret_secret_name
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.agent.email}"
}

resource "google_secret_manager_secret_iam_member" "gemini_api_key_access" {
  project   = var.project_id
  secret_id = var.gemini_api_key_secret_name
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.agent.email}"
}

resource "google_secret_manager_secret_iam_member" "agent_internal_secret_access" {
  project   = var.project_id
  secret_id = var.agent_internal_secret_name
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.agent.email}"
}

resource "google_cloud_run_v2_service" "agent" {
  project             = var.project_id
  name                = "prepaloud-agent-${var.environment}"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_INTERNAL_ONLY"
  deletion_protection = false

  template {
    service_account = google_service_account.agent.email
    timeout         = "3600s"

    scaling {
      min_instance_count = var.min_instance_count
      max_instance_count = var.max_instance_count
    }

    containers {
      image = var.agent_image

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = var.cpu
          memory = var.memory
        }
        # CRITICAL: LiveKit voice workers connect outbound over WebSocket with no inbound HTTP
        # requests during calls. cpu_idle must stay false so Cloud Run never throttles VAD/audio.
        cpu_idle          = false
        startup_cpu_boost = true
      }

      env {
        name  = "LIVEKIT_URL"
        value = var.livekit_url
      }

      env {
        name = "LIVEKIT_API_KEY"
        value_source {
          secret_key_ref {
            secret  = var.livekit_api_key_secret_id
            version = "latest"
          }
        }
      }

      env {
        name = "LIVEKIT_API_SECRET"
        value_source {
          secret_key_ref {
            secret  = var.livekit_api_secret_secret_id
            version = "latest"
          }
        }
      }

      env {
        name = "GEMINI_API_KEY"
        value_source {
          secret_key_ref {
            secret  = var.gemini_api_key_secret_id
            version = "latest"
          }
        }
      }

      env {
        name  = "PREPALOUD_API_URL"
        value = var.app_url
      }

      env {
        name = "AGENT_INTERNAL_SECRET"
        value_source {
          secret_key_ref {
            secret  = var.agent_internal_secret_id
            version = "latest"
          }
        }
      }

      env {
        name  = "LIVEKIT_AGENT_NAME"
        value = var.agent_name
      }

      env {
        name  = "GOOGLE_GENAI_API_VERSION"
        value = "v1beta"
      }

      env {
        name  = "AGENT_NUM_IDLE_PROCESSES"
        value = tostring(var.num_idle_processes)
      }

      startup_probe {
        http_get {
          path = "/"
        }
        initial_delay_seconds = 10
        period_seconds        = 10
        timeout_seconds       = 5
        failure_threshold     = 18
      }

      liveness_probe {
        http_get {
          path = "/"
        }
        period_seconds    = 30
        timeout_seconds   = 5
        failure_threshold = 3
      }
    }
  }

  traffic {
    type    = "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST"
    percent = 100
  }

  # Image tag updates are rolled out by Cloud Build CI/CD with immutable commit SHAs
  lifecycle {
    ignore_changes = [
      template[0].containers[0].image,
    ]
  }

  depends_on = [
    google_secret_manager_secret_iam_member.livekit_api_key_access,
    google_secret_manager_secret_iam_member.livekit_api_secret_access,
    google_secret_manager_secret_iam_member.gemini_api_key_access,
    google_secret_manager_secret_iam_member.agent_internal_secret_access,
  ]
}

output "service_name" {
  value = google_cloud_run_v2_service.agent.name
}

output "service_account_email" {
  value = google_service_account.agent.email
}
