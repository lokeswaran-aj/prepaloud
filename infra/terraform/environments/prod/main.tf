locals {
  required_apis = toset([
    "run.googleapis.com",
    "compute.googleapis.com",
    "artifactregistry.googleapis.com",
    "cloudbuild.googleapis.com",
    "monitoring.googleapis.com",
    "apikeys.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "sqladmin.googleapis.com",
    "secretmanager.googleapis.com",
    "iam.googleapis.com",
    "storage.googleapis.com",
  ])
}

resource "google_project_service" "apis" {
  for_each           = local.required_apis
  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
}

module "artifact_registry" {
  source     = "../../modules/artifact_registry"
  project_id = var.project_id
  region     = var.region

  depends_on = [google_project_service.apis]
}

module "database" {
  source              = "../../modules/database"
  project_id          = var.project_id
  region              = var.region
  environment         = var.environment
  tier                = var.db_tier
  deletion_protection = var.db_deletion_protection

  depends_on = [google_project_service.apis]
}

module "storage" {
  source      = "../../modules/storage"
  project_id  = var.project_id
  region      = var.region
  environment = var.environment

  depends_on = [google_project_service.apis]
}

module "livekit" {
  count                 = var.enable_livekit ? 1 : 0
  source                = "../../modules/livekit"
  project_id            = var.project_id
  region                = var.region
  zone                  = var.livekit_zone
  environment           = var.environment
  domain                = var.domain
  machine_type          = var.livekit_machine_type
  enable_cloudflare_dns = var.enable_cloudflare_dns
  cloudflare_zone_id    = var.cloudflare_zone_id

  depends_on = [google_project_service.apis]
}

module "web" {
  source                         = "../../modules/web"
  project_id                     = var.project_id
  region                         = var.region
  environment                    = var.environment
  web_image                      = var.web_image
  migrator_image                 = var.migrator_image
  app_url                        = "https://${var.domain}"
  posthog_project_token          = var.posthog_project_token
  posthog_host                   = var.posthog_host
  cloud_sql_connection_name      = module.database.connection_name
  database_url_secret_id         = module.database.database_url_secret_id
  database_url_secret_name       = module.database.database_url_secret_name
  storage_bucket_name            = module.storage.bucket_name
  min_instance_count             = var.min_instance_count
  max_instance_count             = var.max_instance_count
  auth_open_signup               = var.auth_open_signup
  enable_google_auth             = var.enable_google_auth
  google_client_id               = var.google_client_id
  google_client_secret           = var.google_client_secret
  gemini_api_key                 = var.gemini_api_key
  firecrawl_api_key              = var.firecrawl_api_key
  enable_livekit                 = var.enable_livekit
  livekit_url                    = var.enable_livekit ? module.livekit[0].livekit_url : ""
  livekit_api_key_secret_id      = var.enable_livekit ? module.livekit[0].api_key_secret_id : ""
  livekit_api_key_secret_name    = var.enable_livekit ? module.livekit[0].api_key_secret_name : ""
  livekit_api_secret_secret_id   = var.enable_livekit ? module.livekit[0].api_secret_secret_id : ""
  livekit_api_secret_secret_name = var.enable_livekit ? module.livekit[0].api_secret_secret_name : ""
  livekit_agent_name             = var.livekit_agent_name

  depends_on = [
    google_project_service.apis,
    module.database,
    module.storage,
    module.livekit,
  ]
}

module "agent" {
  count                          = var.enable_livekit && var.enable_agent && var.agent_image != "" ? 1 : 0
  source                         = "../../modules/agent"
  project_id                     = var.project_id
  region                         = var.region
  environment                    = var.environment
  agent_image                    = var.agent_image
  app_url                        = "https://${var.domain}"
  livekit_url                    = module.livekit[0].livekit_url
  livekit_api_key_secret_id      = module.livekit[0].api_key_secret_id
  livekit_api_key_secret_name    = module.livekit[0].api_key_secret_name
  livekit_api_secret_secret_id   = module.livekit[0].api_secret_secret_id
  livekit_api_secret_secret_name = module.livekit[0].api_secret_secret_name
  gemini_api_key_secret_id       = module.web.gemini_api_key_secret_id
  gemini_api_key_secret_name     = module.web.gemini_api_key_secret_name
  agent_internal_secret_id       = module.web.agent_internal_secret_id
  agent_internal_secret_name     = module.web.agent_internal_secret_name
  agent_name                     = var.livekit_agent_name
  min_instance_count             = var.agent_min_instance_count
  max_instance_count             = var.agent_max_instance_count
  cpu                            = var.agent_cpu
  memory                         = var.agent_memory
  num_idle_processes             = var.agent_num_idle_processes

  depends_on = [
    google_project_service.apis,
    module.livekit,
    module.web,
  ]
}

module "domain" {
  source                = "../../modules/domain"
  project_id            = var.project_id
  region                = var.region
  service_name          = module.web.service_name
  domain                = var.domain
  enable_domain_mapping = var.enable_domain_mapping
  enable_cloudflare_dns = var.enable_cloudflare_dns
  cloudflare_zone_id    = var.cloudflare_zone_id
  cloudflare_proxied    = var.cloudflare_proxied

  depends_on = [module.web]
}

module "cloud_build" {
  source                              = "../../modules/cloud_build"
  project_id                          = var.project_id
  region                              = var.region
  environment                         = var.environment
  github_repository                   = var.github_repository
  github_connection_id                = var.cloudbuild_github_connection_id
  artifact_registry_repository_id     = module.artifact_registry.repository_id
  artifact_registry_url               = module.artifact_registry.repository_url
  runtime_service_account_email       = module.web.service_account_email
  agent_runtime_service_account_email = length(module.agent) > 0 ? module.agent[0].service_account_email : ""
  web_service_name                    = module.web.service_name
  agent_service_name                  = length(module.agent) > 0 ? module.agent[0].service_name : ""
  migrate_job_name                    = module.web.migrate_job_name
  app_url                             = "https://${var.domain}"
  posthog_project_token               = var.posthog_project_token
  posthog_host                        = var.posthog_host

  depends_on = [
    google_project_service.apis,
    module.artifact_registry,
    module.web,
    module.agent,
  ]
}

module "alerts" {
  source             = "../../modules/alerts"
  project_id         = var.project_id
  region             = var.region
  environment        = var.environment
  alert_email        = var.alert_email
  web_service_name   = module.web.service_name
  agent_service_name = length(module.agent) > 0 ? module.agent[0].service_name : ""

  depends_on = [
    google_project_service.apis,
    module.web,
    module.agent,
    module.cloud_build,
  ]
}
