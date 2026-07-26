const helpers = require('../../helpers/index.js');
const utils = require('../../utils.js');

// Columns required for partitioning / incremental refresh — cannot be excluded.
const PROTECTED_COLUMNS = ['date', 'data_is_final'];

// Default grouping dimensions, in output order. Each maps an output column name to:
//   - `select`: the SQL expression selected for that column
//   - `group`:  the SQL expression used in GROUP BY
// The report is aggregated to the grain of the *included* dimensions (metrics summed).
// `excludedColumns` can drop any of these (except protected ones) to roll up further.
const DEFAULT_DIMENSIONS = [
    { name: 'date',                   select: 'segments_date',                   group: 'segments_date' },
    { name: 'campaign_id',            select: 'campaign_id',                     group: 'campaign_id' },
    { name: 'campaign_name',          select: 'campaign_name',                   group: 'campaign_name' },
    { name: 'ad_group_id',            select: 'ad_group_id',                     group: 'ad_group_id' },
    { name: 'ad_group_name',          select: 'ad_group_name',                   group: 'ad_group_name' },
    { name: 'keyword',                select: 'keyword',                         group: 'keyword' },
    { name: 'keyword_match_type',     select: 'keyword_match_type',              group: 'keyword_match_type' },
    { name: 'search_term',            select: 'search_term_view_search_term',    group: 'search_term_view_search_term' },
    { name: 'search_term_match_type', select: 'segments_search_term_match_type', group: 'segments_search_term_match_type' },
];

// Optional segment dimensions. Off by default (their metrics are summed away). Opt in
// per report via config.extraDimensions to break the grain down further.
const OPTIONAL_DIMENSIONS = {
    device:          { select: 'segments_device',           group: 'segments_device' },
    ad_network_type: { select: 'segments_ad_network_type',  group: 'segments_ad_network_type' },
};

// Metric columns (always aggregated). Rates / cost-efficiency metrics are derived
// from the sums so they remain correct at whatever grain the included dimensions
// imply. Cost is denominated in micros in the source (÷ 1e6 → account currency);
// CPM is cost per thousand impressions (micros ÷ impressions ÷ 1000 → currency).
const METRICS = [
    { name: 'impressions',                   expr: 'sum(metrics_impressions)' },
    { name: 'clicks',                        expr: 'sum(metrics_clicks)' },
    { name: 'ctr',                           expr: 'safe_divide(sum(metrics_clicks), sum(metrics_impressions))' },
    { name: 'conversions',                   expr: 'sum(metrics_conversions)' },
    { name: 'conversion_rate',               expr: 'safe_divide(sum(metrics_conversions), sum(metrics_clicks))' },
    { name: 'cost',                          expr: 'sum(metrics_cost_micros) / 1000000' },
    { name: 'cost_per_click',                expr: 'safe_divide(sum(metrics_cost_micros), sum(metrics_clicks)) / 1000000' },
    { name: 'cost_per_thousand_impressions', expr: 'safe_divide(sum(metrics_cost_micros), sum(metrics_impressions)) / 1000' },
    { name: 'cost_per_conversion',           expr: 'safe_divide(sum(metrics_cost_micros), sum(metrics_conversions)) / 1000000' },
    { name: 'conversion_value',              expr: 'sum(metrics_conversions_value)' },
    { name: 'roas',                          expr: 'safe_divide(sum(metrics_conversions_value), sum(metrics_cost_micros) / 1000000)' },
];

// Cost / value metrics. When any of these is included, the report carries a
// `currency` dimension (from the Customer snapshot) so the money columns are
// interpretable; when all are excluded, currency is dropped too.
const COST_COLUMNS = [
    'cost',
    'cost_per_click',
    'cost_per_thousand_impressions',
    'cost_per_conversion',
    'conversion_value',
    'roas',
];

const SUPPORTED_EXTRA_DIMENSIONS = Object.keys(OPTIONAL_DIMENSIONS);

/**
 * Builds the Google Ads Search Terms report SQL from a merged config.
 *
 * The report is aggregated: rows are grouped by the included dimensions and metrics
 * are summed, so each output row is one search term at the configured grain (across
 * device / ad network by default). `excludedColumns` rolls the grain up further;
 * `extraDimensions` breaks it down by optional segments (device, ad_network_type).
 *
 * @param {Object} mergedConfig - Config merged with defaults and validated.
 * @returns {string} BigQuery SQL string.
 */
const _generateGoogleAdsSearchTermsSQL = (mergedConfig) => {
    const { source, excludedColumns, extraDimensions = [], dataIsFinal } = mergedConfig;

    const campaignTable = helpers.googleAdsSourceTable(source, 'Campaign');
    const adGroupTable = helpers.googleAdsSourceTable(source, 'AdGroup');
    const keywordTable = helpers.googleAdsSourceTable(source, 'Keyword');
    const customerTable = helpers.googleAdsSourceTable(source, 'Customer');
    const statsTable = helpers.googleAdsSourceTable(source, 'SearchQueryStats');

    const latest = helpers.googleAdsLatestSnapshotFilter;

    // Latest-snapshot dimension CTEs (one current row per entity).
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
    const keywordsStep = {
        name: 'keywords',
        select: {
            columns: {
                kw_key: helpers.googleAdsKeywordKey,
                keyword: 'any_value(ad_group_criterion_keyword_text)',
                keyword_match_type: 'any_value(ad_group_criterion_keyword_match_type)',
            },
        },
        from: keywordTable,
        where: latest,
        'group by': 'kw_key',
    };

    // Currency is only meaningful alongside cost columns. When any cost column is
    // included, pull the account currency from the latest Customer snapshot (one row)
    // and carry it as a dimension; otherwise omit both the CTE and the column.
    const costPresent = COST_COLUMNS.some(name => !excludedColumns.includes(name));
    const customerStep = {
        name: 'customer',
        select: { columns: { currency: 'any_value(customer_currency_code)' } },
        from: customerTable,
        where: latest,
    };

    // Assemble the included dimensions: default dimensions minus excluded ones, then any
    // opted-in optional segment dimensions (in the order the user listed them), then
    // currency (constant per account, so it does not change the grain) when cost is present.
    const includedDimensions = [
        ...DEFAULT_DIMENSIONS.filter(d => !excludedColumns.includes(d.name)),
        ...extraDimensions.map(name => ({ name, ...OPTIONAL_DIMENSIONS[name] })),
        ...(costPresent ? [{ name: 'currency', select: 'currency', group: 'currency' }] : []),
    ];

    // Build the final SELECT columns: dimensions, then summed metrics, then flags.
    const reportColumns = {};
    for (const d of includedDimensions) {
        reportColumns[d.name] = d.select;
    }
    for (const m of METRICS) {
        if (!excludedColumns.includes(m.name)) {
            reportColumns[m.name] = m.expr;
        }
    }
    // segments_date is always a grouping dimension (date is protected), so referencing it
    // in data_is_final is valid under GROUP BY.
    reportColumns.data_is_final = helpers.googleAdsDataIsFinal('segments_date', dataIsFinal.dayThreshold);
    reportColumns.row_inserted_timestamp = 'current_timestamp()';

    const groupByClause = includedDimensions.map(d => d.group).join(',\n  ');

    const reportStep = {
        name: 'google_ads_search_terms',
        select: { columns: reportColumns },
        from: statsTable,
        joins: [
            { type: 'left', table: 'campaigns', on: 'using(campaign_id)' },
            { type: 'left', table: 'ad_groups', on: 'using(ad_group_id)' },
            { type: 'left', table: 'keywords', on: `on keywords.kw_key = ${helpers.googleAdsKeywordKeyFromStats()}` },
            ...(costPresent ? [{ type: 'cross', table: 'customer' }] : []),
        ],
        where: helpers.googleAdsDateFilter(mergedConfig),
        'group by': groupByClause,
    };

    const packageSteps = [
        campaignsStep,
        adGroupsStep,
        keywordsStep,
        ...(costPresent ? [customerStep] : []),
        reportStep,
    ];

    // Append user customSteps (last one becomes the final SELECT), guarding reserved names.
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

module.exports = { _generateGoogleAdsSearchTermsSQL, PROTECTED_COLUMNS, SUPPORTED_EXTRA_DIMENSIONS, COST_COLUMNS };
