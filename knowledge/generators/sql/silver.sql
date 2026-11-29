-- V-SI lakehouse · SILVER (structured): typed, de-duplicated, conformed entities from Bronze.
-- Rule: one row per business key (latest _ingested_at wins); JSON strings parsed; no ground truth leaks into facts.
DECLARE dummy INT64 DEFAULT 0;

-- ------------------------------------------------------------ assets & components
CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.dim_asset`
OPTIONS (description = 'Conformed asset master (SAP PM stand-in)', labels = [('medallion', 'silver')]) AS
SELECT assetId AS asset_id, name, assetClass AS asset_class, site, siteId AS site_id, zone, oem, model, serialNumber AS serial_number,
       qr, SAFE.PARSE_DATE('%Y-%m-%d', SUBSTR(installed, 1, 10)) AS installed_on, lastService AS last_service, criticality,
       demo AS demo_id, personaId AS operator_persona, approverPersonaId AS approver_persona, crewPersonaId AS crew_persona,
       diagram, _source_uri, _ingested_at
FROM `v-si-516005.vsi_bronze.sap_pm_assets__asset_identity`
QUALIFY ROW_NUMBER() OVER (PARTITION BY assetId ORDER BY _ingested_at DESC) = 1;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.dim_component`
OPTIONS (description = 'Asset components (hotspot = diagram element id)', labels = [('medallion', 'silver')]) AS
SELECT a.assetId AS asset_id, JSON_VALUE(c, '$.id') AS component_id, JSON_VALUE(c, '$.name') AS name, JSON_VALUE(c, '$.hotspot') AS hotspot,
       JSON_VALUE(c, '$.partCode') AS part_code, SAFE_CAST(JSON_VALUE(c, '$.wearLimitMm') AS FLOAT64) AS wear_limit_mm
FROM `v-si-516005.vsi_bronze.sap_pm_assets__asset_identity` a, UNNEST(JSON_QUERY_ARRAY(a.components)) c
QUALIFY ROW_NUMBER() OVER (PARTITION BY a.assetId, JSON_VALUE(c, '$.id') ORDER BY a._ingested_at DESC) = 1;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.dim_part`
OPTIONS (description = 'Spare parts & stock (SAP MM stand-in)', labels = [('medallion', 'silver')]) AS
SELECT materialCode AS material_code, description, binLocation AS bin_location, onHand AS on_hand, leadTimeDays AS lead_time_days, _source_uri
FROM `v-si-516005.vsi_bronze.sap_pm_assets__parts`
QUALIFY ROW_NUMBER() OVER (PARTITION BY materialCode ORDER BY _ingested_at DESC) = 1;

-- ------------------------------------------------------------ operations telemetry & maintenance
CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.fct_telemetry`
PARTITION BY DATE(ts) CLUSTER BY asset_id, signal
OPTIONS (description = 'Machine signals (historian stand-in), UTC', labels = [('medallion', 'silver')]) AS
SELECT assetId AS asset_id, signal, ts, value
FROM `v-si-516005.vsi_bronze.historian_scada__cv12_telemetry_7d`
QUALIFY ROW_NUMBER() OVER (PARTITION BY assetId, signal, ts ORDER BY _ingested_at DESC) = 1;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.fct_ground_monitoring`
OPTIONS (description = 'Stope convergence + microseismic (geotech)', labels = [('medallion', 'silver')]) AS
SELECT assetId AS asset_id, 'convergence_mm' AS measure, TIMESTAMP(date) AS measured_at, convergenceMm AS value, triggerMm AS trigger_value, CAST(NULL AS INT64) AS distance_m
FROM `v-si-516005.vsi_bronze.historian_scada__s4_convergence_30d`
UNION ALL
SELECT 'STP-S4-950', 'microseismic_ml', `at`, ml, NULL, distanceToS4M
FROM `v-si-516005.vsi_bronze.historian_scada__microseismic_30d`;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.fct_work_order`
OPTIONS (description = 'Maintenance work orders', labels = [('medallion', 'silver')]) AS
SELECT woId AS wo_id, assetId AS asset_id, componentId AS component_id, symptomType AS symptom_type, notification, openedAt AS opened_at, closedAt AS closed_at,
       TIMESTAMP_DIFF(closedAt, openedAt, HOUR) AS hours_to_close
FROM `v-si-516005.vsi_bronze.historian_scada__cv12_work_orders`
QUALIFY ROW_NUMBER() OVER (PARTITION BY woId ORDER BY _ingested_at DESC) = 1;

-- ------------------------------------------------------------ safety: permits & locks
CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.fct_permit`
OPTIONS (description = 'e-PTW permits (history + active)', labels = [('medallion', 'silver')]) AS
SELECT permitId AS permit_id, assetId AS asset_id, kind, requestedAt AS requested_at, workers AS workers_count, approvalMinutes AS approval_minutes,
       locksMatchedWorkers AS locks_matched_workers, 'closed' AS status
FROM `v-si-516005.vsi_bronze.eptw_safety__permit_history`
UNION ALL
SELECT permitId, assetId, kind, requestedAt, ARRAY_LENGTH(JSON_QUERY_ARRAY(workers)), TIMESTAMP_DIFF(approvedAt, requestedAt, MINUTE), NULL, status
FROM `v-si-516005.vsi_bronze.eptw_safety__permit_active`;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.fct_lock`
OPTIONS (description = 'Personal locks applied on isolators', labels = [('medallion', 'silver')]) AS
SELECT lockId AS lock_id, permitId AS permit_id, assignedTo AS assigned_to, colour, appliedAt AS applied_at, removedAt AS removed_at, note
FROM `v-si-516005.vsi_bronze.eptw_safety__lock_register`
QUALIFY ROW_NUMBER() OVER (PARTITION BY lockId ORDER BY _ingested_at DESC) = 1;

-- ------------------------------------------------------------ logistics
CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.fct_rake`
OPTIONS (description = 'Rake placements, release and demurrage', labels = [('medallion', 'silver')]) AS
SELECT rakeId AS rake_id, commodity, wagons, placedAt AS placed_at, releasedAt AS released_at, hoursOnSiding AS hours_on_siding,
       demurrageHours AS demurrage_hours, demurrageInr AS demurrage_inr
FROM `v-si-516005.vsi_bronze.rail_logistics__rake_schedule`
QUALIFY ROW_NUMBER() OVER (PARTITION BY rakeId ORDER BY _ingested_at DESC) = 1;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.dim_wagon`
OPTIONS (description = 'Wagon register for examined rakes', labels = [('medallion', 'silver')]) AS
SELECT rakeId AS rake_id, wagonNo AS wagon_no, position, type, status, brakeBlockMinMm AS brake_block_min_mm, doorsLatched AS doors_latched, lastPOH AS last_poh
FROM `v-si-516005.vsi_bronze.rail_logistics__wagon_register`
QUALIFY ROW_NUMBER() OVER (PARTITION BY rakeId, wagonNo ORDER BY _ingested_at DESC) = 1;

-- ------------------------------------------------------------ commercial (P2P)
CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.dim_vendor` OPTIONS (labels = [('medallion', 'silver')]) AS
SELECT vendorId AS vendor_id, REPLACE(name, ' (synthetic)', '') AS name, gstin, state, category
FROM `v-si-516005.vsi_bronze.sap_fi_commercial__vendors`
QUALIFY ROW_NUMBER() OVER (PARTITION BY vendorId ORDER BY _ingested_at DESC) = 1;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.dim_contract_rate` OPTIONS (labels = [('medallion', 'silver')]) AS
SELECT c.contractId AS contract_id, c.vendorId AS vendor_id, c.validFrom AS valid_from, c.validTo AS valid_to,
       JSON_VALUE(r, '$.item') AS item, JSON_VALUE(r, '$.uom') AS uom, CAST(JSON_VALUE(r, '$.rateInr') AS INT64) AS rate_inr,
       CAST(JSON_VALUE(c.statutory, '$.pfEsiChallanRequired') AS BOOL) AS pf_esi_required
FROM `v-si-516005.vsi_bronze.sap_fi_commercial__contracts` c, UNNEST(JSON_QUERY_ARRAY(c.rateSchedule)) r;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.fct_purchase_order` OPTIONS (labels = [('medallion', 'silver')]) AS
SELECT poNo AS po_no, vendorId AS vendor_id, contractId AS contract_id, item, uom, rateInr AS rate_inr, qtyOrdered AS qty_ordered, costCentre AS cost_centre
FROM `v-si-516005.vsi_bronze.sap_fi_commercial__purchase_orders`
QUALIFY ROW_NUMBER() OVER (PARTITION BY poNo ORDER BY _ingested_at DESC) = 1;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.fct_service_entry` OPTIONS (labels = [('medallion', 'silver')]) AS
SELECT grnNo AS grn_no, poNo AS po_no, period, qtyAccepted AS qty_accepted, acceptedBy AS accepted_by
FROM `v-si-516005.vsi_bronze.sap_fi_commercial__service_entry_sheets`
QUALIFY ROW_NUMBER() OVER (PARTITION BY grnNo ORDER BY _ingested_at DESC) = 1;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.fct_invoice`
OPTIONS (description = 'Contractor invoices as billed (ground truth kept separately for evaluation)', labels = [('medallion', 'silver')]) AS
SELECT invoiceId AS invoice_id, invoiceNo AS invoice_no, vendorId AS vendor_id, poNo AS po_no, item, uom, qty, rateInr AS rate_inr,
       taxableInr AS taxable_inr, gstInr AS gst_inr, totalInr AS total_inr, invoiceDate AS invoice_date, period, language, file AS document_path
FROM `v-si-516005.vsi_bronze.sap_fi_commercial__invoices`
QUALIFY ROW_NUMBER() OVER (PARTITION BY invoiceId ORDER BY _ingested_at DESC) = 1;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.eval_invoice_ground_truth` OPTIONS (labels = [('medallion', 'silver')]) AS
SELECT invoiceId AS invoice_id, JSON_VALUE(groundTruth, '$.decision') AS decision, JSON_VALUE(groundTruth, '$.issueType') AS issue_type,
       JSON_VALUE(groundTruth, '$.reason') AS reason
FROM `v-si-516005.vsi_bronze.sap_fi_commercial__invoices`;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.fct_pf_esi_challan` OPTIONS (labels = [('medallion', 'silver')]) AS
SELECT vendorId AS vendor_id, month, submitted, pfChallanNo AS pf_challan_no, esiChallanNo AS esi_challan_no, workersCovered AS workers_covered
FROM `v-si-516005.vsi_bronze.sap_fi_commercial__pf_esi_challans`;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.fct_invoice_register` OPTIONS (labels = [('medallion', 'silver')]) AS
SELECT invoiceNo AS invoice_no, vendorId AS vendor_id, poNo AS po_no, period, totalInr AS total_inr, status, paidOn AS paid_on
FROM `v-si-516005.vsi_bronze.sap_fi_commercial__processed_invoice_register`;

-- ------------------------------------------------------------ knowledge: SOP lines (v2 verified + v1 with status)
CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.sop_line`
OPTIONS (description = 'SOP lines with review status; only verified lines are citable', labels = [('medallion', 'silver')]) AS
SELECT sopId AS sop_id, lineId AS line_id, n AS line_no, kind, text, reviewStatus AS review_status, reviewStatus = 'verified' AS citable, 'v2' AS corpus
FROM `v-si-516005.vsi_bronze.dms_sops__sop_lines`
UNION ALL
SELECT sopId, lineId, n, kind, text, reviewStatus, reviewStatus = 'verified', 'v1'
FROM `v-si-516005.vsi_bronze.v1_dms_sops__sop_lines`;
