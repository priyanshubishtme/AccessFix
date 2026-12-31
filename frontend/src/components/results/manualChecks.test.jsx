import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '@/App.jsx';
import { useManualChecks } from '@/hooks/useManualChecks.js';
import {
  clearHistory,
  onHistoryStorage,
  rememberScan,
  setHistoryPaused,
} from '@/lib/historyStore.js';
import { mockApi } from '@/test/fixtures.js';

const key = 'accessfix.manual.s_1';
const saved = JSON.stringify(['color-contrast']);

beforeEach(() => {
  vi.stubGlobal('fetch', mockApi());
  window.history.replaceState(null, '', '/');
  window.addEventListener('storage', onHistoryStorage);
});

afterEach(() => {
  window.removeEventListener('storage', onHistoryStorage);
  vi.unstubAllGlobals();
  localStorage.clear();
  onHistoryStorage({ key: null });
});

async function openChecklist() {
  render(<App pollMs={5} />);
  await screen.findByText('API online');
  fireEvent.change(screen.getByLabelText('HTML to scan'), { target: { value: '<p>Test</p>' } });
  fireEvent.click(screen.getByRole('button', { name: 'Scan' }));
  return screen.findByRole('checkbox', { name: /I checked this by hand/ });
}

function notify(changedKey, area = localStorage) {
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: changedKey, storageArea: area }));
  });
}

it('removes visible checks after another tab clears history and keeps them unsaved', async () => {
  const box = await openChecklist();
  fireEvent.click(box);
  expect(localStorage.getItem(key)).toBe(saved);
  clearHistory();
  notify('accessfix.history.v1');
  expect(box).not.toBeChecked();
  fireEvent.click(box);
  expect(box).toBeChecked();
  expect(localStorage.getItem(key)).toBeNull();
});

it('syncs only the current checklist and handles browser-wide storage clearing', async () => {
  const box = await openChecklist();
  localStorage.setItem(key, saved);
  notify('accessfix.manual.s_other');
  notify(key, sessionStorage);
  expect(box).not.toBeChecked();
  notify(key);
  expect(box).toBeChecked();
  localStorage.clear();
  notify(null);
  expect(box).not.toBeChecked();
});

it('keeps paused checks local when unrelated scans change', async () => {
  setHistoryPaused(true);
  const box = await openChecklist();
  fireEvent.click(box);
  notify('accessfix.manual.s_other');
  expect(box).toBeChecked();
  expect(localStorage.getItem(key)).toBeNull();
});

it('does not save checks made during a pause when recording resumes', () => {
  rememberScan({ id: 's_1' });
  const { result } = renderHook(() => useManualChecks('s_1'));
  setHistoryPaused(true);
  act(() => result.current[1]('label'));
  setHistoryPaused(false);
  act(() => result.current[1]('color-contrast'));
  expect(result.current[0].has('label')).toBe(true);
  expect(localStorage.getItem(key)).toBe(saved);
  act(() => result.current[1]('color-contrast'));
  expect(localStorage.getItem(key)).toBeNull();
});
