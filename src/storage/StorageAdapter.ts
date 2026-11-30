export class ConflictError extends Error {
  constructor(message = 'Roadmap was modified elsewhere') {
    super(message);
    this.name = 'ConflictError';
  }
}

export interface SaveOptions {
  /** Use browser keepalive when saving during page hide/unload so the request survives navigation. */
  keepalive?: boolean;
}

export interface StorageAdapter {
  /** Raw saved JSON, or null when nothing has been saved yet. */
  load(): Promise<string | null>;
  save(json: string, options?: SaveOptions): Promise<void>;
  /** Keep unreadable data somewhere safe before it gets overwritten. */
  backup(json: string): Promise<void>;
  /** Deletes the saved data (the server keeps a copy in backups). */
  remove(): Promise<void>;
}

/** The calendar list plus one adapter per calendar, so each calendar saves (and conflicts) on
 * its own. `calendar(id)` returns the same adapter for the same id. */
export interface Backend {
  index: StorageAdapter;
  calendar(id: string): StorageAdapter;
}

export function memoBackend(index: StorageAdapter, make: (id: string) => StorageAdapter): Backend {
  const adapters = new Map<string, StorageAdapter>();
  return {
    index,
    calendar: (id) => {
      if (!adapters.has(id)) adapters.set(id, make(id));
      return adapters.get(id)!;
    },
  };
}
