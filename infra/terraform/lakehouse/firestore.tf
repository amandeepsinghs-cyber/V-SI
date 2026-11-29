# ---------------------------------------------------------------- Live operational state
# Requests, approvals and finding history move here from in-memory, so Cloud Run can scale past one instance.
# Changes are streamed to BigQuery (vsi_gold.approvals_kpi) for MIS.
resource "google_firestore_database" "ops" {
  name                    = "vsi-ops"
  location_id             = var.firestore_location
  type                    = "FIRESTORE_NATIVE"
  delete_protection_state = "DELETE_PROTECTION_ENABLED"
  deletion_policy         = "ABANDON" # terraform destroy never deletes operational data
  depends_on              = [google_project_service.this]
}
