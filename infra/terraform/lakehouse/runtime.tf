# ---------------------------------------------------------------- Runtime identity of the V-SI Cloud Run service
# Least privilege for what the app does at request time: search vectors, read/write live requests, stream request
# events to BigQuery for MIS.
variable "run_service_account" {
  description = "Service account the Cloud Run service `vsi` runs as."
  type        = string
  default     = "350396653536-compute@developer.gserviceaccount.com"
}

locals {
  run_sa = "serviceAccount:${var.run_service_account}"
}

resource "google_project_iam_member" "run_vector_viewer" {
  project = var.project_id
  role    = "roles/vectorsearch.viewer" # includes vectorsearch.dataObjects.search
  member  = local.run_sa
}

resource "google_project_iam_member" "run_firestore_user" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = local.run_sa
}

resource "google_bigquery_dataset_iam_member" "run_silver_writer" {
  dataset_id = google_bigquery_dataset.layer["vsi_silver"].dataset_id
  role       = "roles/bigquery.dataEditor" # streaming inserts into request_events
  member     = local.run_sa
}

# ---------------------------------------------------------------- Request / approval events (Firestore → BigQuery)
resource "google_bigquery_table" "request_events" {
  dataset_id          = google_bigquery_dataset.layer["vsi_silver"].dataset_id
  table_id            = "request_events"
  description         = "Every request status change (created, approved, rejected, next step) streamed from the app."
  deletion_protection = false
  time_partitioning {
    type  = "DAY"
    field = "at"
  }
  schema = jsonencode([
    { name = "request_id", type = "STRING", mode = "REQUIRED" },
    { name = "demo_id", type = "STRING" },
    { name = "asset_id", type = "STRING" },
    { name = "title", type = "STRING" },
    { name = "priority", type = "STRING" },
    { name = "status", type = "STRING" },
    { name = "by", type = "STRING" },
    { name = "approver", type = "STRING" },
    { name = "created_at", type = "TIMESTAMP" },
    { name = "at", type = "TIMESTAMP", mode = "REQUIRED" },
  ])
}

resource "google_bigquery_table" "approvals_kpi" {
  dataset_id          = google_bigquery_dataset.layer["vsi_gold"].dataset_id
  table_id            = "approvals_kpi"
  description         = "MIS: requests, approvals and cycle time per demo / vertical (view over silver.request_events)."
  deletion_protection = false
  view {
    use_legacy_sql = false
    query          = <<-SQL
      WITH r AS (
        SELECT request_id, ANY_VALUE(demo_id) demo_id, MIN(created_at) created_at,
               MIN(IF(status IN ('approved', 'rejected'), `at`, NULL)) decided_at,
               ARRAY_AGG(status ORDER BY `at` DESC LIMIT 1)[OFFSET(0)] last_status
        FROM `${var.project_id}.vsi_silver.request_events` GROUP BY request_id)
      SELECT demo_id, COUNT(*) requests, COUNTIF(last_status = 'pending_approval') pending,
             COUNTIF(last_status IN ('approved', 'next_step')) approved, COUNTIF(last_status = 'rejected') rejected,
             ROUND(AVG(TIMESTAMP_DIFF(decided_at, created_at, SECOND)), 1) avg_seconds_to_decision
      FROM r GROUP BY demo_id
    SQL
  }
  depends_on = [google_bigquery_table.request_events]
}
