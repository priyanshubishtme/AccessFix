const KEY = 'accessfix.history.v1';
const PAUSED = 'accessfix.history.paused';
const LIMIT = 50;

// Keep unsaved changes in this tab only. Never fall back to storing page content.
let pending = null;
let pausedOverride = null;
const MANUAL = 'accessfix.manual.';
const scanId = /^s_[a-zA-Z0-9_-]{1,62}$/;

function manualKeys() {
  return Object.keys(localStorage).filter(
    (key) => key.startsWith(MANUAL) && scanId.test(key.slice(MANUAL.length)),
  );
}

function score(value) {
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

function sanitize(rows) {
  const seen = new Set();
  const entries = [];
  if (!Array.isArray(rows)) return entries;
  for (const row of rows) {
    if (typeof row?.id !== 'string' || !scanId.test(row.id) || seen.has(row.id)) continue;
    seen.add(row.id);
    const date = row.createdAt ?? row.when;
    entries.push({
      id: row.id,
      createdAt:
        typeof date === 'string' && Number.isFinite(Date.parse(date))
          ? new Date(date).toISOString()
          : null,
      score: score(row.score),
      after: score(row.after),
      inputType: ['url', 'html'].includes(row.inputType) ? row.inputType : null,
    });
    if (entries.length === LIMIT) break;
  }
  return entries;
}

function save(entries, unavailable = false) {
  if (unavailable) {
    pending = entries;
    return entries;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(entries));
    pending = null;
  } catch {
    pending = entries;
  }
  return entries;
}

function read() {
  const raw = localStorage.getItem(KEY);
  let rows;
  try {
    rows = JSON.parse(raw ?? '[]');
  } catch {
    rows = [];
  }
  return { raw, entries: sanitize(rows) };
}

// Run at startup, even if the user never opens History.
export function migrateHistory() {
  try {
    const { raw, entries } = read();
    if (raw !== null && raw !== JSON.stringify(entries)) {
      if (entries.length) save(entries);
      // A full store can reject even a sanitized replacement. Keep the clean
      // snapshot in memory and remove the legacy copy containing page labels.
      if (!entries.length || pending !== null) localStorage.removeItem(KEY);
    }
  } catch {
    // Storage access can be denied by the browser.
  }
}

export function historyState() {
  let paused = pausedOverride;
  let entries = pending;
  let unavailable = false;
  try {
    paused ??= localStorage.getItem(PAUSED) === '1';
    entries ??= read().entries;
  } catch {
    unavailable = true;
  }
  return {
    entries: entries ?? [],
    paused: paused ?? false,
    unavailable,
    temporary: unavailable || pending !== null || pausedOverride !== null,
  };
}

export function loadHistory() {
  return historyState().entries;
}

export function setHistoryPaused(paused) {
  try {
    if (paused) localStorage.setItem(PAUSED, '1');
    else localStorage.removeItem(PAUSED);
    pausedOverride = null;
  } catch {
    pausedOverride = paused;
  }
}

// A late verification must never recreate a cleared entry.
export function updateHistory(id, { after }) {
  const { entries: list, paused, unavailable } = historyState();
  if (paused) return list;
  if (!list.some((e) => e.id === id)) return list;
  const next = list.map((e) => (e.id === id ? { ...e, after: score(after) } : e));
  return save(next, unavailable);
}

export function rememberScan(entry) {
  const { entries, paused, unavailable } = historyState();
  if (paused) return entries;
  const next = sanitize([entry, ...entries]);
  return save(next, unavailable);
}

export function hasManualChecks() {
  try {
    return manualKeys().length > 0;
  } catch {
    return false;
  }
}

export function canRememberChecks(id) {
  const { entries, paused, temporary } = historyState();
  return !paused && !temporary && entries.some((row) => row.id === id);
}

export function clearHistory() {
  pending = null;
  try {
    for (const key of manualKeys()) localStorage.removeItem(key);
    localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

// Invalidate tab-local fallbacks even while the history page is unmounted.
export function onHistoryStorage(event) {
  try {
    if (event.storageArea && event.storageArea !== window.localStorage) return;
  } catch {
    // Browser permissions may have changed since the event was queued.
    return;
  }
  if (event.key === KEY || event.key === null) pending = null;
  if (event.key === PAUSED || event.key === null) pausedOverride = null;
  if ([KEY, PAUSED, null].includes(event.key) || event.key?.startsWith(MANUAL)) {
    window.dispatchEvent(
      new CustomEvent('accessfix:history', {
        detail: {
          key: event.key,
          cleared: event.key === null || (event.key === KEY && event.newValue === null),
        },
      }),
    );
  }
}

export function watchHistory(refresh) {
  window.addEventListener('accessfix:history', refresh);
  return () => window.removeEventListener('accessfix:history', refresh);
}
