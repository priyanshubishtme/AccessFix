import { afterEach, expect, it, vi } from 'vitest';
import {
  canRememberChecks,
  clearHistory,
  hasManualChecks,
  historyState,
  loadHistory,
  migrateHistory,
  onHistoryStorage,
  rememberScan,
  setHistoryPaused,
  updateHistory,
} from './historyStore.js';
import { readTheme, saveTheme } from './theme.js';

const key = 'accessfix.history.v1';
const row = { id: 's_1', createdAt: '2026-12-03T12:00:00.000Z', score: 61, inputType: 'url' };
function blocked() {
  throw new DOMException('Storage blocked', 'SecurityError');
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  onHistoryStorage({ key: null });
});

it('scrubs legacy fields and keeps only valid, distinct, bounded records', () => {
  localStorage.setItem(
    key,
    JSON.stringify([
      null,
      { ...row, label: 'https://example.org/?token=secret', html: 'private', after: 81 },
      { ...row, score: 99 },
      { id: 's_../secret' },
      { id: 's_2', when: 'invalid', score: 999, after: {} },
    ]),
  );
  migrateHistory();
  expect(JSON.parse(localStorage.getItem(key))).toEqual([
    { ...row, after: 81 },
    { id: 's_2', inputType: null, createdAt: null, score: null, after: null },
  ]);
  rememberScan({ ...row, label: 'private' });
  updateHistory(row.id, { id: 'secret', after: 88, token: 'secret' });
  expect(JSON.parse(localStorage.getItem(key))[0]).toEqual({ ...row, after: 88 });
});

it('recovers from corrupt storage and keeps the 50 most recent scans', () => {
  localStorage.setItem(key, '{');
  migrateHistory();
  expect(loadHistory()).toEqual([]);
  for (let i = 0; i < 51; i++) rememberScan({ id: 's_' + i });
  expect(loadHistory()).toHaveLength(50);
  expect(loadHistory()[0].id).toBe('s_50');
  expect(loadHistory()[49].id).toBe('s_1');
});

it('handles denied browser access without losing the current scan or theme controls', () => {
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(blocked);
  migrateHistory();
  rememberScan(row);
  updateHistory(row.id, { after: 80 });
  expect(historyState()).toMatchObject({ temporary: true, entries: [{ ...row, after: 80 }] });
  expect(readTheme()).toBe('system');
  expect(saveTheme('dark')).toBe('dark');
  expect(clearHistory()).toBe(false);
  expect(loadHistory()).toEqual([]);
});

it('keeps quota failures in memory and honors a clear from another tab', () => {
  rememberScan(row);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
  rememberScan({ id: 's_2' });
  expect(historyState().temporary).toBe(true);
  expect(loadHistory().map((e) => e.id)).toEqual(['s_2', 's_1']);
  expect(canRememberChecks('s_2')).toBe(false);
  localStorage.removeItem(key);
  onHistoryStorage({ key });
  expect(loadHistory()).toEqual([]);
});

it('respects pause even when the preference cannot be written', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
  setHistoryPaused(true);
  rememberScan(row);
  expect(historyState()).toMatchObject({ entries: [], paused: true, temporary: true });
});

it('clears only history and manual checks, keeps pause, and ignores late verification', () => {
  rememberScan(row);
  expect(canRememberChecks(row.id)).toBe(true);
  localStorage.setItem('accessfix.manual.s_1', '[]');
  localStorage.setItem('accessfix.theme', 'dark');
  expect(hasManualChecks()).toBe(true);
  setHistoryPaused(true);
  expect(canRememberChecks(row.id)).toBe(false);
  expect(clearHistory()).toBe(true);
  updateHistory(row.id, { after: 90 });
  expect(hasManualChecks()).toBe(false);
  expect(localStorage.getItem(key)).toBeNull();
  expect(historyState().paused).toBe(true);
  expect(localStorage.getItem('accessfix.theme')).toBe('dark');
});

it('removes legacy page labels even if the sanitized replacement exceeds quota', () => {
  localStorage.setItem(key, JSON.stringify([{ ...row, label: 'secret' }]));
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
  migrateHistory();
  expect(localStorage.getItem(key)).toBeNull();
  expect(loadHistory()).toEqual([{ ...row, after: null }]);
});
