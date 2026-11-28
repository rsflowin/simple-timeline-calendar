export interface StoredRoadmap {
  json: string;
  revision: string;
}

export class StoreConflictError extends Error {
  constructor(message = 'Roadmap was modified elsewhere') {
    super(message);
    this.name = 'StoreConflictError';
  }
}

/** Calendar documents by calendar id, plus the calendar list (`*Index`). */
export interface RoadmapStore {
  load(roadmapId: string): Promise<StoredRoadmap | null>;
  /**
   * `expectedRevision`:
   * - `undefined`: unconditional write
   * - `null`: write only if no roadmap exists yet
   * - `string`: write only if current revision matches
   */
  save(roadmapId: string, json: string, expectedRevision?: string | null): Promise<StoredRoadmap>;
  backup(roadmapId: string, json: string): Promise<void>;
  /** Moves the calendar's file into backups/; a no-op when it has none. */
  remove(roadmapId: string): Promise<void>;
  /** The calendar list; created (migrating a legacy roadmap.json) on first access. */
  loadIndex(): Promise<StoredRoadmap>;
  saveIndex(json: string, expectedRevision?: string | null): Promise<StoredRoadmap>;
}

const VALID_ID = /^[a-zA-Z0-9_-]{1,64}$/;

export function assertValidRoadmapId(id: string): string {
  if (!VALID_ID.test(id)) throw new Error(`Invalid roadmap id: ${id}`);
  return id;
}
