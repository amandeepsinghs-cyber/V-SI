# Only the services this lakehouse uses. disable_on_destroy=false so `terraform destroy` never switches off
# APIs that other workloads (e.g. the existing V-SI Cloud Run service) depend on.
locals {
  services = [
    "cloudresourcemanager.googleapis.com", # required by Terraform for project IAM / service reads
    "storage.googleapis.com",
    "bigquery.googleapis.com",
    "bigqueryconnection.googleapis.com",
    "aiplatform.googleapis.com",
    "dataplex.googleapis.com",
    "firestore.googleapis.com",
    "vectorsearch.googleapis.com",
  ]
}

resource "google_project_service" "this" {
  for_each           = toset(local.services)
  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
}
