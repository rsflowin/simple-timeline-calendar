import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFileStore } from './fileStore';
import { StoreConflictError } from './store';

describe('createFileStore', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'tc-store-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('returns null when nothing is saved yet', async () => {
    const store = createFileStore(dir);
    expect(await store.load('default')).toBeNull();
  });

  it('saves and loads a calendar at dataDir/calendars/<id>.json', async () => {
    const store = createFileStore(dir);
    const saved = await store.save('default', '{"hello":1}', null);
    expect(saved.revision).toMatch(/^"[a-f0-9]{16}"$/);
    expect(await readFile(path.join(dir, 'calendars', 'default.json'), 'utf8')).toBe('{"hello":1}');
    expect(await store.load('default')).toEqual(saved);
  });

  it('enforces optimistic concurrency on expectedRevision', async () => {
    const store = createFileStore(dir);
    const first = await store.save('default', '{"v":1}', null);

    await expect(store.save('default', '{"v":2}', null)).rejects.toThrow(StoreConflictError);
    await expect(store.save('default', '{"v":2}', '"stale"')).rejects.toThrow(StoreConflictError);

    const second = await store.save('default', '{"v":2}', first.revision);
    expect(second.revision).not.toBe(first.revision);
    await expect(store.save('default', '{"v":3}', first.revision)).rejects.toThrow(
      StoreConflictError,
    );
  });

  it('writes backups without overwriting previous backups', async () => {
    const store = createFileStore(dir);
    await store.backup('default', 'corrupt-1');
    await store.backup('default', 'corrupt-2');
    const files = await readdir(path.join(dir, 'backups'));
    expect(files).toHaveLength(2);
    const contents = await Promise.all(
      files.map((f) => readFile(path.join(dir, 'backups', f), 'utf8')),
    );
    expect(contents.sort()).toEqual(['corrupt-1', 'corrupt-2']);
  });

  it('migrates a legacy roadmap.json into the Default calendar once', async () => {
    await writeFile(path.join(dir, 'roadmap.json'), '{"legacy":1}', 'utf8');
    const store = createFileStore(dir);
    const index = await store.loadIndex();
    expect(JSON.parse(index.json).calendars).toEqual([
      { id: 'default', name: 'Default', color: 'blue', hidden: false },
    ]);
    expect((await store.load('default'))?.json).toBe('{"legacy":1}');
    expect(await readdir(dir)).not.toContain('roadmap.json');
    // second access (and a fresh store on the same dir) keeps everything as is
    expect(await createFileStore(dir).loadIndex()).toEqual(index);
    expect((await store.load('default'))?.json).toBe('{"legacy":1}');
  });

  it('creates an empty Default calendar when there is no data', async () => {
    const store = createFileStore(dir);
    expect(JSON.parse((await store.loadIndex()).json).calendars).toHaveLength(1);
    expect(await store.load('default')).toBeNull();
  });

  it('keeps calendars apart: saving or removing one leaves the other alone', async () => {
    const store = createFileStore(dir);
    const a = await store.save('a', '{"a":1}', null);
    await store.save('b', '{"b":1}', null);
    await store.remove('b');
    expect(await store.load('b')).toBeNull();
    expect(await store.load('a')).toEqual(a);
    const backups = await readdir(path.join(dir, 'backups'));
    expect(backups).toHaveLength(1);
    expect(await readFile(path.join(dir, 'backups', backups[0]), 'utf8')).toBe('{"b":1}');
    await store.remove('never-saved'); // no file: no error
  });

  it('rejects invalid roadmap ids', async () => {
    const store = createFileStore(dir);
    await expect(store.load('../secret')).rejects.toThrow('Invalid roadmap id');
  });

  it('serializes load behind an in-flight save on the same roadmap', async () => {
    const store = createFileStore(dir);
    const first = await store.save('default', '{"v":1}', null);
    const savePromise = store.save('default', '{"v":2}', first.revision);
    const loadPromise = store.load('default');
    const [saved, loaded] = await Promise.all([savePromise, loadPromise]);
    expect(loaded).toEqual(saved);
    expect(loaded?.json).toBe('{"v":2}');
  });
});
