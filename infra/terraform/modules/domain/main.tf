terraform {
  required_providers {
    google = {
      source = "hashicorp/google"
    }
    cloudflare = {
      source = "cloudflare/cloudflare"
    }
  }
}

variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "region" {
  description = "GCP region of the Cloud Run service."
  type        = string
}

variable "service_name" {
  description = "Cloud Run service name to route custom domains to."
  type        = string
}

variable "domain" {
  description = "Root apex domain (e.g. prepaloud.com)."
  type        = string
  default     = "prepaloud.com"
}

variable "enable_domain_mapping" {
  description = "Enable Cloud Run Domain Mapping after verifying domain ownership in Google Search Console."
  type        = bool
  default     = false
}

variable "enable_cloudflare_dns" {
  description = "Automatically create Cloudflare DNS records for apex + www pointing to Cloud Run."
  type        = bool
  default     = false
}

variable "cloudflare_zone_id" {
  description = "Cloudflare Zone ID for prepaloud.com (required when enable_cloudflare_dns = true)."
  type        = string
  default     = ""
}

variable "cloudflare_proxied" {
  description = "Proxy traffic through Cloudflare. Keep false while Cloud Run provisions its initial TLS certificate, then optionally set true with Cloudflare SSL mode = Full (strict)."
  type        = bool
  default     = false
}

# Standard Google Cloud Run Domain Mapping apex IPs (documented by Google Cloud)
locals {
  cloud_run_ipv4 = toset([
    "216.239.32.21",
    "216.239.34.21",
    "216.239.36.21",
    "216.239.38.21",
  ])

  cloud_run_ipv6 = toset([
    "2001:4860:4802:32::15",
    "2001:4860:4802:34::15",
    "2001:4860:4802:36::15",
    "2001:4860:4802:38::15",
  ])
}

resource "google_cloud_run_domain_mapping" "apex" {
  count    = var.enable_domain_mapping ? 1 : 0
  project  = var.project_id
  location = var.region
  name     = var.domain

  metadata {
    namespace = var.project_id
  }

  spec {
    route_name       = var.service_name
    certificate_mode = "AUTOMATIC"
  }
}

resource "google_cloud_run_domain_mapping" "www" {
  count    = var.enable_domain_mapping ? 1 : 0
  project  = var.project_id
  location = var.region
  name     = "www.${var.domain}"

  metadata {
    namespace = var.project_id
  }

  spec {
    route_name       = var.service_name
    certificate_mode = "AUTOMATIC"
  }
}

# Cloudflare DNS records (provider v5 requires fully qualified names to avoid drift)
resource "cloudflare_dns_record" "apex_a" {
  for_each = var.enable_cloudflare_dns ? local.cloud_run_ipv4 : toset([])
  zone_id  = var.cloudflare_zone_id
  name     = var.domain
  type     = "A"
  content  = each.value
  ttl      = 1
  proxied  = var.cloudflare_proxied
  comment  = "Managed by Terraform: PrepAloud Cloud Run apex IPv4"
}

resource "cloudflare_dns_record" "apex_aaaa" {
  for_each = var.enable_cloudflare_dns ? local.cloud_run_ipv6 : toset([])
  zone_id  = var.cloudflare_zone_id
  name     = var.domain
  type     = "AAAA"
  content  = each.value
  ttl      = 1
  proxied  = var.cloudflare_proxied
  comment  = "Managed by Terraform: PrepAloud Cloud Run apex IPv6"
}

resource "cloudflare_dns_record" "www_cname" {
  count   = var.enable_cloudflare_dns ? 1 : 0
  zone_id = var.cloudflare_zone_id
  name    = "www.${var.domain}"
  type    = "CNAME"
  content = "ghs.googlehosted.com"
  ttl     = 1
  proxied = var.cloudflare_proxied
  comment = "Managed by Terraform: PrepAloud Cloud Run www CNAME"
}

output "apex_dns_records" {
  description = "DNS records reported by Google Cloud Run for the apex domain."
  value       = length(google_cloud_run_domain_mapping.apex) > 0 ? google_cloud_run_domain_mapping.apex[0].status[0].resource_records : []
}

output "www_dns_records" {
  description = "DNS records reported by Google Cloud Run for www."
  value       = length(google_cloud_run_domain_mapping.www) > 0 ? google_cloud_run_domain_mapping.www[0].status[0].resource_records : []
}
