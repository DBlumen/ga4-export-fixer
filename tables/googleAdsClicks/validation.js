const { validateBaseConfig } = require('../../inputValidation.js');
const { normalizeDataset, normalizeCustomerId } = require('../../helpers/googleAdsSource.js');
const { PROTECTED_COLUMNS } = require('./generateSql.js');

/**
 * Validates a Google Ads Clicks (gclid bridge) configuration (merged with defaults).
 *
 * @param {Object} config - The merged configuration object.
 * @param {Object} [options] - Validation options (see validateBaseConfig).
 * @throws {Error} If any configuration value is invalid or missing.
 */
const validateGoogleAdsClicksConfig = (config, options = {}) => {
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
        throw new Error(`config must be a non-null object. Received: ${JSON.stringify(config)}`);
    }

    validateBaseConfig(config, options);

    if (!config.source || typeof config.source !== 'object' || Array.isArray(config.source)) {
        throw new Error("config.source is required and must be an object { dataset: 'project.dataset', customerId: '1234567890' }.");
    }
    try {
        normalizeDataset(config.source.dataset);
    } catch (e) {
        throw new Error(`config.source.dataset is invalid. ${e.message}`);
    }
    if (!normalizeCustomerId(config.source.customerId)) {
        throw new Error(`config.source.customerId must contain digits (the Google Ads CID). Received: ${JSON.stringify(config.source.customerId)}`);
    }

    if (!config.dataIsFinal || typeof config.dataIsFinal !== 'object' || Array.isArray(config.dataIsFinal)) {
        throw new Error(`config.dataIsFinal must be an object. Received: ${JSON.stringify(config.dataIsFinal)}`);
    }
    if (config.dataIsFinal.detectionMethod !== 'DAY_THRESHOLD') {
        throw new Error(`config.dataIsFinal.detectionMethod must be 'DAY_THRESHOLD' for Google Ads tables. Received: ${JSON.stringify(config.dataIsFinal.detectionMethod)}`);
    }
    if (!Number.isInteger(config.dataIsFinal.dayThreshold) || config.dataIsFinal.dayThreshold < 0) {
        throw new Error(`config.dataIsFinal.dayThreshold must be a non-negative integer. Received: ${JSON.stringify(config.dataIsFinal.dayThreshold)}`);
    }

    if (!Array.isArray(config.excludedColumns)) {
        throw new Error(`config.excludedColumns must be an array. Received: ${JSON.stringify(config.excludedColumns)}`);
    }
    for (const c of config.excludedColumns) {
        if (typeof c !== 'string' || !c.trim()) {
            throw new Error(`config.excludedColumns entries must be non-empty strings. Received: ${JSON.stringify(c)}`);
        }
        if (PROTECTED_COLUMNS.includes(c)) {
            throw new Error(`config.excludedColumns cannot include the protected column '${c}' (required for partitioning / incremental refresh).`);
        }
    }

    if (config.customSteps !== undefined) {
        if (!Array.isArray(config.customSteps)) {
            throw new Error(`config.customSteps must be an array. Received: ${JSON.stringify(config.customSteps)}`);
        }
        const seen = new Set();
        for (const [i, step] of config.customSteps.entries()) {
            if (!step || typeof step !== 'object' || Array.isArray(step)) {
                throw new Error(`config.customSteps[${i}] must be a non-null object. Received: ${JSON.stringify(step)}`);
            }
            if (typeof step.name !== 'string' || !step.name.trim()) {
                throw new Error(`config.customSteps[${i}].name must be a non-empty string. Received: ${JSON.stringify(step.name)}`);
            }
            if (seen.has(step.name)) {
                throw new Error(`config.customSteps contains duplicate name '${step.name}'.`);
            }
            seen.add(step.name);
        }
    }
};

module.exports = { validateGoogleAdsClicksConfig };
