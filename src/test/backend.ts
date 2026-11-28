import { memoBackend, type Backend, type StorageAdapter } from '../storage/StorageAdapter';

const noop = (): StorageAdapter => ({
  load: async () => null,
  save: async () => {},
  backup: async () => {},
  remove: async () => {},
});

/** Every calendar uses `calendar` (missing methods do nothing); the list uses `index`. */
export function testBackend(
  calendar: Partial<StorageAdapter>,
  index: Partial<StorageAdapter> = {},
): Backend {
  const c = { ...noop(), ...calendar };
  return memoBackend({ ...noop(), ...index }, () => c);
}
