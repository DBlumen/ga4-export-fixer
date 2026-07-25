const { baseConfig } = require('../../defaultConfig.js');

/*
Default configuration for the Google Ads Clicks (gclid bridge) table.

Sources the Google Ads BigQuery Data Transfer `ads_ClickStats_<CID>` view (one row
per gclid) and joins the latest Campaign / AdGroup dimension snapshots. The output is
a gclid-grained table intended for joining to the GA4 export (GA4 sessions carry the
gclid) to attribute ad campaign context to on-site behavior.
*/
const googleAdsClicksConfig = {
    ...baseConfig,
    // { dataset: 'project.dataset', customerId: '1234567890' } — required
    source: undefined,
    sourceTableType: 'GOOGLE_ADS_TRANSFER',
    dateColumn: 'date',
    dataIsFinal: {
        detectionMethod: 'DAY_THRESHOLD',
        dayThreshold: 7,
    },
    excludedColumns: [],
    customSteps: [],
    dataformTableConfig: {
        type: 'incremental',
        bigquery: {
            partitionBy: 'date',
            clusterBy: ['gclid', 'campaign_id', 'data_is_final'],
            labels: {
                'ga4_export_fixer': 'true',
                'google_ads': 'true',
            },
        },
        onSchemaChange: 'EXTEND',
        tags: ['ga4_export_fixer', 'google_ads'],
    },
};

module.exports = { googleAdsClicksConfig };
