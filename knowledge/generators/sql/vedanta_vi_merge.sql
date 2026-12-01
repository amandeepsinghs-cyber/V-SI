-- V-SI lakehouse · VEDANTA_VI lake (zuhaibp-ai share, 2026-12-01) → Bronze → Silver → Gold, asia-south1. Additive only.
-- Source: gs://v-si-516005-lz-landing/source=vedanta_vi/lake/*.jsonl.gz (md5-identical to gs://zuhaibp-ai-vedanta-intelligence/lake/).
-- The data is SYNTHETIC (dataset description: "Vedanta Connected Field Worker synthetic lake"); every table says so.
-- Merge rules (I-35):
--   * Different key spaces (sites, assets, workers, SOPs) are NOT forced together; unified views carry a `source` column.
--   * Sites are linked only by location (crosswalk), never treated as the same facility.
--   * Their SOP ids (VED-SOP-*) are not safety-verified here → citable = FALSE (Vi must not cite them).
--   * Physically impossible telemetry (negative pressure/vibration/ppm) is kept but flagged.
--   * Worker names are hashed in Silver (PII rule), even though the data is synthetic.

-- ============================================================ BRONZE (as received + lineage)
CREATE OR REPLACE EXTERNAL TABLE `v-si-516005.vsi_bronze._ext_vedanta_vi_scada`
OPTIONS (format = 'NEWLINE_DELIMITED_JSON', compression = 'GZIP', uris = ['gs://v-si-516005-lz-landing/source=vedanta_vi/lake/scada_telemetry.jsonl.gz']);
CREATE OR REPLACE TABLE `v-si-516005.vsi_bronze.vedanta_vi__scada_telemetry`
OPTIONS (description = 'zuhaibp-ai share · SCADA readings as received (synthetic)', labels = [('medallion', 'bronze'), ('source', 'vedanta_vi')]) AS
SELECT *, _FILE_NAME AS _source_uri, CURRENT_TIMESTAMP() AS _ingested_at FROM `v-si-516005.vsi_bronze._ext_vedanta_vi_scada`;
DROP EXTERNAL TABLE `v-si-516005.vsi_bronze._ext_vedanta_vi_scada`;

CREATE OR REPLACE EXTERNAL TABLE `v-si-516005.vsi_bronze._ext_vedanta_vi_roster`
OPTIONS (format = 'NEWLINE_DELIMITED_JSON', compression = 'GZIP', uris = ['gs://v-si-516005-lz-landing/source=vedanta_vi/lake/workforce_roster.jsonl.gz']);
CREATE OR REPLACE TABLE `v-si-516005.vsi_bronze.vedanta_vi__workforce_roster`
OPTIONS (description = 'zuhaibp-ai share · workforce roster as received (synthetic)', labels = [('medallion', 'bronze'), ('source', 'vedanta_vi')]) AS
SELECT *, _FILE_NAME AS _source_uri, CURRENT_TIMESTAMP() AS _ingested_at FROM `v-si-516005.vsi_bronze._ext_vedanta_vi_roster`;
DROP EXTERNAL TABLE `v-si-516005.vsi_bronze._ext_vedanta_vi_roster`;

CREATE OR REPLACE EXTERNAL TABLE `v-si-516005.vsi_bronze._ext_vedanta_vi_hazards`
OPTIONS (format = 'NEWLINE_DELIMITED_JSON', compression = 'GZIP', uris = ['gs://v-si-516005-lz-landing/source=vedanta_vi/lake/hazard_incidents_drona.jsonl.gz']);
CREATE OR REPLACE TABLE `v-si-516005.vsi_bronze.vedanta_vi__hazard_incidents_drona`
OPTIONS (description = 'zuhaibp-ai share · hazard incidents / DRONA as received (synthetic)', labels = [('medallion', 'bronze'), ('source', 'vedanta_vi')]) AS
SELECT *, _FILE_NAME AS _source_uri, CURRENT_TIMESTAMP() AS _ingested_at FROM `v-si-516005.vsi_bronze._ext_vedanta_vi_hazards`;
DROP EXTERNAL TABLE `v-si-516005.vsi_bronze._ext_vedanta_vi_hazards`;

CREATE OR REPLACE EXTERNAL TABLE `v-si-516005.vsi_bronze._ext_vedanta_vi_tools`
OPTIONS (format = 'NEWLINE_DELIMITED_JSON', compression = 'GZIP', uris = ['gs://v-si-516005-lz-landing/source=vedanta_vi/lake/tools_and_ppe_inventory.jsonl.gz']);
CREATE OR REPLACE TABLE `v-si-516005.vsi_bronze.vedanta_vi__tools_and_ppe_inventory`
OPTIONS (description = 'zuhaibp-ai share · tools & PPE inventory as received (synthetic)', labels = [('medallion', 'bronze'), ('source', 'vedanta_vi')]) AS
SELECT *, _FILE_NAME AS _source_uri, CURRENT_TIMESTAMP() AS _ingested_at FROM `v-si-516005.vsi_bronze._ext_vedanta_vi_tools`;
DROP EXTERNAL TABLE `v-si-516005.vsi_bronze._ext_vedanta_vi_tools`;

-- ============================================================ SILVER (typed, de-duplicated, conformed)
-- Site crosswalk: their 8 sites; linked to ours by LOCATION only (same mine/town, different facility record).
CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.dim_site_xwalk`
OPTIONS (description = 'Site crosswalk across sources. match_type = same_location means same mine/town, NOT the same facility record.', labels = [('medallion', 'silver')]) AS
WITH theirs AS (
  SELECT site_id, ANY_VALUE(site_name) AS site_name, ANY_VALUE(sector) AS sector
  FROM `v-si-516005.vsi_bronze.vedanta_vi__workforce_roster` GROUP BY site_id)
SELECT 'vedanta_vi' AS source, site_id, site_name, sector,
       CASE site_id WHEN 'SITE-RJ-02' THEN 'SITE-RA' WHEN 'SITE-OD-02' THEN 'SITE-JH' END AS vsi_site_id,
       CASE site_id WHEN 'SITE-RJ-02' THEN 'same_location' WHEN 'SITE-OD-02' THEN 'same_location' ELSE 'no_match' END AS match_type,
       CASE site_id WHEN 'SITE-RJ-02' THEN 'Both are HZL Rampura Agucha; theirs = open-cast mine record, ours = concentrator (SITE-RA) / underground mine (SITE-RA-UG)'
                    WHEN 'SITE-OD-02' THEN 'Both are Jharsuguda; theirs = aluminium smelter & potline, ours = rail yard'
                    ELSE 'No V-SI site at this location' END AS match_note
FROM theirs;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.dim_worker_vi`
CLUSTER BY site_id
OPTIONS (description = 'Workforce roster (zuhaibp-ai share, synthetic). Names hashed (PII rule). One row per worker_id.', labels = [('medallion', 'silver'), ('source', 'vedanta_vi')]) AS
SELECT worker_id, TO_HEX(SHA256(full_name)) AS name_hash, site_id, site_name, sector, role, shift,
       employment_type, employment_type = 'Contractual' AS is_contract, primary_language, skill_gap, tenure_days,
       TRUE AS is_synthetic, _source_uri, _ingested_at
FROM `v-si-516005.vsi_bronze.vedanta_vi__workforce_roster`
QUALIFY ROW_NUMBER() OVER (PARTITION BY worker_id ORDER BY _ingested_at DESC) = 1;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.fct_scada_reading`
PARTITION BY DATE(recorded_at) CLUSTER BY asset_id, metric_name
OPTIONS (description = 'SCADA readings (zuhaibp-ai share, synthetic), 1-min, Nov 2026. quality_flag marks physically impossible values.', labels = [('medallion', 'silver'), ('source', 'vedanta_vi')]) AS
SELECT id AS reading_id, recorded_at, site_id, asset_id, metric_name, metric_value, normal_min, normal_max,
       is_anomaly = 1 AS is_anomaly_source,
       CASE
         WHEN metric_value < 0 AND REGEXP_CONTAINS(metric_name, r'(pressure|psi|vib|ppm)') THEN 'impossible_negative'
         WHEN metric_value < normal_min THEN 'below_normal'
         WHEN metric_value > normal_max THEN 'above_normal'
         ELSE 'ok' END AS quality_flag,
       TRUE AS is_synthetic, _source_uri, _ingested_at
FROM `v-si-516005.vsi_bronze.vedanta_vi__scada_telemetry`
QUALIFY ROW_NUMBER() OVER (PARTITION BY id ORDER BY _ingested_at DESC) = 1;

-- 50,000 incident rows share only 8 distinct root-cause/fix contents → 8 cards + 50,000 occurrences.
CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.dim_hazard_card_vi`
OPTIONS (description = 'Distinct hazard / past-fix cards in the zuhaibp-ai share (synthetic). citable = FALSE: VED-SOP ids are not safety-verified in V-SI.', labels = [('medallion', 'silver'), ('source', 'vedanta_vi')]) AS
SELECT TO_HEX(MD5(CONCAT(hazard_type, '|', root_cause, '|', verified_fix, '|', sop_id))) AS card_key,
       hazard_type, root_cause, verified_fix, sop_id, ANY_VALUE(sector) AS example_sector,
       COUNT(*) AS occurrences, FALSE AS citable, TRUE AS is_synthetic
FROM `v-si-516005.vsi_bronze.vedanta_vi__hazard_incidents_drona`
GROUP BY hazard_type, root_cause, verified_fix, sop_id;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.fct_hazard_occurrence_vi`
CLUSTER BY site_id, hazard_type
OPTIONS (description = 'Hazard occurrences (zuhaibp-ai share, synthetic), one row per drona_id.', labels = [('medallion', 'silver'), ('source', 'vedanta_vi')]) AS
SELECT drona_id, TO_HEX(MD5(CONCAT(hazard_type, '|', root_cause, '|', verified_fix, '|', sop_id))) AS card_key,
       site_id, sector, shift, hazard_type, severity, sop_id, TRUE AS is_synthetic, _source_uri, _ingested_at
FROM `v-si-516005.vsi_bronze.vedanta_vi__hazard_incidents_drona`
QUALIFY ROW_NUMBER() OVER (PARTITION BY drona_id ORDER BY _ingested_at DESC) = 1;

CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.dim_tool_ppe_vi`
CLUSTER BY site_id, category
OPTIONS (description = 'Tools & PPE by serial (zuhaibp-ai share, synthetic). blueprint_uri points at the landed image.', labels = [('medallion', 'silver'), ('source', 'vedanta_vi')]) AS
SELECT serial_no, tool_name, category, status, site_id, specs,
       CONCAT('gs://v-si-516005-lz-landing/source=vedanta_vi/blueprints/', blueprint_file) AS blueprint_uri,
       TRUE AS is_synthetic, _source_uri, _ingested_at
FROM `v-si-516005.vsi_bronze.vedanta_vi__tools_and_ppe_inventory`
QUALIFY ROW_NUMBER() OVER (PARTITION BY serial_no ORDER BY _ingested_at DESC) = 1;

-- SOP registry across sources: only V-SI SOPs that passed review are citable.
CREATE OR REPLACE TABLE `v-si-516005.vsi_silver.dim_sop_registry`
OPTIONS (description = 'SOP ids seen in any source. citable = TRUE only for V-SI SOPs with review_status verified.', labels = [('medallion', 'silver')]) AS
SELECT sop_id, 'vsi' AS source, LOGICAL_OR(citable) AS citable,
       CONCAT('V-SI SOP · review_status ', STRING_AGG(DISTINCT review_status), ' · corpus ', STRING_AGG(DISTINCT corpus)) AS note
FROM `v-si-516005.vsi_silver.sop_line` GROUP BY sop_id
UNION ALL
SELECT sop_id, 'vedanta_vi' AS source, FALSE AS citable,
       CONCAT('Referenced by ', CAST(COUNT(*) AS STRING), ' synthetic incidents; source PDF is a ~2 KB stub; not reviewed') AS note
FROM `v-si-516005.vsi_silver.fct_hazard_occurrence_vi` GROUP BY sop_id;

-- Unified telemetry view (the merge): both sources, one shape, source column, nothing rewritten.
CREATE OR REPLACE VIEW `v-si-516005.vsi_silver.v_telemetry_unified`
OPTIONS (description = 'All machine readings across sources (V-SI historian + zuhaibp-ai SCADA share). Keys are source-specific.') AS
SELECT 'vsi' AS source, ts AS recorded_at, CAST(NULL AS STRING) AS site_id, asset_id, signal AS metric_name, value AS metric_value,
       CAST(NULL AS FLOAT64) AS normal_min, CAST(NULL AS FLOAT64) AS normal_max, 'ok' AS quality_flag, FALSE AS is_synthetic_flagged
FROM `v-si-516005.vsi_silver.fct_telemetry`
UNION ALL
SELECT 'vedanta_vi', recorded_at, site_id, asset_id, metric_name, metric_value, normal_min, normal_max, quality_flag, TRUE
FROM `v-si-516005.vsi_silver.fct_scada_reading`;

-- ============================================================ GOLD (business-ready marts)
CREATE OR REPLACE TABLE `v-si-516005.vsi_gold.workforce_skill_gap`
OPTIONS (description = 'Workers by site × role × employment type × language × skill gap (zuhaibp-ai share, synthetic).', labels = [('medallion', 'gold'), ('source', 'vedanta_vi')]) AS
SELECT w.site_id, w.site_name, w.sector, x.vsi_site_id, w.role, w.employment_type, w.primary_language, w.skill_gap,
       COUNT(*) AS workers, ROUND(AVG(w.tenure_days)) AS avg_tenure_days,
       ROUND(COUNT(*) / SUM(COUNT(*)) OVER (PARTITION BY w.site_id), 4) AS share_of_site
FROM `v-si-516005.vsi_silver.dim_worker_vi` w
LEFT JOIN `v-si-516005.vsi_silver.dim_site_xwalk` x ON x.site_id = w.site_id AND x.source = 'vedanta_vi'
GROUP BY 1, 2, 3, 4, 5, 6, 7, 8;

CREATE OR REPLACE TABLE `v-si-516005.vsi_gold.asset_anomaly_daily`
PARTITION BY day CLUSTER BY site_id, asset_id
OPTIONS (description = 'Daily readings, anomalies and data-quality counts per asset metric (zuhaibp-ai share, synthetic).', labels = [('medallion', 'gold'), ('source', 'vedanta_vi')]) AS
SELECT DATE(recorded_at) AS day, site_id, asset_id, metric_name, COUNT(*) AS readings,
       COUNTIF(is_anomaly_source) AS anomalies_source, COUNTIF(quality_flag = 'impossible_negative') AS impossible_readings,
       COUNTIF(quality_flag IN ('below_normal', 'above_normal')) AS out_of_band,
       ROUND(AVG(IF(quality_flag = 'impossible_negative', NULL, metric_value)), 3) AS avg_valid_value,
       ROUND(MAX(IF(quality_flag = 'impossible_negative', NULL, metric_value)), 3) AS max_valid_value
FROM `v-si-516005.vsi_silver.fct_scada_reading`
GROUP BY 1, 2, 3, 4;

CREATE OR REPLACE TABLE `v-si-516005.vsi_gold.hazard_kpi`
OPTIONS (description = 'Hazard occurrences by site × hazard × severity × SOP (zuhaibp-ai share, synthetic). sop_citable from dim_sop_registry.', labels = [('medallion', 'gold'), ('source', 'vedanta_vi')]) AS
SELECT h.site_id, h.sector, h.hazard_type, h.severity, h.sop_id, COALESCE(r.citable, FALSE) AS sop_citable, COUNT(*) AS occurrences,
       COUNTIF(STARTS_WITH(h.shift, 'Shift A')) AS shift_a, COUNTIF(STARTS_WITH(h.shift, 'Shift B')) AS shift_b, COUNTIF(STARTS_WITH(h.shift, 'Shift C')) AS shift_c
FROM `v-si-516005.vsi_silver.fct_hazard_occurrence_vi` h
LEFT JOIN (SELECT sop_id, LOGICAL_OR(citable) AS citable FROM `v-si-516005.vsi_silver.dim_sop_registry` GROUP BY sop_id) r USING (sop_id)
GROUP BY 1, 2, 3, 4, 5, 6;

CREATE OR REPLACE TABLE `v-si-516005.vsi_gold.ppe_readiness`
OPTIONS (description = 'Tools & PPE ready vs inspection due per site and category (zuhaibp-ai share, synthetic).', labels = [('medallion', 'gold'), ('source', 'vedanta_vi')]) AS
SELECT site_id, category, tool_name, COUNT(*) AS units, COUNTIF(status = 'READY') AS ready, COUNTIF(status = 'INSPECTION_DUE') AS inspection_due,
       ROUND(COUNTIF(status = 'READY') / COUNT(*), 4) AS ready_share
FROM `v-si-516005.vsi_silver.dim_tool_ppe_vi`
GROUP BY 1, 2, 3;
