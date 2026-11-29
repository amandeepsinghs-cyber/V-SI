# ---------------------------------------------------------------- Landing zone (as-received, immutable)
resource "google_storage_bucket" "landing" {
  name                        = "${var.name_prefix}-lz-landing"
  location                    = upper(var.region)
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false

  versioning {
    enabled = true # originals are never lost; overwrites keep the prior generation
  }

  lifecycle_rule {
    condition { age = 30 }
    action {
      type          = "SetStorageClass"
      storage_class = "NEARLINE"
    }
  }
  lifecycle_rule {
    condition { age = 180 }
    action {
      type          = "SetStorageClass"
      storage_class = "COLDLINE"
    }
  }
  lifecycle_rule { # old non-current generations
    condition {
      num_newer_versions = 3
      with_state         = "ARCHIVED"
    }
    action { type = "Delete" }
  }

  labels     = { medallion = "landing" }
  depends_on = [google_project_service.this]
}

# ---------------------------------------------------------------- Processed artefacts (Silver files: parsed JSON, page images, frames)
resource "google_storage_bucket" "processed" {
  name                        = "${var.name_prefix}-lz-processed"
  location                    = upper(var.region)
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false
  labels                      = { medallion = "silver" }
  depends_on                  = [google_project_service.this]
}

# ---------------------------------------------------------------- Project archive (all non-code files: docs, verbatims, research, branding)
resource "google_storage_bucket" "archive" {
  name                        = "${var.name_prefix}-vsi-project"
  location                    = upper(var.region)
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false
  versioning {
    enabled = true
  }
  labels     = { medallion = "archive" }
  depends_on = [google_project_service.this]
}
