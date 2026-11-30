import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { useRoadmap } from './store/roadmapStore';
import { ConflictError } from './storage/StorageAdapter';
import { loadWorkspace } from './storage/boot';
import { startAutosave } from './storage/autosave';
import { httpBackend } from './storage/httpStorageAdapter';
import { localBackend } from './storage/localStorageAdapter';
import { useStatus } from './store/statusStore';
import './styles/tokens.css';
import './styles/global.css';

// Phase 9: swap localBackend() for a Tauri file backend when running in Tauri
const backend = '__TAURI_INTERNALS__' in window ? localBackend() : httpBackend();

const { calendars, docs, error, unreadable, held } = await loadWorkspace(backend);
useRoadmap.getState().load(calendars, docs);
if (error) useStatus.getState().show(error, unreadable);

const SAVE_ERROR_MESSAGE = "Couldn't save. Export your roadmap to keep a copy.";
const CONFLICT_MESSAGE =
  'A calendar was changed on another device or tab. Reload before editing to avoid overwriting it.';
const onSaveError = (err: unknown) => {
  console.error('Failed to save:', err);
  useStatus.getState().show(err instanceof ConflictError ? CONFLICT_MESSAGE : SAVE_ERROR_MESSAGE);
};
const onSaveSuccess = () => {
  const { message, clear } = useStatus.getState();
  if (message === SAVE_ERROR_MESSAGE) clear();
};
// Unreadable data without a backup (or a failed load) stays held: saving would destroy it (DATA-5).
const autosave = startAutosave(backend, onSaveError, undefined, onSaveSuccess, held);
if (held.length) useStatus.setState({ startSaving: autosave.release });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
