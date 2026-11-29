# ---------------------------------------------------------------- Governance view of the medallion layers
resource "google_dataplex_lake" "vsi" {
  count        = var.enable_dataplex ? 1 : 0
  name         = "vsi-lakehouse"
  location     = var.region
  display_name = "V-SI Lakehouse"
  description  = "Medallion lakehouse for Vedanta connected-worker data: landing/bronze (raw) and silver/gold (curated)."
  depends_on   = [google_project_service.this]
}

resource "google_dataplex_zone" "raw" {
  count        = var.enable_dataplex ? 1 : 0
  name         = "raw"
  lake         = google_dataplex_lake.vsi[0].name
  location     = var.region
  type         = "RAW"
  display_name = "Raw (landing + bronze)"
  resource_spec { location_type = "SINGLE_REGION" }
  discovery_spec { enabled = true }
}

resource "google_dataplex_zone" "curated" {
  count        = var.enable_dataplex ? 1 : 0
  name         = "curated"
  lake         = google_dataplex_lake.vsi[0].name
  location     = var.region
  type         = "CURATED"
  display_name = "Curated (silver + gold)"
  resource_spec { location_type = "SINGLE_REGION" }
  discovery_spec { enabled = true }
}

locals {
  dataplex_assets = var.enable_dataplex ? {
    landing   = { zone = "raw", type = "STORAGE_BUCKET", name = "projects/${var.project_id}/buckets/${google_storage_bucket.landing.name}" }
    bronze    = { zone = "raw", type = "BIGQUERY_DATASET", name = "projects/${var.project_id}/datasets/vsi_bronze" }
    processed = { zone = "curated", type = "STORAGE_BUCKET", name = "projects/${var.project_id}/buckets/${google_storage_bucket.processed.name}" }
    silver    = { zone = "curated", type = "BIGQUERY_DATASET", name = "projects/${var.project_id}/datasets/vsi_silver" }
    gold      = { zone = "curated", type = "BIGQUERY_DATASET", name = "projects/${var.project_id}/datasets/vsi_gold" }
  } : {}
}

resource "google_dataplex_asset" "layer" {
  for_each      = local.dataplex_assets
  name          = each.key
  lake          = google_dataplex_lake.vsi[0].name
  dataplex_zone = each.value.zone == "raw" ? google_dataplex_zone.raw[0].name : google_dataplex_zone.curated[0].name
  location      = var.region
  resource_spec {
    name = each.value.name
    type = each.value.type
  }
  discovery_spec { enabled = true }
  depends_on = [google_bigquery_dataset.layer]
}
