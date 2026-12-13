provider "google" {
  project               = var.project_id
  region                = var.region
  user_project_override = true
  billing_project       = var.project_id
}

# Reads CLOUDFLARE_API_TOKEN from environment when enable_cloudflare_dns = true.
provider "cloudflare" {}
