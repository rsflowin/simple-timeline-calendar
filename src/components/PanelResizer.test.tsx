// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PANEL_MAX, PANEL_MIN, usePrefs } from '../store/prefsStore';
import { PanelResizer } from './PanelResizer';

describe('PanelResizer', () => {
  beforeEach(() => {
    usePrefs.setState({ panelWidth: 320 });
    render(<PanelResizer />);
  });
  const handle = () => screen.getByRole('separator', { name: 'Resize side panel' });

  it('widens when dragged left and keeps the width', () => {
    fireEvent.pointerDown(handle(), { button: 0, clientX: 500, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 400, clientY: 0 });
    fireEvent.pointerUp(window, { clientX: 400, clientY: 0 });
    expect(usePrefs.getState().panelWidth).toBe(420);
  });

  it('clamps to the min and max', () => {
    fireEvent.pointerDown(handle(), { button: 0, clientX: 500, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 2000, clientY: 0 });
    fireEvent.pointerUp(window, { clientX: 2000, clientY: 0 });
    expect(usePrefs.getState().panelWidth).toBe(PANEL_MIN);
    fireEvent.pointerDown(handle(), { button: 0, clientX: 2000, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: -2000, clientY: 0 });
    fireEvent.pointerUp(window, { clientX: -2000, clientY: 0 });
    expect(usePrefs.getState().panelWidth).toBe(PANEL_MAX);
  });

  it('resizes with the arrow keys', () => {
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(usePrefs.getState().panelWidth).toBe(336);
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    expect(usePrefs.getState().panelWidth).toBe(320);
  });
});
