provider "google" {
  project = var.project_id
  region  = var.region
}

# Reads CLOUDFLARE_API_TOKEN from environment when enable_cloudflare_dns = true.
provider "cloudflare" {}
