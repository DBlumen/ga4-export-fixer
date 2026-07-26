/**
 * Builds the Google-Ads-Search-Terms-specific table description sections.
 * These are passed to documentation.buildTableDescription(), which appends the
 * shared sections (package attribution, config JSON dump).
 *
 * @param {Object} config - The merged configuration object.
 * @returns {string[]} Array of description section strings.
 */
const getTableDescriptionSections = (config) => {
    const sections = [];

    const overview = [
        'Google Ads Search Terms',
        '',
        'A denormalized, BI-ready Google Ads search-terms report built from the Google Ads',
        'BigQuery Data Transfer export. Metrics are aggregated to the grain of the included',
        'dimensions (by default: day x campaign x ad group x keyword x search term), with',
        'campaign / ad group / keyword names joined in.',
    ];
    sections.push(overview.join('\n'));

    sections.push([
        'KEY FIELDS:',
        '- date: reporting day (partition column).',
        '- campaign_name / ad_group_name / keyword: names from the latest dimension snapshots.',
        '- search_term: the actual user query; keyword is the bidded keyword it matched.',
        '- impressions, clicks, ctr, conversions, conversion_rate: core performance metrics (ctr and conversion_rate derived).',
        '- cost, cost_per_click, cost_per_thousand_impressions, cost_per_conversion, conversion_value, roas: spend / efficiency metrics (cost from micros; the rest derived from sums).',
        '- currency: account currency for the cost columns; present only when at least one cost column is included.',
        '- data_is_final: false for recent days still subject to Google Ads backfill.',
    ].join('\n'));

    sections.push([
        'TABLE FEATURES:',
        '- Joins latest Campaign, AdGroup, and Keyword snapshots onto SearchQueryStats.',
        '- Incremental updates: non-final (recent) rows are re-processed on every run.',
        `- data_is_final threshold: ${config.dataIsFinal.dayThreshold} days.`,
        '- Aggregated: metrics are summed to the grain of the included dimensions. Excluding a dimension rolls the report up (metrics re-summed); excluding a metric drops it.',
        '- Cost / value metrics are on by default; excluding all of them also drops the currency column.',
        '- Optional segment breakdowns (device, ad_network_type) via config.extraDimensions.',
    ].join('\n'));

    if (config.extraDimensions && config.extraDimensions.length > 0) {
        sections.push(`EXTRA DIMENSIONS: ${config.extraDimensions.join(', ')}`);
    }
    if (config.excludedColumns && config.excludedColumns.length > 0) {
        sections.push(`EXCLUDED COLUMNS (rolled up / dropped): ${config.excludedColumns.join(', ')}`);
    }

    return sections;
};

module.exports = { getTableDescriptionSections };
