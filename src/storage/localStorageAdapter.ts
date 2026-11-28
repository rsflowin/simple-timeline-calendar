import { memoBackend, type Backend, type StorageAdapter } from './StorageAdapter';

/** Pre-calendars key; read as the Default calendar until that has its own. */
export const ROADMAP_KEY = 'timeline-calendar:roadmap';
export const CALENDARS_KEY = 'timeline-calendar:calendars';
export const calendarKey = (id: string) => `timeline-calendar:calendar:${id}`;

export function localStorageAdapter(key: string, storage: Storage = localStorage): StorageAdapter {
  return {
    load: async () =>
      storage.getItem(key) ??
      (key === calendarKey('default') ? storage.getItem(ROADMAP_KEY) : null),
    save: async (json) => storage.setItem(key, json),
    backup: async (json) => storage.setItem(`${key}:backup:${new Date().toISOString()}`, json),
    remove: async () => {
      const json = storage.getItem(key);
      if (json !== null) storage.setItem(`${key}:deleted:${new Date().toISOString()}`, json);
      storage.removeItem(key);
    },
  };
}

export function localBackend(storage: Storage = localStorage): Backend {
  return memoBackend(localStorageAdapter(CALENDARS_KEY, storage), (id) =>
    localStorageAdapter(calendarKey(id), storage),
  );
}
