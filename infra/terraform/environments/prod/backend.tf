terraform {
  backend "gcs" {
    bucket = "saas-template-475718-tfstate"
    prefix = "prepaloud/prod"
  }
}
