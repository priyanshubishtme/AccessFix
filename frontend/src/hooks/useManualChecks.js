import { useEffect, useState } from 'react';
import { canRememberChecks, watchHistory } from '@/lib/historyStore.js';

function readChecks(key) {
  try {
    const values = JSON.parse(localStorage.getItem(key) ?? '[]');
    return new Set(Array.isArray(values) ? values.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

// ScanResults is keyed by scan ID, so each scan starts with its own saved checks.
export function useManualChecks(scanId) {
  const key = `accessfix.manual.${scanId}`;
  const [checked, setChecked] = useState(() => readChecks(key));

  useEffect(
    () =>
      watchHistory(({ detail }) => {
        if (detail?.cleared) setChecked(new Set());
        else if (detail?.key === key) setChecked(readChecks(key));
      }),
    [key],
  );

  function toggle(ruleId) {
    const next = new Set(checked);
    if (next.has(ruleId)) next.delete(ruleId);
    else next.add(ruleId);
    setChecked(next);

    if (!canRememberChecks(scanId)) return;
    // Persist only this edit. Never copy ticks made while paused into storage.
    const saved = readChecks(key);
    if (next.has(ruleId)) saved.add(ruleId);
    else saved.delete(ruleId);
    try {
      if (saved.size) localStorage.setItem(key, JSON.stringify([...saved]));
      else localStorage.removeItem(key);
    } catch {
      /* private mode: the checklist still works for this visit */
    }
  }

  return [checked, toggle];
}
