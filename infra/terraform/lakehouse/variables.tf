variable "project_id" {
  description = "GCP project hosting the V-SI lakehouse."
  type        = string
  default     = "v-si-516005"
}

variable "region" {
  description = "Primary region (India data residency)."
  type        = string
  default     = "asia-south1"
}

variable "vector_region" {
  description = "Region for Vector Search 2.0. Not offered in asia-south1 (verified 2026-11-29); asia-southeast1 is the nearest region that offers it."
  type        = string
  default     = "asia-southeast1"
}

variable "name_prefix" {
  description = "Prefix for bucket names (must be globally unique)."
  type        = string
  default     = "v-si-516005"
}

variable "embedding_dims" {
  description = "Vector size for gemini-embedding-2 (3072 default; 768 verified via outputDimensionality). Final choice is made by recall@k on the eval set."
  type        = number
  default     = 3072 # eval 2026-11-29: hit@5 95.9% (3072) vs 93.2% (768), same query-embedding latency
}

variable "enable_dataplex" {
  description = "Create the Dataplex lake / zones / assets (governance view of the medallion layers)."
  type        = bool
  default     = true
}

variable "enable_vector_search" {
  description = "Create the Vector Search 2.0 collection (stage 1). Data objects are imported by the pipeline, not Terraform."
  type        = bool
  default     = true
}

variable "create_vector_index" {
  description = "Stage 2 only: create the ANN index AFTER bulk import (an active index restricts bulk import). Dedicated replicas incur ongoing cost."
  type        = bool
  default     = false
}

variable "index_min_replicas" {
  description = "Minimum serving replicas for the ANN index (provider default is 2; 1 keeps demo cost down)."
  type        = number
  default     = 1
}

variable "index_max_replicas" {
  description = "Maximum serving replicas for the ANN index."
  type        = number
  default     = 2
}

variable "firestore_location" {
  description = "Firestore location for live operational state (requests/approvals)."
  type        = string
  default     = "asia-south1"
}
