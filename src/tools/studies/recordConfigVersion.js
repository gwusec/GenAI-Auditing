// Keeps a copy of the exact settings a study is running with. Every session and
// conversation records the fingerprint (configHash) of the settings it ran under;
// the copy saved here under the same fingerprint says what they were (system
// prompt, sampling values, questionnaire, ...), even after the study is edited.

import { withStudyConfigDefaults } from '../studyConfig/schema';
import { studyConfigHash } from '../studyConfig/configHash';

/**
 * Called when an investigator saves or opens a study, or opens its data. Never
 * fails the action it accompanies.
 * @param {object} studies StudyService
 * @param {{id: string, config: object}} study
 * @param {string} userId the investigator
 */
export async function recordConfigVersion(studies, study, userId) {
  try {
    // The same completed config deriveRuntimeConfig fingerprints.
    const config = withStudyConfigDefaults(study.config || {});
    await studies.saveConfigVersion(study.id, userId, { configHash: studyConfigHash(config), config });
  } catch (err) {
    console.warn('Could not keep a copy of the study settings:', err?.message || err);
  }
}
