# Google Ads Data Transfer Support

**Status**: Planned
**Priority**: P1 (Medium)
**Estimated**: 2–3 days (MVP: two tables, single account)
**Dependencies**: [multi-table-module-architecture](../implemented/multi-table-module-architecture.md), [query-builder-v2](../implemented/query-builder-v2.md)

## Context

The package produces enhanced tables from the GA4 BigQuery export. This extends the
same principles — declarative config → merge → validate → `queryBuilder` steps →
Dataform `publish()` with pre-operations and self-documentation — to the **Google
Ads BigQuery Data Transfer** export, reusing the pluggable table-module seam
established in [multi-table-module-architecture](../implemented/multi-table-module-architecture.md).

Two goals drive the MVP:

1. **Standalone BI report table** — a denormalized, query-ready Google Ads
   search-terms report for BI tools.
2. **gclid bridge table** — a `gclid`-grained table for joining Google Ads to the
   GA4 export (GA4 sessions carry the gclid), enabling cross-source attribution.

## How Google Ads differs from GA4 (and what "fixing" means here)

The GA4 export is a single `events_*` table that must be unnested. The Google Ads
transfer instead writes ~100+ tables per customer id (CID): daily-snapshot
**dimension** views (`ads_Campaign_<CID>`, `ads_AdGroup_<CID>`, `ads_Keyword_<CID>`)
and **stats** views (`ads_SearchQueryStats_<CID>`, `ads_ClickStats_<CID>`, …). The
data is already flat, so "fixing" is **joining and shaping**, not unnesting.

Observed properties of the transfer (confirmed against a live export):

- Each report is a view `ads_<Report>_<CID>` of the form
  `SELECT *, DATE('<latest>') AS _LATEST_DATE, DATE(_PARTITIONTIME) AS _DATA_DATE
  FROM p_ads_<Report>_<CID>`. `_LATEST_DATE` is a constant the transfer rewrites
  daily; `_DATA_DATE` is the snapshot day.
- **Dimension** views hold one snapshot per entity per `_DATA_DATE`; restricting to
  `_DATA_DATE = _LATEST_DATE` yields one current row per entity.
- **Stats** views satisfy `_DATA_DATE = segments_date` and carry exactly one row per
  grain — the transfer overwrites each date's partition in place, so there is **no
  re-import duplication** to dedupe (unlike GA4's daily/fresh/intraday overlap).
- There is a **refresh window**: recent days keep changing as clicks and conversions
  settle. This maps onto the package's `data_is_final` day-threshold flag and its
  incremental delete-and-reinsert machinery.

## Architecture

Two new table modules under `tables/`, each conforming to the existing
`createTable` interface, plus shared Google Ads helpers in `helpers/`:

```
tables/googleAdsSearchTerms/   { config, validation, generateSql, tableDescription, index }.js + columns/*.json
tables/googleAdsClicks/        same six-file shape
helpers/googleAdsSource.js     ads_<Report>_<CID> FQN construction from { dataset, customerId }
helpers/googleAdsTransforms.js latest-snapshot filter, keyword-criterion key, data_is_final, incremental date filter, micros→currency
```

Three small, backward-compatible generalizations let the "generic" lifecycle serve
modules that have no single `sourceTable`:

1. `createTable.js` — optional `tableModule.getTableNaming(mergedConfig)` hook for
   `{ schema, name }`; falls back to the existing `sourceTable`-derived naming.
2. `utils.setDataformContext` — only resolves/validates `sourceTable` when the module
   declares one (Google Ads builds its source FQNs internally).
3. `preOperations.js` — the output date column is `config.dateColumn || DATE_COLUMN`
   (defaults to GA4's `event_date`). The GA4 export-type pre-op variables already
   guard on `sourceTableType === 'GA4_EXPORT'`, so a new
   `sourceTableType: 'GOOGLE_ADS_TRANSFER'` skips them and reuses the incremental
   scan / delete logic unchanged.

## Configuration

```js
googleAds.searchTerms.createTable(publish, {
    source: { dataset: 'project.google_ads_dataset', customerId: '1234567890' },
    dataIsFinal: { detectionMethod: 'DAY_THRESHOLD', dayThreshold: 7 }, // refresh window
    excludedColumns: [],   // omit any output column (GA4-style; does not re-aggregate)
});
```

`source.{dataset, customerId}` replaces GA4's single `sourceTable`. The output table
defaults to `<transfer_dataset>.google_ads_search_terms_<CID>` (override via
`dataformTableConfig`).

## Module 1 — googleAdsSearchTerms (Goal 1)

Search-term grain report. `queryBuilder` steps: latest-snapshot `campaigns`,
`ad_groups`, `keywords` CTEs, joined onto `ads_SearchQueryStats_<CID>`. The keyword
join binds `ads_Keyword`'s `{ad_group_id}~{criterion_id}` key to the criterion
resource name in `segments_keyword_ad_group_criterion`. Columns: `date`,
`campaign_id`/`campaign_name`, `ad_group_id`/`ad_group_name`, `keyword`,
`keyword_match_type`, `search_term`, `search_term_match_type`, `ad_network_type`,
`device`, `impressions`, `clicks`, `ctr` (derived), `conversions`, `conversion_rate`
(derived), `data_is_final`, `row_inserted_timestamp`. Row grain is native to
SearchQueryStats; omitting a column does not re-aggregate.

## Module 2 — googleAdsClicks (Goal 2, gclid bridge)

`gclid` grain. Base `ads_ClickStats_<CID>` joined to latest-snapshot `campaigns` and
`ad_groups` (ClickStats already carries the keyword text/match type per click).
Columns center on `gclid` plus the ad context, for joining to the GA4 export
downstream.

## Testing

- Pure-Node SQL-generation tests (`tests/googleAds*.test.js`): pipeline shape, source
  FQNs, latest-snapshot filter, derived metrics, keyword join, column exclusion,
  validation, customSteps.
- BigQuery dry-run + execution against a live export: valid SQL; joins resolve with
  zero null names; row count equals the base stats grain (no fan-out); gclid rows are
  unique.

## Non-Goals (MVP) / Future Work

Ordered backlog:

1. **MCC / multi-account support** — multiple CIDs or a combined `customer_id` table.
2. **Keyword-grain and campaign-grain rollup reports** (true aggregation).
3. **Cost/budget metrics** (micros→currency, `helpers.microsToCurrency`) and
   **device/network segment** dimensions surfaced as configurable columns.
4. **Enrichment integration** — expose the gclid bridge as a ready-made
   `enrichments` source so `ga4_events_enhanced` can carry ad context directly
   (see [data-enrichments](../implemented/data-enrichments.md)).
5. **Reconciliation assertions** — spend/clicks/conversions vs source.
6. **Currency/timezone normalization** from `ads_Customer_<CID>`.
