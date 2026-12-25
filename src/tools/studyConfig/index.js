// studyConfig — the versioned StudyConfig backbone (Phase B).
// Barrel export so call sites import from one place.

export {
  STUDY_CONFIG_SCHEMA_VERSION,
  CONTROL_MODES,
  PROVIDERS,
  PROVIDER_META,
  PUBLIC_PROVIDERS,
  availableProviders,
  REACTION_TYPES,
  LIFECYCLE_STATES,
  createDefaultStudyConfig,
  withStudyConfigDefaults,
  validateStudyConfig,
  assertValidStudyConfig,
} from './schema';

export { deriveRuntimeConfig, modelToRelay } from './deriveRuntimeConfig';
export { createDemoStudyConfig } from './demo';
export { applyConversationControl, applyAgentRun, buildConversationProvenance } from './conversationControl';
export { studyConfigHash, stableStringify } from './configHash';
