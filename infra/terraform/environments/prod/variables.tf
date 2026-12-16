variable "project_id" {
  description = "GCP Project ID to deploy PrepAloud into."
  type        = string
}

variable "region" {
  description = "Primary GCP region (must support Cloud Run Domain Mapping, e.g. us-central1, us-east1, europe-west1, asia-southeast1)."
  type        = string
  default     = "us-central1"
}

variable "environment" {
  description = "Deployment environment label."
  type        = string
  default     = "prod"
}

variable "domain" {
  description = "Custom apex domain hosted on Cloudflare."
  type        = string
  default     = "prepaloud.com"
}

variable "web_image" {
  description = "Container image URI for the Next.js web service. Start with the placeholder for initial bootstrap, then switch to your Artifact Registry image."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "migrator_image" {
  description = "Optional container image URI built from the migrator target in web/Dockerfile for the Drizzle migration Cloud Run Job."
  type        = string
  default     = ""
}

variable "db_tier" {
  description = "Cloud SQL PostgreSQL tier (db-f1-micro for low-cost early launch; upgrade to db-custom-1-3840+ for scale)."
  type        = string
  default     = "db-f1-micro"
}

variable "db_deletion_protection" {
  description = "Protect Cloud SQL instance from accidental deletion."
  type        = bool
  default     = true
}

variable "min_instance_count" {
  description = "Minimum Cloud Run web instances (0 scales to zero when idle)."
  type        = number
  default     = 0
}

variable "max_instance_count" {
  description = "Maximum Cloud Run web instances."
  type        = number
  default     = 10
}

variable "enable_domain_mapping" {
  description = "Set true after verifying prepaloud.com ownership in Google Search Console."
  type        = bool
  default     = false
}

variable "enable_cloudflare_dns" {
  description = "Set true (with CLOUDFLARE_API_TOKEN exported and cloudflare_zone_id set) to let Terraform manage Cloudflare DNS records."
  type        = bool
  default     = false
}

variable "cloudflare_zone_id" {
  description = "Cloudflare Zone ID for prepaloud.com."
  type        = string
  default     = ""
}

variable "cloudflare_proxied" {
  description = "Proxy DNS through Cloudflare. Keep false until Cloud Run finishes issuing its TLS cert, then optionally set true with SSL mode = Full (strict)."
  type        = bool
  default     = false
}

variable "posthog_project_token" {
  description = "Optional PostHog project token (phc_...) for server-side analytics."
  type        = string
  default     = ""
}

variable "posthog_host" {
  description = "Optional PostHog ingestion host (https://us.i.posthog.com or https://eu.i.posthog.com)."
  type        = string
  default     = ""
}

variable "github_repository" {
  description = "GitHub repository (owner/repo) for Cloud Build triggers."
  type        = string
  default     = "lokeswaran-aj/prepaloud"
}

variable "cloudbuild_github_connection_id" {
  description = "Optional Cloud Build 2nd-gen GitHub connection ID in var.region (e.g. prepaloud-github) to enable PR CI and manually-approved prod deploy triggers."
  type        = string
  default     = ""
}

variable "auth_open_signup" {
  description = "Set true when launching publicly to allow any Google account to sign up without a waitlist invite."
  type        = bool
  default     = false
}

variable "enable_google_auth" {
  description = "Mount GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET from Secret Manager into Cloud Run (enable after adding secret versions via gcloud or TF_VAR_*)."
  type        = bool
  default     = false
}

variable "google_client_id" {
  description = "Optional Google OAuth 2.0 Client ID (prefer passing via TF_VAR_google_client_id or `gcloud secrets versions add`)."
  type        = string
  sensitive   = true
  default     = ""
}

variable "google_client_secret" {
  description = "Optional Google OAuth 2.0 Client Secret (prefer passing via TF_VAR_google_client_secret or `gcloud secrets versions add`)."
  type        = string
  sensitive   = true
  default     = ""
}

variable "gemini_api_key" {
  description = "Optional Gemini API key (prefer passing via TF_VAR_gemini_api_key or `gcloud secrets versions add`)."
  type        = string
  sensitive   = true
  default     = ""
}

variable "firecrawl_api_key" {
  description = "Optional Firecrawl API key (prefer passing via TF_VAR_firecrawl_api_key or `gcloud secrets versions add`)."
  type        = string
  sensitive   = true
  default     = ""
}

variable "alert_email" {
  description = "Optional email address for GCP Cloud Monitoring alerts (Cloud Build failures/timeouts and Cloud Run ERROR logs)."
  type        = string
  default     = ""
}

variable "enable_livekit" {
  description = "Provision self-hosted open-source LiveKit SFU on GCP Compute Engine (with static IP, firewall, Secret Manager keys, and Cloudflare DNS)."
  type        = bool
  default     = false
}

variable "livekit_machine_type" {
  description = "GCE machine type for the self-hosted LiveKit SFU VM."
  type        = string
  default     = "e2-standard-2"
}

variable "livekit_zone" {
  description = "Optional GCE zone for the LiveKit VM (defaults to <region>-a)."
  type        = string
  default     = ""
}

variable "livekit_agent_name" {
  description = "LiveKit explicit agent dispatch name shared between web and the voice agent."
  type        = string
  default     = "prepaloud-interviewer"
}

variable "enable_agent" {
  description = "Provision the Python voice agent worker on GCP Cloud Run (requires enable_livekit = true and agent_image set)."
  type        = bool
  default     = false
}

variable "agent_image" {
  description = "Container image URI for the Python voice agent built from agent/Dockerfile."
  type        = string
  default     = ""
}

variable "agent_min_instance_count" {
  description = "Minimum warm Cloud Run voice agent instances (keep >= 1 so a worker stays registered with LiveKit)."
  type        = number
  default     = 1
}

variable "agent_max_instance_count" {
  description = "Maximum Cloud Run voice agent instances. Pin to agent_min_instance_count (1) so Cloud Run never scales down a transient instance mid-interview."
  type        = number
  default     = 1
}

variable "agent_cpu" {
  description = "vCPU limit per Cloud Run voice agent instance."
  type        = string
  default     = "2"
}

variable "agent_memory" {
  description = "Memory limit per Cloud Run voice agent instance."
  type        = string
  default     = "4Gi"
}

variable "agent_num_idle_processes" {
  description = "Prewarmed idle worker processes per Cloud Run voice agent container."
  type        = number
  default     = 1
}
