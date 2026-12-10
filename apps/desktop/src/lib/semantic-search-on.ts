import {
  RELEASE_FEATURES,
  type ReleaseFeatureList,
} from "@/lib/release-features";

/**
 * Whether semantic search runs: this build ships it and it is switched on in
 * Settings. Works as a store selector, as in
 * `useAppSettingsStore(isSemanticSearchOn)`.
 */
export const isSemanticSearchOn = (
  settings: { semanticSearchEnabled: boolean },
  features: ReleaseFeatureList = RELEASE_FEATURES
): boolean => features.semanticSearch && settings.semanticSearchEnabled;
