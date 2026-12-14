variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "region" {
  description = "GCP region where Cloud Build and Cloud Run live."
  type        = string
}

variable "environment" {
  description = "Deployment environment label (e.g. prod)."
  type        = string
}

variable "alert_email" {
  description = "Email address to receive Cloud Build failure and Cloud Run error alerts. Leave empty to disable email alerts."
  type        = string
  default     = ""
}

variable "web_service_name" {
  description = "Cloud Run web service name to monitor for server errors."
  type        = string
}

variable "agent_service_name" {
  description = "Optional Cloud Run voice agent service name to monitor for ERROR logs."
  type        = string
  default     = ""
}

locals {
  enabled = var.alert_email != ""
}

resource "google_monitoring_notification_channel" "email" {
  count        = local.enabled ? 1 : 0
  project      = var.project_id
  display_name = "PrepAloud Alerts (${var.environment})"
  type         = "email"

  labels = {
    email_address = var.alert_email
  }
}

# Alerts whenever a Cloud Build job fails or times out (excludes manual cancellations: status.code = 1)
resource "google_monitoring_alert_policy" "cloudbuild_failure" {
  count        = local.enabled ? 1 : 0
  project      = var.project_id
  display_name = "PrepAloud Cloud Build failure or timeout (${var.environment})"
  combiner     = "OR"
  severity     = "ERROR"

  notification_channels = [google_monitoring_notification_channel.email[0].id]

  conditions {
    display_name = "Cloud Build job failed or timed out"

    condition_matched_log {
      filter = join("\n", [
        "resource.type=\"build\"",
        "logName=\"projects/${var.project_id}/logs/cloudaudit.googleapis.com%2Factivity\"",
        "severity=\"ERROR\"",
        "protoPayload.status.code!=0",
        "protoPayload.status.code!=1",
      ])

      label_extractors = {
        build_id    = "EXTRACT(resource.labels.build_id)"
        trigger_id  = "EXTRACT(resource.labels.build_trigger_id)"
        status_code = "EXTRACT(protoPayload.status.code)"
      }
    }
  }

  alert_strategy {
    auto_close = "1800s"

    notification_rate_limit {
      period = "300s"
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "[PrepAloud ${var.environment}] Cloud Build failed or timed out"
    content   = <<-EOT
      A Google Cloud Build job in **${var.project_id}** (${var.region}) failed or timed out.

      - **Build ID**: `$${log.extracted_label.build_id}`
      - **Trigger ID**: `$${log.extracted_label.trigger_id}`
      - **gRPC Status Code**: `$${log.extracted_label.status_code}` (`4` = timeout, `9` = build failure)
      - **Cloud Build History**: https://console.cloud.google.com/cloud-build/builds;region=${var.region}?project=${var.project_id}
    EOT
  }
}

# Alerts whenever the Cloud Run web service emits an ERROR log (structured JSON errors, DB pool errors, 5xx)
resource "google_monitoring_alert_policy" "cloudrun_errors" {
  count        = local.enabled ? 1 : 0
  project      = var.project_id
  display_name = "PrepAloud Web Cloud Run server errors (${var.environment})"
  combiner     = "OR"
  severity     = "ERROR"

  notification_channels = [google_monitoring_notification_channel.email[0].id]

  conditions {
    display_name = "Cloud Run service logged an ERROR"

    condition_matched_log {
      filter = join("\n", [
        "resource.type=\"cloud_run_revision\"",
        "resource.labels.service_name=\"${var.web_service_name}\"",
        "severity=\"ERROR\"",
      ])

      label_extractors = {
        revision = "EXTRACT(resource.labels.revision_name)"
        event    = "EXTRACT(jsonPayload.event)"
        path     = "EXTRACT(jsonPayload.path)"
      }
    }
  }

  alert_strategy {
    auto_close = "1800s"

    notification_rate_limit {
      period = "300s"
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "[PrepAloud ${var.environment}] Cloud Run server ERROR on ${var.web_service_name}"
    content   = <<-EOT
      The **${var.web_service_name}** Cloud Run service logged an `ERROR` entry.

      - **Revision**: `$${log.extracted_label.revision}`
      - **Event**: `$${log.extracted_label.event}`
      - **Path**: `$${log.extracted_label.path}`
      - **Logs Explorer**: https://console.cloud.google.com/run/detail/${var.region}/${var.web_service_name}/logs?project=${var.project_id}
    EOT
  }
}

# Alerts whenever the Cloud Run voice agent emits an ERROR log
resource "google_monitoring_alert_policy" "agent_errors" {
  count        = local.enabled && var.agent_service_name != "" ? 1 : 0
  project      = var.project_id
  display_name = "PrepAloud Voice Agent Cloud Run errors (${var.environment})"
  combiner     = "OR"
  severity     = "ERROR"

  notification_channels = [google_monitoring_notification_channel.email[0].id]

  conditions {
    display_name = "Voice agent Cloud Run service logged an ERROR"

    condition_matched_log {
      filter = join("\n", [
        "resource.type=\"cloud_run_revision\"",
        "resource.labels.service_name=\"${var.agent_service_name}\"",
        "severity=\"ERROR\"",
      ])

      label_extractors = {
        revision = "EXTRACT(resource.labels.revision_name)"
      }
    }
  }

  alert_strategy {
    auto_close = "1800s"

    notification_rate_limit {
      period = "300s"
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "[PrepAloud ${var.environment}] Cloud Run ERROR on ${var.agent_service_name}"
    content   = <<-EOT
      The **${var.agent_service_name}** Cloud Run voice agent logged an `ERROR` entry.

      - **Revision**: `$${log.extracted_label.revision}`
      - **Logs Explorer**: https://console.cloud.google.com/run/detail/${var.region}/${var.agent_service_name}/logs?project=${var.project_id}
    EOT
  }
}

output "notification_channel_id" {
  description = "Cloud Monitoring email notification channel ID."
  value       = local.enabled ? google_monitoring_notification_channel.email[0].id : null
}

output "cloudbuild_failure_policy_id" {
  value = local.enabled ? google_monitoring_alert_policy.cloudbuild_failure[0].id : null
}

output "cloudrun_errors_policy_id" {
  value = local.enabled ? google_monitoring_alert_policy.cloudrun_errors[0].id : null
}

output "agent_errors_policy_id" {
  value = length(google_monitoring_alert_policy.agent_errors) > 0 ? google_monitoring_alert_policy.agent_errors[0].id : null
}
