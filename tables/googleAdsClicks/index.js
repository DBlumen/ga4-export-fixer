const helpers = require('../../helpers/index.js');
const utils = require('../../utils.js');
const preOperations = require('../../preOperations.js');
const documentation = require('../../documentation.js');
const { createTable } = require('../../createTable.js');
const { googleAdsClicksConfig } = require('./config.js');
const { validateGoogleAdsClicksConfig } = require('./validation.js');
const { _generateGoogleAdsClicksSQL } = require('./generateSql.js');
const { getTableDescriptionSections } = require('./tableDescription.js');

const DEFAULT_TABLE_NAME = 'google_ads_clicks';

const columnMetadata = {
    descriptions: require('./columns/columnDescriptions.json'),
    lineage: require('./columns/columnLineage.json'),
    typicalUse: require('./columns/columnTypicalUse.json'),
};

const defaultConfig = { ...googleAdsClicksConfig };

const tableModule = {
    defaultConfig,
    defaultTableName: DEFAULT_TABLE_NAME,
    validate: validateGoogleAdsClicksConfig,
    generateSql: _generateGoogleAdsClicksSQL,
    getColumnDescriptions: (config) => documentation.getColumnDescriptions(config, columnMetadata),
    getTableDescription: (config) => documentation.buildTableDescription(config, getTableDescriptionSections(config)),
    getTableNaming: (config) => ({
        schema: helpers.googleAdsDatasetName(config.source),
        name: `${DEFAULT_TABLE_NAME}_${helpers.googleAdsCustomerId(config.source)}`,
    }),
};

const createGoogleAdsClicksTable = (dataformPublish, config, options) => {
    return createTable(dataformPublish, config, tableModule, options);
};

const generateSql = (config) => {
    const mergedConfig = utils.mergeSQLConfigurations(defaultConfig, config);
    validateGoogleAdsClicksConfig(mergedConfig);
    return _generateGoogleAdsClicksSQL(mergedConfig);
};

const setPreOperations = (config) => {
    const mergedConfig = utils.mergeSQLConfigurations(defaultConfig, config);
    validateGoogleAdsClicksConfig(mergedConfig);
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
    createTable: createGoogleAdsClicksTable,
    generateSql,
    setPreOperations,
    getColumnDescriptions,
    getTableDescription,
};
