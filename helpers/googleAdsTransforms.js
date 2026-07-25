/*
Google Ads BigQuery Data Transfer — SQL transformation helpers.

Shared, table-agnostic snippets used by the Google Ads table modules. Kept in
`helpers/` (the flat shared library) rather than inside a single table module so
both googleAdsSearchTerms and googleAdsClicks can reuse them.
*/

const constants = require('../constants');
const { baseConfig } = require('../defaultConfig');

/**
 * WHERE condition selecting the latest daily snapshot from a transfer dimension
 * view (Campaign, AdGroup, Keyword, Customer, ...). These views expose `_DATA_DATE`
 * (the snapshot day) and `_LATEST_DATE` (a constant the transfer rewrites daily);
 * restricting to the latest snapshot yields exactly one current row per entity.
 */
const googleAdsLatestSnapshotFilter = '_DATA_DATE = _LATEST_DATE';

/**
 * The composite key that uniquely identifies a keyword criterion in a Keyword
 * dimension row: `{ad_group_id}~{criterion_id}` (criterion_id alone is not unique
 * across ad groups).
 */
const googleAdsKeywordKey = "format('%d~%d', ad_group_id, ad_group_criterion_criterion_id)";

/**
 * Extracts the matching `{ad_group_id}~{criterion_id}` key from a stats table's
 * `segments_keyword_ad_group_criterion` resource name
 * (e.g. 'customers/123/adGroupCriteria/456~789' -> '456~789'), for joining to a
 * Keyword dimension CTE keyed by googleAdsKeywordKey.
 *
 * @param {string} [statsColumn='segments_keyword_ad_group_criterion'] - The stats column holding the resource name.
 * @returns {string} SQL expression producing the join key.
 */
const googleAdsKeywordKeyFromStats = (statsColumn = 'segments_keyword_ad_group_criterion') =>
  `regexp_extract(${statsColumn}, r'adGroupCriteria/(.+)$')`;

/**
 * SQL expression for the `data_is_final` flag. Google Ads keeps refreshing recent
 * days as clicks and conversions settle, so a date is considered final only once it
 * is older than `dayThreshold` days.
 *
 * @param {string} dateExpr - SQL expression for the row's date (e.g. 'segments_date').
 * @param {number} dayThreshold - Days after which the data is considered final.
 * @returns {string} SQL expression evaluating to TRUE when the row is final.
 */
const googleAdsDataIsFinal = (dateExpr, dayThreshold) => {
  if (!Number.isInteger(dayThreshold) || dayThreshold < 0) {
    throw new Error(`googleAdsDataIsFinal: dayThreshold must be a non-negative integer. Received: ${JSON.stringify(dayThreshold)}`);
  }
  return `if(date_diff(current_date(), ${dateExpr}, day) > ${dayThreshold}, true, false)`;
};

/**
 * Incremental / refresh-window date filter for the stats views, applied to the
 * transfer's `_DATA_DATE` partition column (which equals `segments_date` for the
 * stats reports and prunes partitions). Mirrors `helpers.incrementalDateFilter` but
 * for the Google Ads date column.
 *
 * @param {Object} config - Merged config (uses test / incremental / preOperations).
 * @param {string} [dateCol='_DATA_DATE'] - The date column to filter on.
 * @returns {string} SQL WHERE fragment.
 */
const googleAdsDateFilter = (config, dateCol = '_DATA_DATE') => {
  const range = (start, end) => `(${dateCol} >= ${start} and ${dateCol} <= ${end})`;

  if (config.test) {
    const start = config?.testConfig?.dateRangeStart || baseConfig.testConfig.dateRangeStart;
    const end = config?.testConfig?.dateRangeEnd || baseConfig.testConfig.dateRangeEnd;
    return range(start, end);
  }

  if (config.incremental) {
    return range(constants.DATE_RANGE_START_VARIABLE, constants.DATE_RANGE_END_VARIABLE);
  }

  const start = config?.preOperations?.dateRangeStartFullRefresh || baseConfig.preOperations.dateRangeStartFullRefresh;
  const end = config?.preOperations?.numberOfDaysToProcess !== undefined
    ? `least(${start}+${config.preOperations.numberOfDaysToProcess}-1, current_date())`
    : (config?.preOperations?.dateRangeEnd || baseConfig.preOperations.dateRangeEnd);
  return range(start, end);
};

/**
 * Converts a micros-denominated money column to currency units (Google Ads stores
 * cost/values in millionths of the account currency).
 *
 * @param {string} column - The micros column (e.g. 'metrics_cost_micros').
 * @returns {string} SQL expression dividing by 1,000,000.
 */
const microsToCurrency = (column) => `${column} / 1000000`;

module.exports = {
  googleAdsLatestSnapshotFilter,
  googleAdsKeywordKey,
  googleAdsKeywordKeyFromStats,
  googleAdsDataIsFinal,
  googleAdsDateFilter,
  microsToCurrency,
};
