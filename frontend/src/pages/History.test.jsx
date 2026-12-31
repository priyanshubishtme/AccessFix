import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listScans } from '@/lib/api.js';
import { loadHistory, rememberScan, onHistoryStorage } from '@/lib/historyStore.js';
import { History } from './History.jsx';

vi.mock('@/lib/api.js', () => ({ listScans: vi.fn() }));
const open = () => {
  const button = screen.getByRole('button', { name: 'Clear history' });
  button.focus();
  fireEvent.click(button);
  return within(screen.getByRole('dialog', { name: 'Clear all scan history?' }));
};

beforeEach(() => {
  rememberScan({ id: 's_first' });
  listScans.mockResolvedValue({ scans: [{ id: 's_first', page: { title: 'First' } }] });
});
afterEach(() => {
  vi.restoreAllMocks();
  listScans.mockReset();
  localStorage.clear();
  onHistoryStorage({ key: null });
});

it('focuses Cancel, traps Tab, restores focus and never clears on Escape or Cancel', async () => {
  render(<History />);
  await screen.findByText('First');
  const trigger = screen.getByRole('button', { name: 'Clear history' });
  const dialog = open();
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription(/manual checklists/);
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  expect(cancel).toHaveFocus();
  fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true });
  expect(dialog.getByRole('button', { name: 'Clear history' })).toHaveFocus();
  fireEvent.keyDown(document, { key: 'Tab' });
  expect(cancel).toHaveFocus();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(trigger).toHaveFocus();
  fireEvent.click(open().getByText('Cancel'));
  expect(loadHistory()).toHaveLength(1);
});

it('clears all filtered entries, moves focus and ignores stale responses', async () => {
  let finish;
  listScans.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  rememberScan({ id: 's_second' });
  render(<History />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'second' } });
  expect(screen.getAllByRole('link', { name: /Open report/ })).toHaveLength(1);
  fireEvent.click(open().getByText('Clear history'));
  expect(screen.getByRole('heading', { name: 'Scan history' })).toHaveFocus();
  expect(screen.getByText(/history cleared/)).toBeInTheDocument();
  expect(loadHistory()).toEqual([]);
  expect(listScans.mock.calls[0][1].aborted).toBe(true);
  await act(async () => finish({ scans: [{ id: 's_second', page: { title: 'Old' } }] }));
  expect(screen.getByText('No scans yet.')).toBeInTheDocument();
});

it('reports failed deletion without reporting success or hiding saved records', async () => {
  render(<History />);
  await screen.findByText('First');
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  fireEvent.click(open().getByText('Clear history'));
  expect(await screen.findByText('First')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent(/Could not clear/);
  expect(screen.queryByText(/history cleared/)).toBeNull();
});

it('pauses and resumes recording without dropping existing entries', async () => {
  render(<History />);
  await screen.findByText('First');
  const pause = screen.getByRole('checkbox', { name: 'Pause scan history' });
  fireEvent.click(pause);
  rememberScan({ id: 's_second' });
  expect(loadHistory()).toHaveLength(1);
  fireEvent.click(pause);
  rememberScan({ id: 's_third' });
  expect(loadHistory().map((e) => e.id)).toEqual(['s_third', 's_first']);
});

it('uses a safe host fallback and updates on clearing in another tab', async () => {
  listScans.mockResolvedValue({
    scans: [
      { id: 's_first', input: { type: 'url', url: 'https://example.org/private?token=secret' } },
    ],
  });
  render(<History />);
  await screen.findByText('example.org');
  expect(screen.getByRole('link', { name: /Open report for example.org/ })).toHaveAttribute(
    'href',
    '/scans/s_first/report',
  );
  expect(document.body).not.toHaveTextContent('secret');
  localStorage.clear();
  act(() => onHistoryStorage({ key: null }));
  expect(screen.getByText('No scans yet.')).toBeInTheDocument();
});

it('keeps the report link usable offline without echoing raw error details', async () => {
  listScans.mockRejectedValue(new Error('private-token'));
  render(<History />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Showing local history');
  expect(document.body).not.toHaveTextContent('private-token');
  expect(screen.getByRole('link', { name: /Open report/ })).toHaveAttribute(
    'href',
    '/scans/s_first/report',
  );
});
