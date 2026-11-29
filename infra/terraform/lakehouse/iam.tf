# ---------------------------------------------------------------- Pipeline identity (least privilege per layer)
resource "google_service_account" "pipeline" {
  account_id   = "vsi-pipeline"
  display_name = "V-SI lakehouse pipeline (landing → bronze → silver → gold → vector)"
}

locals {
  pipeline = "serviceAccount:${google_service_account.pipeline.email}"
  pipeline_project_roles = [
    "roles/bigquery.jobUser",
    "roles/aiplatform.user",    # Gemini parsing + gemini-embedding-2
    "roles/vectorsearch.admin", # import / upsert data objects into the collection
  ]
}

resource "google_project_iam_member" "pipeline" {
  for_each = toset(local.pipeline_project_roles)
  project  = var.project_id
  role     = each.value
  member   = local.pipeline
}

resource "google_storage_bucket_iam_member" "pipeline_landing_read" {
  bucket = google_storage_bucket.landing.name
  role   = "roles/storage.objectViewer"
  member = local.pipeline
}

resource "google_storage_bucket_iam_member" "pipeline_processed_write" {
  bucket = google_storage_bucket.processed.name
  role   = "roles/storage.objectAdmin"
  member = local.pipeline
}

resource "google_bigquery_dataset_iam_member" "pipeline_layers" {
  for_each   = google_bigquery_dataset.layer
  dataset_id = each.value.dataset_id
  role       = "roles/bigquery.dataEditor"
  member     = local.pipeline
}
