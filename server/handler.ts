import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  parseCalendarIndex,
  parseRoadmap,
  serializeCalendarIndex,
  serializeRoadmap,
} from '../src/domain/schema.ts';
import { resolveActor, type Actor } from './auth.ts';
import { StoreConflictError, type RoadmapStore, type StoredRoadmap } from './store.ts';

const MAX_BODY_BYTES = 5 * 1024 * 1024;

class PayloadTooLargeError extends Error {}

async function readBody(req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    size += buf.length;
    if (size > maxBytes) throw new PayloadTooLargeError('Request body too large');
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(
  res: ServerResponse,
  status: number,
  data: unknown,
  headers: Record<string, string> = {},
) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(JSON.stringify(data));
}

function sendStored(res: ServerResponse, item: StoredRoadmap | null) {
  if (!item) {
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ETag: item.revision,
  });
  res.end(item.json);
}

/** Validates and canonicalises a body, or answers 400 and returns null. */
async function readValid(
  req: IncomingMessage,
  res: ServerResponse,
  canonical: (raw: string) => string,
): Promise<string | null> {
  const raw = await readBody(req);
  try {
    return canonical(raw);
  } catch (err) {
    sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

const CALENDAR_PATH = /^\/api\/calendars\/([a-zA-Z0-9_-]{1,64})(\/backup)?$/;

function parseExpectedRevision(req: IncomingMessage): string | null | undefined {
  if (req.headers['if-none-match'] === '*') return null;
  const ifMatch = req.headers['if-match'];
  return typeof ifMatch === 'string' && ifMatch.trim() ? ifMatch.trim() : undefined;
}

export interface ApiHandlerOptions {
  resolveActor?: (req: IncomingMessage) => Promise<Actor | null>;
  corsOrigin?: string;
}

export function createApiHandler(store: RoadmapStore, options: ApiHandlerOptions = {}) {
  const getActor = options.resolveActor ?? resolveActor;

  return async function handleApi(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return false;

    if (options.corsOrigin) {
      res.setHeader('Access-Control-Allow-Origin', options.corsOrigin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, If-Match, If-None-Match');
      res.setHeader('Access-Control-Expose-Headers', 'ETag');
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return true;
    }

    if (url.pathname === '/api/health') {
      if (req.method !== 'GET') {
        sendJson(res, 405, { error: 'Method not allowed' });
        return true;
      }
      sendJson(res, 200, { ok: true });
      return true;
    }

    const actor = await getActor(req);
    if (!actor) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return true;
    }

    try {
      const methodNotAllowed = () => sendJson(res, 405, { error: 'Method not allowed' });

      if (url.pathname === '/api/calendars') {
        if (req.method === 'GET') sendStored(res, await store.loadIndex());
        else if (req.method === 'PUT') {
          const json = await readValid(req, res, (raw) =>
            serializeCalendarIndex(parseCalendarIndex(raw)),
          );
          if (json === null) return true;
          const saved = await store.saveIndex(json, parseExpectedRevision(req));
          sendJson(res, 200, { revision: saved.revision }, { ETag: saved.revision });
        } else methodNotAllowed();
        return true;
      }

      const match = CALENDAR_PATH.exec(url.pathname);
      if (match) {
        const [, id, backup] = match;
        if (backup) {
          if (req.method !== 'POST') return (methodNotAllowed(), true);
          await store.backup(id, await readBody(req));
          res.writeHead(204, { 'Cache-Control': 'no-store' });
          res.end();
        } else if (req.method === 'GET') sendStored(res, await store.load(id));
        else if (req.method === 'PUT') {
          const json = await readValid(req, res, (raw) => serializeRoadmap(parseRoadmap(raw)));
          if (json === null) return true;
          const saved = await store.save(id, json, parseExpectedRevision(req));
          sendJson(res, 200, { revision: saved.revision }, { ETag: saved.revision });
        } else if (req.method === 'DELETE') {
          await store.remove(id);
          res.writeHead(204, { 'Cache-Control': 'no-store' });
          res.end();
        } else methodNotAllowed();
        return true;
      }

      sendJson(res, 404, { error: 'Not found' });
      return true;
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        sendJson(res, 413, { error: err.message });
        return true;
      }
      if (err instanceof StoreConflictError) {
        sendJson(res, 409, { error: err.message });
        return true;
      }
      sendJson(res, 500, { error: 'Internal server error' });
      return true;
    }
  };
}
