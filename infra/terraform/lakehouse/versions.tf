terraform {
  required_version = ">= 1.6"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.12"
    }
  }
  # State is local for the demo (git-ignored). For the org-wide rollout move it to a GCS backend:
  # backend "gcs" { bucket = "<org>-tfstate" prefix = "vsi/lakehouse" }
}

provider "google" {
  project               = var.project_id
  region                = var.region
  user_project_override = true
  billing_project       = var.project_id
  default_labels = {
    app       = "v-si"
    layer     = "lakehouse"
    managedby = "terraform"
    datacloud = "jetski"
  }
}
