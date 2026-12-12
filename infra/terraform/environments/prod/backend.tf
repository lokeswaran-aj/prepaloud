# Uncomment once you create a dedicated GCS bucket for Terraform state:
#
#   gcloud storage buckets create gs://<YOUR_PROJECT_ID>-tfstate \
#     --location=us-central1 --uniform-bucket-level-access
#   gcloud storage buckets update gs://<YOUR_PROJECT_ID>-tfstate --versioning
#
# terraform {
#   backend "gcs" {
#     bucket = "<YOUR_PROJECT_ID>-tfstate"
#     prefix = "prepaloud/prod"
#   }
# }
