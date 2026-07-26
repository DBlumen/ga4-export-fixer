/**
 * Builds the Google-Ads-Clicks-specific table description sections.
 * Passed to documentation.buildTableDescription(), which appends shared sections.
 *
 * @param {Object} config - The merged configuration object.
 * @returns {string[]} Array of description section strings.
 */
const getTableDescriptionSections = (config) => {
    const sections = [];

    sections.push([
        'Google Ads Clicks (gclid bridge)',
        '',
        'A gclid-grained table built from the Google Ads BigQuery Data Transfer ClickStats',
        'export, with campaign and ad group names joined in. Each row is one ad click,',
        'keyed by gclid — the bridge for joining Google Ads to the GA4 export (GA4 sessions',
        'carry the gclid).',
    ].join('\n'));

    sections.push([
        'KEY FIELDS:',
        '- gclid: Google Click Identifier; join key to GA4 sessions/events.',
        '- date: click day (partition column).',
        '- campaign_name / ad_group_name / keyword: ad context for the click.',
        '- data_is_final: false for recent days still subject to Google Ads backfill.',
    ].join('\n'));

    sections.push([
        'TABLE FEATURES:',
        '- Joins latest Campaign and AdGroup snapshots onto ClickStats.',
        '- Incremental updates: non-final (recent) rows are re-processed on every run.',
        `- data_is_final threshold: ${config.dataIsFinal.dayThreshold} days.`,
        '- Intended for joining to GA4 on gclid (e.g. ga4_events_enhanced) for cross-source attribution.',
        '- No cost/spend columns: the Google Ads transfer exposes no cost at gclid (click_view) grain. Use google_ads_search_terms for spend, joined by campaign / ad group / keyword.',
    ].join('\n'));

    if (config.excludedColumns && config.excludedColumns.length > 0) {
        sections.push(`EXCLUDED COLUMNS: ${config.excludedColumns.join(', ')}`);
    }

    return sections;
};

module.exports = { getTableDescriptionSections };
