/**
 * Single source of truth for every persisted-data schema version in the app.
 * Both backup export and backup import read from this map, so they can't drift.
 * The CLAUDE.md contract requires every versioned surface to be enumerated here.
 */
export const DATA_SCHEMA_VERSIONS = {
  layers: 1,
  recovery: 1,
  revisions: 1,
  aiProjects: 1,
} as const;

export type DataSchemaKey = keyof typeof DATA_SCHEMA_VERSIONS;
