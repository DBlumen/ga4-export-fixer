/**
 * Tests for the googleAdsSearchTerms table module.
 *
 * Pure Node.js — no BigQuery or Dataform runtime needed. Asserts the shape of the
 * generated SQL, column configurability, and validation paths. The generated SQL is
 * also validated live against BigQuery in the integration/dry-run tests.
 */

const assert = require('assert');
const mod = require('../tables/googleAdsSearchTerms');

let passed = 0;
let failed = 0;
const test = (name, fn) => {
    try { fn(); passed++; console.log(`  PASS: ${name}`); }
    catch (err) { failed++; console.error(`  FAIL: ${name}\n        ${err.message}\n`); }
};

const baseConfig = (overrides = {}) => ({
    source: { dataset: 'proj.ads_ds', customerId: '1234567890' },
    test: true,
    incremental: false,
    ...overrides,
});

// The final report's GROUP BY is the last one in the SQL (dimension CTEs group earlier).
const finalGroupBy = (sql) => sql.slice(sql.lastIndexOf('\ngroup by'));

console.log('\n1. Pipeline shape\n');

test('emits campaigns, ad_groups, keywords CTEs and a final report select', () => {
    const sql = mod.generateSql(baseConfig());
    assert.ok(sql.startsWith('with campaigns as ('), 'should start with campaigns CTE');
    assert.ok(sql.includes('ad_groups as ('), 'should contain ad_groups CTE');
    assert.ok(sql.includes('keywords as ('), 'should contain keywords CTE');
    assert.ok(!sql.includes('google_ads_search_terms as ('), 'final report step is the outer SELECT, not a CTE');
});

test('references the correct Google Ads transfer source tables', () => {
    const sql = mod.generateSql(baseConfig());
    assert.ok(sql.includes('`proj.ads_ds.ads_Campaign_1234567890`'), 'Campaign table');
    assert.ok(sql.includes('`proj.ads_ds.ads_AdGroup_1234567890`'), 'AdGroup table');
    assert.ok(sql.includes('`proj.ads_ds.ads_Keyword_1234567890`'), 'Keyword table');
    assert.ok(sql.includes('`proj.ads_ds.ads_SearchQueryStats_1234567890`'), 'SearchQueryStats table');
});

test('normalizes a dashed customer id', () => {
    const sql = mod.generateSql(baseConfig({ source: { dataset: 'proj.ads_ds', customerId: '123-456-7890' } }));
    assert.ok(sql.includes('ads_SearchQueryStats_1234567890'), 'CID dashes stripped');
});

console.log('\n2. Transformations\n');

test('uses latest-snapshot filter on the dimension CTEs', () => {
    const sql = mod.generateSql(baseConfig());
    assert.ok(sql.includes('_DATA_DATE = _LATEST_DATE'), 'latest snapshot filter');
});

test('aggregates metrics with sum() and groups by the displayed dimensions', () => {
    const sql = mod.generateSql(baseConfig());
    assert.ok(sql.includes('sum(metrics_impressions) as impressions'), 'impressions summed');
    assert.ok(sql.includes('sum(metrics_clicks) as clicks'), 'clicks summed');
    assert.ok(/group by[\s\S]*segments_date[\s\S]*search_term_view_search_term/.test(sql), 'group by dimensions');
    assert.ok(!/ as device| as ad_network_type/.test(sql), 'device / ad_network_type aggregated away by default');
});

test('derives ctr and conversion_rate from the summed metrics', () => {
    const sql = mod.generateSql(baseConfig());
    assert.ok(sql.includes('safe_divide(sum(metrics_clicks), sum(metrics_impressions)) as ctr'), 'ctr');
    assert.ok(sql.includes('safe_divide(sum(metrics_conversions), sum(metrics_clicks)) as conversion_rate'), 'conversion_rate');
});

test('extraDimensions adds a segment to both the select and the group by', () => {
    const sql = mod.generateSql(baseConfig({ extraDimensions: ['device', 'ad_network_type'] }));
    assert.ok(sql.includes('segments_device as device'), 'device selected');
    assert.ok(/group by[\s\S]*segments_device/.test(sql), 'device in group by');
    assert.ok(sql.includes('segments_ad_network_type as ad_network_type'), 'ad_network_type selected');
});

test('excluding a dimension rolls the grain up (removes it from group by)', () => {
    const sql = mod.generateSql(baseConfig({ excludedColumns: ['search_term', 'search_term_match_type'] }));
    assert.ok(!sql.includes('as search_term'), 'search_term dropped from select');
    assert.ok(!finalGroupBy(sql).includes('search_term_view_search_term'), 'search_term removed from final group by');
    assert.ok(sql.includes('sum(metrics_impressions)'), 'metrics still summed at coarser grain');
});

test('invalid extraDimensions value throws', () => {
    assert.throws(() => mod.generateSql(baseConfig({ extraDimensions: ['bogus'] })), /one of: device/);
});

test('emits data_is_final using the configured day threshold', () => {
    const sql = mod.generateSql(baseConfig({ dataIsFinal: { detectionMethod: 'DAY_THRESHOLD', dayThreshold: 5 } }));
    assert.ok(sql.includes('date_diff(current_date(), segments_date, day) > 5'), 'threshold in data_is_final');
});

test('joins the keyword dimension via the criterion resource-name key', () => {
    const sql = mod.generateSql(baseConfig());
    assert.ok(sql.includes("regexp_extract(segments_keyword_ad_group_criterion, r'adGroupCriteria/(.+)$')"), 'keyword join key');
});

console.log('\n3. Column configurability\n');

test('excludedColumns drops a metric and a dimension', () => {
    const sql = mod.generateSql(baseConfig({ excludedColumns: ['conversions', 'conversion_rate', 'keyword_match_type'] }));
    assert.ok(!sql.includes('as conversions'), 'conversions metric dropped');
    assert.ok(!sql.includes('as conversion_rate'), 'conversion_rate dropped');
    assert.ok(!finalGroupBy(sql).includes('keyword_match_type'), 'keyword_match_type removed from final group by');
    assert.ok(sql.includes('as search_term'), 'search_term kept');
});

test('excluding a protected column throws', () => {
    assert.throws(() => mod.generateSql(baseConfig({ excludedColumns: ['date'] })), /protected column 'date'/);
    assert.throws(() => mod.generateSql(baseConfig({ excludedColumns: ['data_is_final'] })), /protected column 'data_is_final'/);
});

console.log('\n4. Validation\n');

test('missing source throws', () => {
    assert.throws(() => mod.generateSql({ test: true, incremental: false }), /config.source is required/);
});

test('dataset without project throws', () => {
    assert.throws(() => mod.generateSql(baseConfig({ source: { dataset: 'nodots', customerId: '1' } })), /project\.dataset/);
});

test('customerId without digits throws', () => {
    assert.throws(() => mod.generateSql(baseConfig({ source: { dataset: 'proj.ds', customerId: 'abc' } })), /customerId must contain digits/);
});

console.log('\n5. customSteps\n');

test('a customStep becomes the final SELECT and the report becomes a CTE', () => {
    const sql = mod.generateSql(baseConfig({
        customSteps: [{ name: 'final', query: 'select * from google_ads_search_terms where clicks > 0' }],
    }));
    assert.ok(sql.includes('google_ads_search_terms as ('), 'report demoted to CTE');
    assert.ok(sql.trim().endsWith('where clicks > 0'), 'custom step is the outer SELECT');
});

test('customStep colliding with a reserved name throws', () => {
    assert.throws(() => mod.generateSql(baseConfig({
        customSteps: [{ name: 'campaigns', query: 'select 1' }],
    })), /collides with a reserved package CTE name/);
});

console.log('\n6. Documentation\n');

test('getColumnDescriptions returns descriptions for the output columns', () => {
    const cols = mod.getColumnDescriptions(baseConfig());
    assert.ok(cols.search_term && cols.ctr && cols.data_is_final, 'key columns documented');
});

test('getTableDescription returns a non-empty string mentioning the table', () => {
    const desc = mod.getTableDescription(baseConfig());
    assert.ok(typeof desc === 'string' && desc.includes('Google Ads Search Terms'), 'table description');
});

console.log('\n7. Cost & currency\n');

const ALL_COST = ['cost', 'cost_per_click', 'cost_per_thousand_impressions', 'cost_per_conversion', 'conversion_value', 'roas'];

test('cost / value metrics are emitted by default with the correct expressions', () => {
    const sql = mod.generateSql(baseConfig());
    assert.ok(sql.includes('sum(metrics_cost_micros) / 1000000 as cost'), 'cost from micros');
    assert.ok(sql.includes('safe_divide(sum(metrics_cost_micros), sum(metrics_clicks)) / 1000000 as cost_per_click'), 'CPC');
    assert.ok(sql.includes('safe_divide(sum(metrics_cost_micros), sum(metrics_impressions)) / 1000 as cost_per_thousand_impressions'), 'CPM');
    assert.ok(sql.includes('safe_divide(sum(metrics_cost_micros), sum(metrics_conversions)) / 1000000 as cost_per_conversion'), 'cost per conversion');
    assert.ok(sql.includes('sum(metrics_conversions_value) as conversion_value'), 'conversion value');
    assert.ok(sql.includes('safe_divide(sum(metrics_conversions_value), sum(metrics_cost_micros) / 1000000) as roas'), 'roas');
});

test('currency is emitted (via a Customer CTE cross join) when cost is present', () => {
    const sql = mod.generateSql(baseConfig());
    assert.ok(sql.includes('customer as ('), 'customer CTE present');
    assert.ok(sql.includes('any_value(customer_currency_code) as currency'), 'currency selected from Customer snapshot');
    assert.ok(sql.includes('`proj.ads_ds.ads_Customer_1234567890`'), 'Customer transfer table referenced');
    assert.ok(sql.includes('cross join\n  customer'), 'customer cross joined');
    assert.ok(sql.includes('currency,'), 'currency in the select');
    assert.ok(finalGroupBy(sql).includes('currency'), 'currency in the final group by');
});

test('excluding all cost columns drops currency and the Customer CTE', () => {
    const sql = mod.generateSql(baseConfig({ excludedColumns: ALL_COST }));
    for (const c of ALL_COST) assert.ok(!sql.includes(` as ${c}`), `${c} dropped`);
    assert.ok(!sql.includes('customer as ('), 'no Customer CTE');
    assert.ok(!sql.includes('cross join'), 'no cross join');
    assert.ok(!sql.includes('as currency'), 'currency dropped');
    assert.ok(!/\bcurrency\b/.test(finalGroupBy(sql)), 'currency not in group by');
});

test('excluding a single cost column keeps currency and the other cost columns', () => {
    const sql = mod.generateSql(baseConfig({ excludedColumns: ['roas'] }));
    assert.ok(!sql.includes('as roas'), 'roas dropped');
    assert.ok(sql.includes('as cost'), 'cost kept');
    assert.ok(sql.includes('as conversion_value'), 'conversion_value kept');
    assert.ok(sql.includes('customer as ('), 'currency still present (some cost remains)');
});

test('cost / currency columns are documented (all three column JSONs)', () => {
    const descs = mod.getColumnDescriptions(baseConfig());
    for (const c of [...ALL_COST, 'currency']) {
        assert.ok(descs[c], `${c} has a description`);
    }
});

console.log(`\n${'='.repeat(50)}\ngoogleAdsSearchTerms: ${passed} passed, ${failed} failed\n${'='.repeat(50)}`);
if (failed > 0) process.exit(1);
