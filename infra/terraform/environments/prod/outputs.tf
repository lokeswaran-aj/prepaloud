output "artifact_registry_url" {
  description = "Docker image repository URL in GCP Artifact Registry."
  value       = module.artifact_registry.repository_url
}

output "web_service_url" {
  description = "Default Cloud Run HTTPS URL."
  value       = module.web.service_url
}

output "web_service_name" {
  value = module.web.service_name
}

output "migrate_job_name" {
  description = "Cloud Run Job name for running Drizzle SQL migrations."
  value       = module.web.migrate_job_name
}

output "cloud_sql_connection_name" {
  description = "Cloud SQL connection name (for Cloud SQL Auth Proxy or future agent worker)."
  value       = module.database.connection_name
}

output "database_url_secret_id" {
  value = module.database.database_url_secret_id
}

output "better_auth_secret_id" {
  value = module.web.better_auth_secret_id
}

output "google_client_id_secret_id" {
  value = module.web.google_client_id_secret_id
}

output "google_client_secret_secret_id" {
  value = module.web.google_client_secret_secret_id
}

output "gemini_api_key_secret_id" {
  value = module.web.gemini_api_key_secret_id
}

output "firecrawl_api_key_secret_id" {
  value = module.web.firecrawl_api_key_secret_id
}

output "media_bucket_name" {
  value = module.storage.bucket_name
}

output "apex_dns_records" {
  description = "DNS records reported by Cloud Run for prepaloud.com."
  value       = module.domain.apex_dns_records
}

output "www_dns_records" {
  description = "DNS records reported by Cloud Run for www.prepaloud.com."
  value       = module.domain.www_dns_records
}

output "cloudbuild_service_account_email" {
  description = "Least-privilege service account email for Google Cloud Build CI/CD."
  value       = module.cloud_build.service_account_email
}

output "cloudbuild_ci_trigger_id" {
  value = module.cloud_build.ci_trigger_id
}

output "cloudbuild_deploy_trigger_id" {
  value = module.cloud_build.deploy_trigger_id
}

output "cloudbuild_ci_webhook_url" {
  value     = module.cloud_build.ci_webhook_url
  sensitive = true
}

output "cloudbuild_deploy_webhook_url" {
  value     = module.cloud_build.deploy_webhook_url
  sensitive = true
}

output "alert_notification_channel_id" {
  description = "Cloud Monitoring email notification channel ID."
  value       = module.alerts.notification_channel_id
}

output "cloudbuild_failure_alert_policy_id" {
  value = module.alerts.cloudbuild_failure_policy_id
}

output "cloudrun_errors_alert_policy_id" {
  value = module.alerts.cloudrun_errors_policy_id
}

output "agent_errors_alert_policy_id" {
  value = module.alerts.agent_errors_policy_id
}

output "agent_internal_secret_id" {
  value = module.web.agent_internal_secret_id
}

output "livekit_url" {
  description = "Public WebSocket URL for the self-hosted LiveKit SFU on GCP."
  value       = length(module.livekit) > 0 ? module.livekit[0].livekit_url : null
}

output "livekit_static_ip" {
  description = "Static external IPv4 address of the self-hosted LiveKit VM."
  value       = length(module.livekit) > 0 ? module.livekit[0].static_ip : null
}

output "livekit_instance_name" {
  value = length(module.livekit) > 0 ? module.livekit[0].instance_name : null
}

output "livekit_api_key_secret_id" {
  value = length(module.livekit) > 0 ? module.livekit[0].api_key_secret_id : null
}

output "livekit_api_secret_secret_id" {
  value = length(module.livekit) > 0 ? module.livekit[0].api_secret_secret_id : null
}

output "agent_service_name" {
  description = "Cloud Run service name for the Python voice agent worker."
  value       = length(module.agent) > 0 ? module.agent[0].service_name : null
}
