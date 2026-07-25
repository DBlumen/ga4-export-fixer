/*
Google Ads BigQuery Data Transfer — source table construction.

The transfer writes one set of tables per Google Ads customer id (CID), each table
suffixed with the CID digits, e.g. `project.dataset.ads_Campaign_1234567890`. The
`ads_<Report>_<CID>` objects are views over the underlying partitioned `p_ads_*`
tables and expose two extra columns: `_DATA_DATE` (the snapshot day) and
`_LATEST_DATE` (a constant the transfer rewrites daily).

These helpers turn a `{ dataset, customerId }` source descriptor into the
fully-qualified, backtick-quoted table reference for a given report, and expose the
dataset name / CID used for default output-table naming.
*/

// Normalize a customer id to digits only. Accepts '123-456-7890', '1234567890', or a number.
const normalizeCustomerId = (customerId) => String(customerId ?? '').replace(/[^0-9]/g, '');

// Normalize the dataset descriptor to a bare `project.dataset` string (no backticks).
// Accepts a string ('project.dataset' or '`project.dataset`') or an object
// ({ project, dataset } / { project, schema }).
const normalizeDataset = (dataset) => {
  if (dataset && typeof dataset === 'object' && !Array.isArray(dataset)) {
    const project = dataset.project;
    const ds = dataset.dataset || dataset.schema;
    if (!project || !ds) {
      throw new Error(`googleAdsSource: dataset object must have { project, dataset }. Received: ${JSON.stringify(dataset)}`);
    }
    return `${project}.${ds}`;
  }
  if (typeof dataset === 'string') {
    const cleaned = dataset.replace(/`/g, '').trim();
    if (!/^[^.\s]+\.[^.\s]+$/.test(cleaned)) {
      throw new Error(`googleAdsSource: dataset string must be in 'project.dataset' format. Received: ${JSON.stringify(dataset)}`);
    }
    return cleaned;
  }
  throw new Error(`googleAdsSource: dataset must be a 'project.dataset' string or a { project, dataset } object. Received: ${JSON.stringify(dataset)}`);
};

/**
 * Builds the backtick-quoted FQN for a Google Ads transfer report table.
 *
 * @param {Object} source - { dataset, customerId } source descriptor.
 * @param {string} report - The transfer report name (e.g. 'Campaign', 'SearchQueryStats', 'ClickStats').
 * @returns {string} e.g. "`project.dataset.ads_SearchQueryStats_1234567890`"
 */
const googleAdsSourceTable = (source, report) => {
  const ds = normalizeDataset(source.dataset);
  const cid = normalizeCustomerId(source.customerId);
  if (!cid) {
    throw new Error(`googleAdsSource: customerId must contain digits. Received: ${JSON.stringify(source.customerId)}`);
  }
  return `\`${ds}.ads_${report}_${cid}\``;
};

// The transfer dataset name (second component of project.dataset). Used as the default output schema.
const googleAdsDatasetName = (source) => normalizeDataset(source.dataset).split('.')[1];

// The normalized customer id. Used as the default output table-name suffix.
const googleAdsCustomerId = (source) => normalizeCustomerId(source.customerId);

module.exports = {
  googleAdsSourceTable,
  googleAdsDatasetName,
  googleAdsCustomerId,
  normalizeCustomerId,
  normalizeDataset,
};
