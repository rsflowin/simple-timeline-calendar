# Architecture

How the code is organised and why. Read [SPEC.md](SPEC.md) for *what* the app
does.

## 1. Stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) | Contributors get types for the data model and layout math |
| UI | React + Vite | Fast dev server; Tauri's recommended frontend setup |
| State | Zustand | One small store with undo; no boilerplate |
| Dates | Own ~90-line module + `Intl.DateTimeFormat` | We only need whole days, ISO weeks and month names. A date library would add dependencies without removing much code |
| Styling | CSS Modules + CSS custom properties (`src/styles/tokens.css`) | No build plugin; themes later = swap variables |
| Dialogs | Native `<dialog>` | Focus trap, Esc and backdrop for free; accessible |
| Tests | Vitest + Testing Library; Playwright for end-to-end gestures | Vitest shares Vite config |
| Serve | Vite dev server (with `/api` middleware); Node HTTP server (`server/index.ts`) in production & Docker | |
| Desktop (later) | Tauri 2 | Small installer, uses the OS WebView |

Exact versions are whatever is current stable when the project is scaffolded;
`package-lock.json` pins them.

## 2. Layers

```
src/
├─ domain/        Pure TypeScript. No React, no DOM, no storage.
│  ├─ types.ts        Task, Tag, TagColor, RoadmapDoc, Calendar, file formats, limits
│  ├─ dates.ts        ISODate ⇄ DayIndex, weekday, ISO week, month helpers
│  ├─ id.ts           newId() (randomUUID, with a fallback outside secure contexts)
│  ├─ doc.ts          Pure task / tag operations on a RoadmapDoc; moveTask between calendars
│  ├─ spans.ts        Visible calendars → one doc (mergeVisible); tag filter → day spans
│  ├─ packRows.ts     Row packing (TL-8/TL-9, CAL-3)
│  ├─ scale.ts        Zoom levels, px per day, timeline header cells, range
│  ├─ calendar.ts     Month grid, per-week bar segments, tasks-per-day counts
│  ├─ drag.ts         Pure result of a move / resize / create gesture
│  ├─ history.ts      Undo / redo stack
│  ├─ ics.ts          Export tasks to iCalendar (.ics) and import .ics events
│  └─ schema.ts       Validate + serialise a roadmap file and the calendar list (trust boundary)
├─ store/
│  ├─ roadmapStore.ts Calendar list + every calendar's doc + history; each mutation is one undo step
│  ├─ prefsStore.ts   View preferences, persisted (not undoable)
│  ├─ uiStore.ts      Transient UI: open dialog, selection, quick-create
│  └─ statusStore.ts  Banner message + unreadable data to offer for download
├─ storage/
│  ├─ StorageAdapter.ts      interface { load(), save(), backup(), remove() }, Backend, ConflictError
│  ├─ httpStorageAdapter.ts  /api/calendars[/<id>] HTTP implementation with ETag checks
│  ├─ localStorageAdapter.ts local fallback / test implementation
│  ├─ boot.ts                loadWorkspace() / loadRoadmap(): safe startup load (DATA-5)
│  ├─ autosave.ts            store → adapters, debounced, only what changed
│  └─ fileTransfer.ts        Export (download) / Import (file picker)
├─ components/    Shared UI: Toolbar (incl. calendar nav), TaskDialog,
│                 QuickCreate, TodayPanel, ExportDialog, ImportDialog,
│                 CalendarFilter, CalendarSelect,
│                 TagInput, TagChip, TagFilter, TagManager, SortableList,
│                 Popover, StatusBanner
├─ views/
│  ├─ openTask.ts, taskColor.ts   Helpers shared by both views
│  ├─ timeline/   TimelineView, TimelineHeader, TaskBar,
│  │              layout.ts (range / scroll maths), useTimelineRange
│  └─ calendar/   CalendarView, MonthView, WeekView, YearView, WeekRow,
│                 MiniMonth, layout.ts (lanes), nav.ts (step + title),
│                 dayAtPoint.ts, useCalendarGestures
├─ hooks/         pointerDrag.ts (startPointerDrag), useShortcuts
├─ styles/        tokens.css, global.css
├─ App.tsx
└─ main.tsx       Picks the storage adapter, loads, starts autosave

server/           Node HTTP API & static file server (reuses src/domain/schema.ts)
├─ store.ts       RoadmapStore interface + StoreConflictError
├─ fileStore.ts   Atomic JSON persistence in DATA_DIR (calendars.json, calendars/<id>.json,
│                 backups/) + migration of a legacy roadmap.json
├─ auth.ts        resolveActor() seam for future login/session support
├─ handler.ts     /api/health, /api/calendars, /api/calendars/<id>[/backup]
└─ index.ts       Standalone HTTP server serving dist/ and /api/*
```

**Rule:** `domain/` imports nothing from the other folders. All tricky logic
lives there and is unit-tested without a browser. Views turn domain output
into absolutely-positioned `div`s.

## 3. Key decisions

### 3.1 Dates are strings; layout uses day numbers

`Task.start/end` are `YYYY-MM-DD` strings. For layout they are converted to a
`DayIndex` — the number of whole days since 1970-01-01, computed with
`Date.UTC`. All arithmetic (widths, overlaps, packing, dragging) is integer
maths on `DayIndex`.

Why: a JavaScript `Date` is an instant in time, not a calendar day. Using
`new Date('2026-03-29')` and local-time maths gives 23- or 25-hour "days" around
daylight-saving changes and off-by-one bugs in other time zones. Integer days
have none of that. Only `todayISO()` reads the local clock.

### 3.2 One linear scale for every zoom level

`x = (day − rangeStart) × pxPerDay`. Zoom only changes `pxPerDay`
(32 / 16 / 4) and how header cells are grouped. Consequences:

- Bars keep day precision in every zoom (TL-3).
- Monthly columns have different widths (28–31 days) automatically.
- Pointer → day is `rangeStart + floor(x / pxPerDay)`.
- The vertical timeline (later) is the same maths on the `y` axis.

### 3.3 One packing function for both views

`packRows(spans, pack, tagOrder, tagRowMode)` groups spans by primary tag
(`tagIds[0]` in document tag order, untagged last), sorts by start date (longer
first on ties), and packs non-overlapping tasks onto shared rows in either
`dedicated` (each tag keeps its own row(s)) or `compact` (compatible tracks
across tags can share rows) mode. The timeline feeds it whole tasks; the
calendar feeds it each task's piece clipped to one week row. Same rule, same
toggles, one test file.

### 3.4 No timeline/calendar library

No library offered all of: horizontal timeline with day/week/month zoom,
calendar week/month/year, shared packing toggle, and drag-create/move/resize
— without a paid licence or fighting its layout. The custom layout core is a
few hundred lines of pure, tested functions.

### 3.5 Undo = snapshots

The undoable state is `{ [calendarId]: { tasks, tags } }`: one history for the
whole app. Each mutation pushes the previous state onto `past` (max 100) and
clears `future`. Documents are replaced, never mutated, so a snapshot shares
every calendar it didn't touch and costs little memory; autosave compares
references to write only the calendars that changed.

The calendar list (name, colour, hidden) lives beside the history, not in it:
it's settings. Deleting a calendar strips its document from every snapshot so
undo can't bring back a calendar whose file is gone.

Views read one merged document of the visible calendars (`mergeVisible`) and
keep working with plain task ids; edits go to the task's own calendar
(`commitTask`). That needs task ids to be unique across calendars, which import
(`uniqueIds`) and startup enforce.

During a drag, the bar's preview position lives in component state; the store
is updated once on release → one undo step per gesture.

### 3.6 Storage behind an interface

```ts
interface StorageAdapter {
  load(): Promise<string | null>;  // raw JSON text, or null if nothing saved
  save(json: string): Promise<void>;
  backup(json: string): Promise<void>; // keep unreadable data before it's overwritten
}
```

A `Backend` is one adapter for the calendar list plus one per calendar. Web
browsers use `httpBackend()` against `/api/calendars` and `/api/calendars/<id>`;
the server validates payloads with `domain/schema.ts`, persists
`data/calendars.json` and `data/calendars/<id>.json` via `RoadmapStore`, and
enforces optimistic concurrency via `ETag` / `If-Match` (`ConflictError` on
`409`). Each calendar has its own adapter, ETag and save queue, so a conflict
or unreadable file in one calendar never blocks another. On first access the
file store moves a legacy `data/roadmap.json` to `data/calendars/default.json`. `resolveActor()` in
`server/auth.ts` provides a clean seam for adding authentication and per-user
roadmaps later without changing the frontend storage contract. The Tauri build
swaps in a file-based adapter that writes `roadmap.json` to the app data
folder. Nothing else changes.
Validation (`domain/schema.ts`) runs on everything loaded or imported.

At startup `main.tsx` calls `loadWorkspace(backend)` (`storage/boot.ts`), which
loads the list and then runs `loadRoadmap(adapter)` for every calendar. It
never throws on bad data: unreadable text is passed to `backup()`, and only
after the backup succeeds is an empty document saved over it, so the next
start doesn't back it up again. If the backup fails, the original data is left
in place. Either way the app starts empty and the banner offers the raw text
for download.

## 4. Data flow

```
pointer / keyboard
      │
      ▼
 view component ── preview state during drag
      │ on release / save
      ▼
 roadmapStore.commit(calendarId, doc => nextDoc) ──► history (past/future)
      │ subscribe
      ├──► views re-render (filter → pack → position)
      └──► autosave (300 ms debounce) ──► changed calendar's StorageAdapter
```

## 5. Running

| Mode | Command | URL |
|---|---|---|
| Dev | `npm run dev` | http://localhost:5173 |
| Production build + server | `npm run build && npm start` | http://localhost:8080 |
| Production build, preview | `npm run build && npm run preview` | http://localhost:4173 |
| Docker | `docker compose up --build` | http://localhost:8080 |
| Unit tests | `npm test` (watch) / `npm test -- --run` | — |
| End-to-end tests | `npm run e2e` (starts Vite on port 5199) | — |
| Desktop (later) | `npm run tauri dev` / `npm run tauri build` | native window |

## 6. Adding Tauri later (Phase 9)

1. Install Rust (`rustup`) and Microsoft C++ Build Tools. WebView2 is
   already on Windows 11.
2. `npm i -D @tauri-apps/cli` and `npx tauri init` (dist dir `../dist`, dev URL
   `http://localhost:5173`).
3. Add `@tauri-apps/plugin-fs`; write `storage/tauriFileAdapter.ts`
   implementing `StorageAdapter`.
4. In `main.tsx`, pick the adapter: Tauri if `'__TAURI_INTERNALS__' in window`,
   otherwise `httpStorageAdapter()`.
5. On first desktop launch, offer to import from a JSON export.
