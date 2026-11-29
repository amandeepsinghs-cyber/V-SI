# ---------------------------------------------------------------- Medallion datasets
locals {
  datasets = {
    vsi_bronze = "Bronze: as-received data (object table over the landing zone + raw structured loads). No business logic."
    vsi_silver = "Silver: cleaned, typed, conformed entities; parsed document elements; chunks with provenance; media segments."
    vsi_gold   = "Gold: business-ready marts, KPIs, embeddings (system of record for the vector index), eval results."
  }
}

resource "google_bigquery_dataset" "layer" {
  for_each                   = local.datasets
  dataset_id                 = each.key
  location                   = var.region
  description                = each.value
  delete_contents_on_destroy = false
  labels                     = { medallion = replace(each.key, "vsi_", "") }
  depends_on                 = [google_project_service.this]
}

# ---------------------------------------------------------------- Bronze object table: every landed file is a SQL row
resource "google_bigquery_table" "landing_objects" {
  dataset_id          = google_bigquery_dataset.layer["vsi_bronze"].dataset_id
  table_id            = "landing_objects"
  description         = "Object table over gs://${google_storage_bucket.landing.name} (uri, content_type, size, md5, updated, metadata)."
  deletion_protection = false
  max_staleness       = "0-0 0 1:0:0" # metadata cache refreshed automatically, at most 1 h stale

  external_data_configuration {
    autodetect          = false
    connection_id       = google_bigquery_connection.lake.name
    object_metadata     = "SIMPLE"
    metadata_cache_mode = "AUTOMATIC"
    source_uris         = ["gs://${google_storage_bucket.landing.name}/*"]
  }

  depends_on = [
    google_storage_bucket_iam_member.conn_landing_reader,
  ]
}
