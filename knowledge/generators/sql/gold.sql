-- V-SI lakehouse · GOLD: business-ready marts on Silver (what apps, MIS and Looker read).
DECLARE dummy INT64 DEFAULT 0;

-- Asset 360: identity + components + open work orders + latest signals + spares
CREATE OR REPLACE TABLE `v-si-516005.vsi_gold.asset_360`
OPTIONS (description = 'One row per asset: identity, components, WOs, last-24h signals, spares', labels = [('medallion', 'gold')]) AS
WITH sig AS (
  SELECT asset_id, ARRAY_AGG(STRUCT(signal, avg_24h, max_24h) ORDER BY signal) AS signals_24h
  FROM (SELECT asset_id, signal, ROUND(AVG(value), 2) avg_24h, ROUND(MAX(value), 2) max_24h
        FROM `v-si-516005.vsi_silver.fct_telemetry`
        WHERE ts >= TIMESTAMP_SUB((SELECT MAX(ts) FROM `v-si-516005.vsi_silver.fct_telemetry`), INTERVAL 24 HOUR)
        GROUP BY 1, 2)
  GROUP BY 1),
wo AS (
  SELECT asset_id, COUNTIF(closed_at IS NULL) AS open_wos, COUNT(*) AS wos_total, ROUND(AVG(hours_to_close), 1) AS mean_hours_to_close
  FROM `v-si-516005.vsi_silver.fct_work_order` GROUP BY 1),
comp AS (
  SELECT c.asset_id, ARRAY_AGG(STRUCT(c.component_id, c.name, c.part_code, p.on_hand, p.bin_location) ORDER BY c.component_id) AS components
  FROM `v-si-516005.vsi_silver.dim_component` c LEFT JOIN `v-si-516005.vsi_silver.dim_part` p ON p.material_code = c.part_code
  GROUP BY 1)
SELECT a.asset_id, a.name, a.asset_class, a.site, a.zone, a.serial_number, a.criticality, a.last_service, a.demo_id,
       comp.components, IFNULL(wo.open_wos, 0) AS open_wos, IFNULL(wo.wos_total, 0) AS wos_total, wo.mean_hours_to_close, sig.signals_24h
FROM `v-si-516005.vsi_silver.dim_asset` a
LEFT JOIN comp USING (asset_id) LEFT JOIN wo USING (asset_id) LEFT JOIN sig USING (asset_id);

-- Asset health: daily signal statistics (feature store for anomaly models)
CREATE OR REPLACE TABLE `v-si-516005.vsi_gold.asset_health_daily`
PARTITION BY day CLUSTER BY asset_id
OPTIONS (labels = [('medallion', 'gold')]) AS
SELECT asset_id, signal, DATE(ts) AS day, ROUND(AVG(value), 3) AS avg_value, ROUND(MIN(value), 3) AS min_value, ROUND(MAX(value), 3) AS max_value,
       ROUND(STDDEV(value), 3) AS std_value, COUNT(*) AS samples
FROM `v-si-516005.vsi_silver.fct_telemetry` GROUP BY 1, 2, 3;

-- Invoice 3-way match + statutory + duplicate (same rules as the app's rules engine), scored against ground truth
CREATE OR REPLACE TABLE `v-si-516005.vsi_gold.invoice_3way_match`
OPTIONS (description = 'P2P control: rate vs contract, qty vs SES, PF/ESI for period, duplicate register', labels = [('medallion', 'gold')]) AS
WITH m AS (
  SELECT i.invoice_id, i.invoice_no, v.name AS vendor, i.po_no, i.period, i.qty, i.rate_inr, i.total_inr,
         r.rate_inr AS contract_rate, s.qty_accepted,
         (i.rate_inr = r.rate_inr) AS rate_ok,
         (i.qty <= s.qty_accepted) AS qty_ok,
         (NOT IFNULL(r.pf_esi_required, TRUE) OR c.submitted IS TRUE) AS statutory_ok,
         (g.invoice_no IS NULL) AS not_duplicate
  FROM `v-si-516005.vsi_silver.fct_invoice` i
  JOIN `v-si-516005.vsi_silver.fct_purchase_order` p USING (po_no)
  LEFT JOIN `v-si-516005.vsi_silver.dim_contract_rate` r ON r.contract_id = p.contract_id AND r.item = p.item
  LEFT JOIN `v-si-516005.vsi_silver.fct_service_entry` s ON s.po_no = i.po_no
  LEFT JOIN `v-si-516005.vsi_silver.fct_pf_esi_challan` c ON c.vendor_id = i.vendor_id AND c.month = i.period
  LEFT JOIN `v-si-516005.vsi_silver.fct_invoice_register` g ON g.invoice_no = i.invoice_no
  LEFT JOIN `v-si-516005.vsi_silver.dim_vendor` v ON v.vendor_id = i.vendor_id)
SELECT m.*, IF(rate_ok AND qty_ok AND statutory_ok AND not_duplicate, 'approve', 'hold') AS decision,
       ARRAY_TO_STRING([IF(NOT rate_ok, 'rate', NULL), IF(NOT qty_ok, 'quantity', NULL), IF(NOT statutory_ok, 'statutory', NULL),
                        IF(NOT not_duplicate, 'duplicate', NULL)], ',') AS issues,
       gt.decision AS gt_decision, gt.issue_type AS gt_issue,
       IF(rate_ok AND qty_ok AND statutory_ok AND not_duplicate, 'approve', 'hold') = gt.decision AS matches_ground_truth
FROM m LEFT JOIN `v-si-516005.vsi_silver.eval_invoice_ground_truth` gt USING (invoice_id);

-- Isolation compliance: workers on permit vs personal locks applied
CREATE OR REPLACE TABLE `v-si-516005.vsi_gold.isolation_compliance` OPTIONS (labels = [('medallion', 'gold')]) AS
SELECT p.permit_id, p.asset_id, p.kind, p.status, p.workers_count,
       COUNTIF(l.applied_at IS NOT NULL AND l.removed_at IS NULL  /* a hung tag without a lock does not count */) AS locks_applied,
       IF(p.status = 'closed', p.locks_matched_workers,  -- history: lock-level detail not retained, use the recorded check
          COUNTIF(l.applied_at IS NOT NULL AND l.removed_at IS NULL) >= p.workers_count) AS compliant,
       p.locks_matched_workers AS recorded_compliant
FROM `v-si-516005.vsi_silver.fct_permit` p
LEFT JOIN `v-si-516005.vsi_silver.fct_lock` l USING (permit_id)
GROUP BY 1, 2, 3, 4, 5, 8;

-- Rake release readiness: wagons with defects block release
CREATE OR REPLACE TABLE `v-si-516005.vsi_gold.rake_release_readiness` OPTIONS (labels = [('medallion', 'gold')]) AS
SELECT r.rake_id, r.commodity, r.wagons, r.hours_on_siding, r.demurrage_inr,
       COUNTIF(w.wagon_no IS NOT NULL) AS wagons_examined,
       COUNTIF(w.status != 'fit' OR w.doors_latched = FALSE OR w.brake_block_min_mm < 13) AS wagons_not_fit,
       COUNTIF(w.wagon_no IS NOT NULL) > 0 AND COUNTIF(w.status != 'fit' OR w.doors_latched = FALSE OR w.brake_block_min_mm < 13) = 0 AS ready_to_release
FROM `v-si-516005.vsi_silver.fct_rake` r LEFT JOIN `v-si-516005.vsi_silver.dim_wagon` w USING (rake_id)
GROUP BY 1, 2, 3, 4, 5;

-- Knowledge coverage: what the retrieval layer can cite
CREATE OR REPLACE TABLE `v-si-516005.vsi_gold.knowledge_coverage` OPTIONS (labels = [('medallion', 'gold')]) AS
SELECT c.doc_type, c.vertical, c.review_status, COUNT(DISTINCT c.chunk_id) AS chunks, COUNT(DISTINCT c.doc_id) AS docs,
       COUNTIF(e.dims = 768) AS vectors_768, COUNTIF(e.dims = 3072) AS vectors_3072
FROM `v-si-516005.vsi_silver.doc_chunks` c LEFT JOIN `v-si-516005.vsi_gold.embeddings` e USING (chunk_id)
GROUP BY 1, 2, 3;
