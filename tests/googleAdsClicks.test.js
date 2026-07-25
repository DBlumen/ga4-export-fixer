/**
 * Tests for the googleAdsClicks (gclid bridge) table module.
 *
 * Pure Node.js — no BigQuery or Dataform runtime needed.
 */

const assert = require('assert');
const mod = require('../tables/googleAdsClicks');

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

console.log('\n1. Pipeline shape\n');

test('emits campaigns and ad_groups CTEs plus a final gclid select', () => {
    const sql = mod.generateSql(baseConfig());
    assert.ok(sql.startsWith('with campaigns as ('), 'campaigns CTE');
    assert.ok(sql.includes('ad_groups as ('), 'ad_groups CTE');
    assert.ok(!sql.includes('keywords as ('), 'no Keyword join needed — ClickStats carries the keyword');
    assert.ok(!sql.includes('google_ads_clicks as ('), 'final step is the outer SELECT');
});

test('sources ClickStats and selects gclid', () => {
    const sql = mod.generateSql(baseConfig());
    assert.ok(sql.includes('`proj.ads_ds.ads_ClickStats_1234567890`'), 'ClickStats table');
    assert.ok(sql.includes('click_view_gclid as gclid'), 'gclid column');
});

console.log('\n2. Transformations\n');

test('uses latest-snapshot filter and data_is_final threshold', () => {
    const sql = mod.generateSql(baseConfig({ dataIsFinal: { detectionMethod: 'DAY_THRESHOLD', dayThreshold: 10 } }));
    assert.ok(sql.includes('_DATA_DATE = _LATEST_DATE'), 'latest snapshot filter');
    assert.ok(sql.includes('date_diff(current_date(), segments_date, day) > 10'), 'data_is_final threshold');
});

console.log('\n3. Column configurability & validation\n');

test('excludedColumns drops columns; protected columns throw', () => {
    const sql = mod.generateSql(baseConfig({ excludedColumns: ['click_type', 'device'] }));
    assert.ok(!sql.includes('as click_type'), 'click_type dropped');
    assert.ok(sql.includes('as gclid'), 'gclid kept');
    assert.throws(() => mod.generateSql(baseConfig({ excludedColumns: ['data_is_final'] })), /protected column 'data_is_final'/);
});

test('missing/invalid source throws', () => {
    assert.throws(() => mod.generateSql({ test: true, incremental: false }), /config.source is required/);
    assert.throws(() => mod.generateSql(baseConfig({ source: { dataset: 'x', customerId: '1' } })), /project\.dataset/);
});

console.log('\n4. Documentation\n');

test('gclid is documented as the GA4 join key', () => {
    const cols = mod.getColumnDescriptions(baseConfig());
    assert.ok(cols.gclid && /GA4/.test(cols.gclid), 'gclid description mentions GA4');
    const desc = mod.getTableDescription(baseConfig());
    assert.ok(desc.includes('gclid bridge'), 'table description');
});

console.log(`\n${'='.repeat(50)}\ngoogleAdsClicks: ${passed} passed, ${failed} failed\n${'='.repeat(50)}`);
if (failed > 0) process.exit(1);
