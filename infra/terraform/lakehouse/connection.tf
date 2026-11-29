# ---------------------------------------------------------------- Cloud-resource connection
# Used by BigQuery object tables (read files in the landing bucket) and remote Vertex AI models (embeddings).
resource "google_bigquery_connection" "lake" {
  connection_id = "vsi-lake"
  location      = var.region
  friendly_name = "V-SI lakehouse (object tables + Vertex AI)"
  description   = "Cloud resource connection for object tables over the landing zone and remote embedding models."
  cloud_resource {}
  depends_on = [google_project_service.this]
}

locals {
  connection_sa = "serviceAccount:${google_bigquery_connection.lake.cloud_resource[0].service_account_id}"
}

resource "google_storage_bucket_iam_member" "conn_landing_reader" {
  bucket = google_storage_bucket.landing.name
  role   = "roles/storage.objectViewer"
  member = local.connection_sa
}

resource "google_storage_bucket_iam_member" "conn_processed_reader" {
  bucket = google_storage_bucket.processed.name
  role   = "roles/storage.objectViewer"
  member = local.connection_sa
}

resource "google_project_iam_member" "conn_vertex_user" {
  project = var.project_id
  role    = "roles/aiplatform.user"
  member  = local.connection_sa
}
