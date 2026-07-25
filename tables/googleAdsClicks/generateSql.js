const helpers = require('../../helpers/index.js');
const utils = require('../../utils.js');

// Columns required for partitioning / incremental refresh — cannot be excluded.
const PROTECTED_COLUMNS = ['date', 'data_is_final'];

/**
 * Builds the Google Ads Clicks (gclid bridge) SQL from a merged config.
 *
 * Pipeline: latest-snapshot dimension CTEs (campaigns, ad_groups) + a final step
 * that joins them onto the ClickStats stats view (one row per gclid) and flags
 * data_is_final.
 *
 * @param {Object} mergedConfig - Config merged with defaults and validated.
 * @returns {string} BigQuery SQL string.
 */
const _generateGoogleAdsClicksSQL = (mergedConfig) => {
    const { source, excludedColumns, dataIsFinal } = mergedConfig;

    const campaignTable = helpers.googleAdsSourceTable(source, 'Campaign');
    const adGroupTable = helpers.googleAdsSourceTable(source, 'AdGroup');
    const clicksTable = helpers.googleAdsSourceTable(source, 'ClickStats');

    const latest = helpers.googleAdsLatestSnapshotFilter;

    const campaignsStep = {
        name: 'campaigns',
        select: { columns: { campaign_id: 'campaign_id', campaign_name: 'any_value(campaign_name)' } },
        from: campaignTable,
        where: latest,
        'group by': 'campaign_id',
    };

    const adGroupsStep = {
        name: 'ad_groups',
        select: { columns: { ad_group_id: 'ad_group_id', ad_group_name: 'any_value(ad_group_name)' } },
        from: adGroupTable,
        where: latest,
        'group by': 'ad_group_id',
    };

    // Final gclid-grain step. ClickStats already carries the keyword text/match type
    // per click (click_view_keyword_info_*), so no Keyword-dimension join is needed.
    const clicksColumns = {
        gclid: 'click_view_gclid',
        date: 'segments_date',
        campaign_id: 'campaign_id',
        campaign_name: 'campaign_name',
        ad_group_id: 'ad_group_id',
        ad_group_name: 'ad_group_name',
        keyword: 'click_view_keyword_info_text',
        keyword_match_type: 'click_view_keyword_info_match_type',
        ad_network_type: 'segments_ad_network_type',
        click_type: 'segments_click_type',
        device: 'segments_device',
        clicks: 'metrics_clicks',
        data_is_final: helpers.googleAdsDataIsFinal('segments_date', dataIsFinal.dayThreshold),
        row_inserted_timestamp: 'current_timestamp()',
    };

    for (const col of excludedColumns) {
        if (!PROTECTED_COLUMNS.includes(col)) {
            clicksColumns[col] = undefined;
        }
    }

    const clicksStep = {
        name: 'google_ads_clicks',
        select: { columns: clicksColumns },
        from: clicksTable,
        joins: [
            { type: 'left', table: 'campaigns', on: 'using(campaign_id)' },
            { type: 'left', table: 'ad_groups', on: 'using(ad_group_id)' },
        ],
        where: helpers.googleAdsDateFilter(mergedConfig),
    };

    const packageSteps = [campaignsStep, adGroupsStep, clicksStep];

    const customSteps = mergedConfig.customSteps ?? [];
    if (customSteps.length > 0) {
        const reserved = new Set(packageSteps.map(s => s.name));
        for (const [i, step] of customSteps.entries()) {
            if (reserved.has(step.name)) {
                throw new Error(
                    `config.customSteps[${i}].name '${step.name}' collides with a reserved package CTE name. ` +
                    `Reserved names: ${[...reserved].join(', ')}. Choose a different name.`
                );
            }
        }
    }

    return utils.queryBuilder([...packageSteps, ...customSteps]);
};

module.exports = { _generateGoogleAdsClicksSQL, PROTECTED_COLUMNS };
