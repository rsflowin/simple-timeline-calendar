import { startPointerDrag } from '../hooks/pointerDrag';
import { clampPanelWidth, PANEL_MAX, PANEL_MIN, usePrefs } from '../store/prefsStore';
import styles from './PanelResizer.module.css';

const STEP = 16;

/** Drag handle on the side panel's left edge; dragging left widens it. Arrow keys work too. */
export function PanelResizer() {
  const width = usePrefs((s) => s.panelWidth);
  const setWidth = (w: number) => usePrefs.getState().set({ panelWidth: clampPanelWidth(w) });

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize side panel"
      aria-valuenow={width}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={PANEL_MAX}
      tabIndex={0}
      className={styles.handle}
      onPointerDown={(e) => {
        const from = width;
        e.preventDefault(); // no text selection while dragging
        startPointerDrag(
          e,
          {
            onMove: (dx) => setWidth(from - dx),
            onEnd: (dx) => setWidth(from - dx),
            onCancel: () => setWidth(from),
          },
          0,
        );
      }}
      onKeyDown={(e) => {
        const delta = { ArrowLeft: STEP, ArrowRight: -STEP }[e.key];
        if (delta === undefined) return;
        e.preventDefault();
        setWidth(width + delta);
      }}
    />
  );
}
