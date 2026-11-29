# ---------------------------------------------------------------- Serving: Vertex AI Vector Search 2.0
# Stage 1: the Collection (schema only). The pipeline bulk-imports data objects (chunk payload + vector).
# Stage 2: set create_vector_index = true to build the ANN index (filter + stored fields → one call returns evidence).
# Vectors are supplied by the pipeline (gemini-embedding-2, multimodal) rather than auto-embedded, because images,
# frames and audio windows must share the same space as text and task types differ for documents vs queries.

locals {
  # Payload kept with every vector. filter_fields drive inline ANN filtering; store_fields return evidence inline.
  data_schema = {
    type = "object"
    properties = {
      chunk_id      = { type = "string" }
      doc_id        = { type = "string" }
      doc_type      = { type = "string" } # sop | manual | permit | invoice | image | video_segment | audio_segment
      title         = { type = "string" }
      section       = { type = "string" }
      text          = { type = "string" }
      page          = { type = "integer" }
      line_ids      = { type = "string" } # comma-separated SOP line ids (citation keys)
      sop_id        = { type = "string" }
      asset_id      = { type = "string" }
      asset_class   = { type = "string" }
      site          = { type = "string" }
      vertical      = { type = "string" } # plant | mine | logistics | safety | commercial
      language      = { type = "string" }
      modality      = { type = "string" } # text | image | video | audio
      review_status = { type = "string" } # verified | unreviewed | quarantined
      source_uri    = { type = "string" }
      t_start_s     = { type = "number" }
      t_end_s       = { type = "number" }
      synthetic     = { type = "boolean" }
      embed_model   = { type = "string" }
    }
    required = ["chunk_id", "doc_id", "doc_type", "modality", "review_status", "source_uri"]
  }
  filter_fields = ["doc_type", "sop_id", "asset_id", "asset_class", "site", "vertical", "language", "modality", "review_status"]
  store_fields  = ["chunk_id", "doc_id", "title", "section", "text", "page", "line_ids", "sop_id", "asset_id", "source_uri", "t_start_s", "t_end_s"]
}

resource "google_vector_search_collection" "knowledge" {
  count         = var.enable_vector_search ? 1 : 0
  location      = var.vector_region
  collection_id = "vsi-knowledge"
  display_name  = "V-SI knowledge (SOPs, manuals, permits, invoices, media segments)"
  description   = "Gold-layer embeddings served for retrieval. Rebuildable from vsi_gold.embeddings."
  data_schema   = jsonencode(local.data_schema)

  vector_schema {
    field_name = "embedding"
    dense_vector {
      dimensions = var.embedding_dims
    }
  }
  vector_schema {
    field_name = "sparse_embedding" # keyword weights for exact codes (part numbers, serials, invoice numbers)
    sparse_vector {}
  }

  depends_on = [google_project_service.this]
}

resource "google_vector_search_index" "knowledge" {
  count           = var.enable_vector_search && var.create_vector_index ? 1 : 0
  location        = var.vector_region
  collection_id   = google_vector_search_collection.knowledge[0].collection_id
  index_id        = "vsi-knowledge-dense"
  display_name    = "Dense ANN over gemini-embedding-2 vectors"
  index_field     = "embedding"
  distance_metric = "COSINE_DISTANCE"
  filter_fields   = local.filter_fields
  store_fields    = local.store_fields

  dedicated_infrastructure {
    mode = "PERFORMANCE_OPTIMIZED"
    autoscaling_spec {
      min_replica_count = var.index_min_replicas
      max_replica_count = var.index_max_replicas
    }
  }

  skip_wait = false
}
