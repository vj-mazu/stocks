const QualityParameters = require('../models/QualityParameters');

// These columns are NOT NULL in the database. "Not entered" is stored as 0
// (the model's own default). Without this, a partial (100g) save fails, and we
// must not fill the gap with another sample's values.
const REQUIRED_DEFAULTS = {
  moisture: 0, cutting1: 0, cutting2: 0, bend: 0, mixS: '0', mixL: '0', mix: '0',
  kandu: '0', oil: '0', sk: '0', grainsCount: 0, wbR: 0, wbBk: 0, wbT: 0, paddyWb: 0
};

const fillRequired = (data = {}) => {
  const out = { ...data };
  for (const [key, fallback] of Object.entries(REQUIRED_DEFAULTS)) {
    if (key in out && (out[key] === null || out[key] === undefined)) out[key] = fallback;
  }
  return out;
};

class QualityParametersRepository {
  /**
   * Create quality parameters for a sample entry
   * @param {Object} qualityData - Quality parameters data
   * @returns {Promise<Object>} Created quality parameters
   */
  async create(qualityData) {
    const quality = await QualityParameters.create(fillRequired(qualityData));
    return quality.toJSON();
  }

  /**
   * Find quality parameters by sample entry ID
   * @param {number} sampleEntryId - Sample entry ID
   * @returns {Promise<Object|null>} Quality parameters or null
   */
  async findBySampleEntryId(sampleEntryId) {
    const quality = await QualityParameters.findOne({
      where: { sampleEntryId },
      order: [['createdAt', 'DESC']]
    });
    return quality ? quality.toJSON() : null;
  }

  /**
   * Update quality parameters
   * @param {number} id - Quality parameters ID
   * @param {Object} updates - Fields to update
   * @returns {Promise<Object|null>} Updated quality parameters or null
   */
  async update(id, updates) {
    const quality = await QualityParameters.findByPk(id);
    if (!quality) return null;
    
    await quality.update(fillRequired(updates));
    return quality.toJSON();
  }

  /**
   * Update quality parameters by sample entry ID
   * @param {number} sampleEntryId - Sample entry ID
   * @param {Object} updates - Fields to update
   * @returns {Promise<Object|null>} Updated quality parameters or null
   */
  async updateBySampleEntryId(sampleEntryId, updates) {
    const quality = await QualityParameters.findOne({
      where: { sampleEntryId },
      order: [['createdAt', 'DESC']]
    });
    if (!quality) return null;
    
    await quality.update(fillRequired(updates));
    return quality.toJSON();
  }
}

module.exports = new QualityParametersRepository();
