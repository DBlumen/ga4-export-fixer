const { baseConfig } = require('../../defaultConfig.js');

/*
Default configuration for the Google Ads Search Terms report table.

Sources the Google Ads BigQuery Data Transfer `ads_SearchQueryStats_<CID>` view
(search-term grain) and joins the latest Campaign / AdGroup / Keyword dimension
snapshots to produce a denormalized, BI-ready report.
*/
const googleAdsSearchTermsConfig = {
    ...baseConfig,
    // { dataset: 'project.dataset', customerId: '1234567890' } — required
    source: undefined,
    // dispatch key: skips GA4-export-specific pre-operations in preOperations.js
    sourceTableType: 'GOOGLE_ADS_TRANSFER',
    // output partition/date column — used by the shared incremental pre-operations
    dateColumn: 'date',
    // a date is "final" once older than dayThreshold days (Google Ads refresh window)
    dataIsFinal: {
        detectionMethod: 'DAY_THRESHOLD',
        dayThreshold: 7,
    },
    // omit any default dimension or metric column. Dropping a dimension rolls the
    // report up to a coarser grain (metrics re-summed); dropping a metric removes it.
    // Cost / value columns (cost, cost_per_click, cost_per_thousand_impressions,
    // cost_per_conversion, conversion_value, roas) are on by default; excluding all of
    // them also drops the currency column.
    excludedColumns: [],
    // opt-in optional segment dimensions to break the grain down further.
    // Supported: 'device', 'ad_network_type'. Empty = aggregate across them.
    extraDimensions: [],
    // user-defined CTEs appended to the pipeline after the report step
    customSteps: [],
    // only used with js tables
    dataformTableConfig: {
        type: 'incremental',
        bigquery: {
            partitionBy: 'date',
            clusterBy: ['campaign_id', 'ad_group_id', 'data_is_final'],
            labels: {
                'ga4_export_fixer': 'true',
                'google_ads': 'true',
            },
        },
        onSchemaChange: 'EXTEND',
        tags: ['ga4_export_fixer', 'google_ads'],
    },
};

module.exports = { googleAdsSearchTermsConfig };
