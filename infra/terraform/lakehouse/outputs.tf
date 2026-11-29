output "landing_bucket" {
  value = google_storage_bucket.landing.url
}

output "processed_bucket" {
  value = google_storage_bucket.processed.url
}

output "archive_bucket" {
  value = google_storage_bucket.archive.url
}

output "datasets" {
  value = [for d in google_bigquery_dataset.layer : "${var.project_id}.${d.dataset_id}"]
}

output "object_table" {
  value = "${var.project_id}.vsi_bronze.${google_bigquery_table.landing_objects.table_id}"
}

output "connection" {
  value = google_bigquery_connection.lake.name
}

output "pipeline_service_account" {
  value = google_service_account.pipeline.email
}

output "firestore_database" {
  value = google_firestore_database.ops.name
}

output "vector_collection" {
  value = var.enable_vector_search ? google_vector_search_collection.knowledge[0].name : null
}

output "vector_index" {
  value = var.enable_vector_search && var.create_vector_index ? google_vector_search_index.knowledge[0].name : null
}
