const helpers = require('../../helpers/index.js');
const utils = require('../../utils.js');
const preOperations = require('../../preOperations.js');
const documentation = require('../../documentation.js');
const { createTable } = require('../../createTable.js');
const { googleAdsSearchTermsConfig } = require('./config.js');
const { validateGoogleAdsSearchTermsConfig } = require('./validation.js');
const { _generateGoogleAdsSearchTermsSQL } = require('./generateSql.js');
const { getTableDescriptionSections } = require('./tableDescription.js');

const DEFAULT_TABLE_NAME = 'google_ads_search_terms';

// Column metadata for the Google Ads Search Terms table
const columnMetadata = {
    descriptions: require('./columns/columnDescriptions.json'),
    lineage: require('./columns/columnLineage.json'),
    typicalUse: require('./columns/columnTypicalUse.json'),
};

const defaultConfig = { ...googleAdsSearchTermsConfig };

// Table module definition — conforms to the shared createTable interface.
// getTableNaming replaces the default sourceTable-derived naming (this module has
// no single sourceTable; it reads several Google Ads transfer tables).
const tableModule = {
    defaultConfig,
    defaultTableName: DEFAULT_TABLE_NAME,
    validate: validateGoogleAdsSearchTermsConfig,
    generateSql: _generateGoogleAdsSearchTermsSQL,
    getColumnDescriptions: (config) => documentation.getColumnDescriptions(config, columnMetadata),
    getTableDescription: (config) => documentation.buildTableDescription(config, getTableDescriptionSections(config)),
    getTableNaming: (config) => ({
        schema: helpers.googleAdsDatasetName(config.source),
        name: `${DEFAULT_TABLE_NAME}_${helpers.googleAdsCustomerId(config.source)}`,
    }),
};

const createGoogleAdsSearchTermsTable = (dataformPublish, config, options) => {
    return createTable(dataformPublish, config, tableModule, options);
};

// Exported wrapper: merge config, validate, then delegate to SQL generation.
const generateSql = (config) => {
    const mergedConfig = utils.mergeSQLConfigurations(defaultConfig, config);
    validateGoogleAdsSearchTermsConfig(mergedConfig);
    return _generateGoogleAdsSearchTermsSQL(mergedConfig);
};

const setPreOperations = (config) => {
    const mergedConfig = utils.mergeSQLConfigurations(defaultConfig, config);
    validateGoogleAdsSearchTermsConfig(mergedConfig);
    return preOperations.setPreOperations(mergedConfig);
};

const getColumnDescriptions = (config) => {
    const mergedConfig = utils.mergeSQLConfigurations(defaultConfig, config);
    return documentation.getColumnDescriptions(mergedConfig, columnMetadata);
};

const getTableDescription = (config) => {
    const mergedConfig = utils.mergeSQLConfigurations(defaultConfig, config);
    return documentation.buildTableDescription(mergedConfig, getTableDescriptionSections(mergedConfig));
};

module.exports = {
    createTable: createGoogleAdsSearchTermsTable,
    generateSql,
    setPreOperations,
    getColumnDescriptions,
    getTableDescription,
};
