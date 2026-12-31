import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.jsx';
import { setHistoryPaused, onHistoryStorage } from './lib/historyStore.js';
import {
  completedScan,
  health,
  mockApi,
  reply,
  sampleRepair,
  sampleRepairsResponse,
  sampleScore,
  sampleVerification,
} from './test/fixtures.js';

const renderApp = () => render(<App pollMs={5} />);

beforeEach(() => window.history.replaceState(null, '', '/'));
afterEach(() => vi.unstubAllGlobals());

async function pasteAndScan(html = '<p>hi</p>') {
  await screen.findByText('API online');
  fireEvent.change(screen.getByLabelText('HTML to scan'), { target: { value: html } });
  fireEvent.click(screen.getByRole('button', { name: 'Scan' }));
}

describe('App shell', () => {
  it('shows a themed not-found page for unknown paths instead of the landing page', async () => {
    vi.stubGlobal('fetch', mockApi({ healthBody: new Error('offline') }));
    window.history.replaceState(null, '', '/missing-route');
    renderApp();
    expect(
      screen.getByRole('heading', { name: 'That address does not lead to a page.' }),
    ).toBeInTheDocument();
    expect(screen.getByText('/missing-route')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to scan/i })).toHaveAttribute('href', '/');
  });

  it('has one h1, a main landmark and a skip link to it', async () => {
    vi.stubGlobal('fetch', mockApi({ healthBody: new Error('offline') }));
    renderApp();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole('heading', {
        name: 'Other tools tell you your site is broken. AccessFix fixes it.',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
    expect(screen.getByRole('link', { name: /skip to main content/i })).toHaveAttribute(
      'href',
      '#main',
    );
    expect(await screen.findByText('API unreachable')).toBeInTheDocument();
  });

  it('shows the requested landing sections before the scan form', async () => {
    vi.stubGlobal('fetch', mockApi({ healthBody: new Error('offline') }));
    renderApp();
    const sections = [
      document.querySelector('#hero-heading')?.closest('section'),
      document.querySelector('#how-it-works'),
      screen.getByRole('heading', { name: 'What you actually take home' }).closest('section'),
      screen.getByRole('heading', { name: /This UI, scanned by AccessFix/ }).closest('section'),
      screen.getByRole('form', { name: 'Scan input' }),
    ];
    expect(sections.every(Boolean)).toBe(true);
    for (let index = 1; index < sections.length; index += 1) {
      expect(
        sections[index - 1].compareDocumentPosition(sections[index]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });
});

describe('input', () => {
  it('validates empty HTML inline without calling the API', async () => {
    const fetch = mockApi();
    vi.stubGlobal('fetch', fetch);
    renderApp();
    await pasteAndScan('   ');
    expect(screen.getByText('Paste some HTML first.')).toBeInTheDocument();
    expect(screen.getByLabelText('HTML to scan')).toHaveAttribute('aria-invalid', 'true');
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('validates URLs and switches tabs with the arrow keys', async () => {
    vi.stubGlobal('fetch', mockApi());
    renderApp();
    await screen.findByText('API online');
    const htmlTab = screen.getByRole('tab', { name: 'Paste HTML' });
    fireEvent.keyDown(htmlTab, { key: 'ArrowRight' });
    const filesTab = screen.getByRole('tab', { name: 'Upload files' });
    expect(filesTab).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(filesTab, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Scan a URL' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.change(screen.getByLabelText('Page URL'), { target: { value: 'ftp://example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Scan' }));
    expect(screen.getByText('Only http and https URLs can be scanned.')).toBeInTheDocument();
  });

  it('"Try the broken sample" scans the bundled sample page', async () => {
    const fetch = mockApi();
    vi.stubGlobal('fetch', fetch);
    renderApp();
    await screen.findByText('API online');
    fireEvent.click(screen.getByRole('button', { name: /try the broken sample/i }));
    await screen.findByText('Bakery · Pasted HTML (2.0 KB)');
    const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(post[1].body).input.html).toContain('Weekly specials');
  });

  it('puts uploaded CSS inside the uploaded HTML before scanning', async () => {
    const fetch = mockApi();
    vi.stubGlobal('fetch', fetch);
    renderApp();
    await screen.findByText('API online');
    fireEvent.click(screen.getByRole('tab', { name: 'Upload files' }));
    const input = document.querySelector('input[type="file"]');
    const page = new File(
      ['<html><head><link rel="stylesheet" href="site.css"></head><body><p>x</p></body></html>'],
      'index.html',
      {
        type: 'text/html',
      },
    );
    const css = new File(['p{color:#999}'], 'site.css', { type: 'text/css' });
    fireEvent.change(input, { target: { files: [page, css] } });
    expect(await screen.findByText('replaces its <link>')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Scan' }));
    await waitFor(() =>
      expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true),
    );
    const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST');
    const html = JSON.parse(post[1].body).input.html;
    expect(html).toContain('<style data-accessfix-file="site.css">');
    expect(html).not.toContain('<link');
  });

  it('sends an optional base URL with pasted HTML for relative assets', async () => {
    const fetch = mockApi();
    vi.stubGlobal('fetch', fetch);
    renderApp();
    await screen.findByText('API online');
    fireEvent.change(screen.getByLabelText('HTML to scan'), { target: { value: '<img src="/logo.svg">' } });
    fireEvent.change(screen.getByLabelText('Base URL for relative assets (optional)'), { target: { value: 'https://example.com/path/' } });
    fireEvent.click(screen.getByRole('button', { name: 'Scan' }));
    await waitFor(() => expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true));
    const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(post[1].body).input.baseUrl).toBe('https://example.com/path/');
  });

  it('sends the selected WCAG target with includeAAA for AAA', async () => {
    const fetch = mockApi();
    vi.stubGlobal('fetch', fetch);
    renderApp();
    await screen.findByText('API online');
    fireEvent.click(screen.getByRole('radio', { name: 'WCAG AAA' }));
    fireEvent.change(screen.getByLabelText('HTML to scan'), { target: { value: '<p>hi</p>' } });
    fireEvent.click(screen.getByRole('button', { name: 'Scan' }));
    await waitFor(() =>
      expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true),
    );
    const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(post[1].body).options).toMatchObject({ target: 'AAA', includeAAA: true });
  });
});

describe('checks', () => {
  it('lists failed, manual and passed rules from the stored score', async () => {
    const score = sampleScore({
      rules: [
        ...sampleScore().rules,
        { ruleId: 'document-title', impact: 'serious', weight: 7, pass: 1, fail: 0 },
      ],
    });
    vi.stubGlobal('fetch', mockApi({ scans: [completedScan({ score })] }));
    renderApp();
    await pasteAndScan();
    const checks = await screen.findByRole('region', { name: 'Checks (3)' });
    expect(within(checks).getAllByText('Failed').length).toBeGreaterThanOrEqual(2);
    expect(within(checks).getByText('Page has no title')).toBeInTheDocument();
    fireEvent.click(within(checks).getByRole('button', { name: /^Passed/ }));
    expect(within(checks).getAllByRole('row')).toHaveLength(2);
  });
});

describe('scan flow', () => {
  it('shows the real server stage while scanning', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi({ scans: [{ ...completedScan(), status: 'scanning', stage: 'checking' }] }),
    );
    renderApp();
    await pasteAndScan();
    expect(await screen.findByRole('heading', { name: 'Scanning' })).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByText('Running accessibility checks', { selector: 'li > span' }).closest('li'),
      ).toHaveAttribute('aria-current', 'step'),
    );
    expect(screen.getAllByText('(done)')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Scanning…' })).toBeDisabled();
  });

  it('shows grouped results when the scan completes', async () => {
    vi.stubGlobal('fetch', mockApi());
    renderApp();
    await pasteAndScan();

    await screen.findByText('2 WCAG issues');
    const issues = screen.getByRole('region', { name: 'Issues' });
    const groups = within(issues).getAllByRole('article');
    expect(groups.map((g) => within(g).getByRole('heading', { level: 3 }).textContent)).toEqual([
      'image-alt title',
      'color-contrast title',
    ]);
    expect(within(groups[0]).getByText('2 elements')).toBeInTheDocument();
    expect(within(groups[0]).getByText('Critical')).toBeInTheDocument();
    expect(within(groups[0]).getAllByRole('button', { name: 'Show on page' }).length).toBeGreaterThan(0);
    const issueDetails = within(groups[0]).getByText('Issue details and affected elements').closest('details');
    expect(issueDetails).not.toHaveAttribute('open');
    fireEvent.click(within(groups[0]).getByText('Issue details and affected elements'));
    expect(issueDetails).toHaveAttribute('open');
    expect(within(groups[0]).getByText('Who it affects')).toBeInTheDocument();
    expect(within(groups[0]).getByText('What is broken')).toBeInTheDocument();
    expect(within(groups[0]).getByText('How we fix it')).toBeInTheDocument();
    expect(within(groups[0]).getByText('Mark 1')).toBeInTheDocument();
    expect(
      within(groups[0]).getByRole('link', { name: /1\.1\.1 Non-text Content · A/ }),
    ).toHaveAttribute('href', 'https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html');
    expect(within(groups[0]).getAllByText('<img id="v1">')[0]).toBeInTheDocument();
  });

  it('keeps secondary panels collapsed until requested and expands them from section navigation', async () => {
    vi.stubGlobal('fetch', mockApi());
    renderApp();
    await pasteAndScan();
    await screen.findByText('2 WCAG issues');
    const checks = document.querySelector('#checks')?.closest('details');
    const engineLog = document.querySelector('#engine-log')?.closest('details');
    expect(checks).not.toBeNull();
    expect(engineLog).not.toBeNull();
    expect(checks).not.toHaveAttribute('open');
    expect(engineLog).not.toHaveAttribute('open');
    fireEvent.click(screen.getByRole('link', { name: /Checks/ }));
    expect(checks).toHaveAttribute('open');
  });

  it('keeps manual review and advisory in their own sections, with the heading outline', async () => {
    vi.stubGlobal('fetch', mockApi());
    renderApp();
    await pasteAndScan();
    const manual = await screen.findByRole('region', { name: 'Needs manual review (1)' });
    const manualDetails = within(manual).getByText('Issue details and affected elements').closest('details');
    if (!manualDetails.open) fireEvent.click(within(manual).getByText('Issue details and affected elements'));
    expect(within(manual).getAllByText('Contrast unclear').length).toBeGreaterThan(0);
    expect(within(manual).getByText('Needs manual review')).toBeInTheDocument();
    const advisory = screen.getByRole('region', { name: 'Advisory (1)' });
    expect(within(advisory).getByRole('list', { name: 'Heading outline' })).toBeInTheDocument();
    expect(within(advisory).getByText('skips from H1')).toBeInTheDocument();
    expect(screen.getByText(/1 resource on the page could not be loaded/)).toBeInTheDocument();
  });

  it('filters by severity and keeps the filter in the URL', async () => {
    vi.stubGlobal('fetch', mockApi());
    renderApp();
    await pasteAndScan();
    const serious = await screen.findByRole('button', { name: /Serious \(1\)/ });
    fireEvent.click(serious);
    expect(serious).toHaveAttribute('aria-pressed', 'true');
    expect(window.location.search).toBe('?severity=serious');
    const issues = screen.getByRole('region', { name: 'Issues' });
    expect(within(issues).getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('Showing 1 issue of 2.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(window.location.search).toBe('');
  });

  it('shows a clean state that still points to manual checks', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi({
        scans: [
          completedScan({
            violations: [],
            score: sampleScore({ value: 100, failingElements: 0, weightedFailures: 0 }),
          }),
        ],
      }),
    );
    renderApp();
    await pasteAndScan();
    expect(await screen.findByText('No automated WCAG issues found')).toBeInTheDocument();
  });

  it('can be cancelled while scanning', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi({ scans: [{ ...completedScan(), status: 'scanning', stage: 'loading' }] }),
    );
    renderApp();
    await pasteAndScan();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('heading', { name: 'Scanning' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Scan' })).toBeEnabled();
  });
});

describe('error states', () => {
  it('shows a failed scan with its typed error and keeps the input', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi({
        scans: [
          completedScan({
            status: 'failed',
            stage: 'failed',
            error: { code: 'SCAN_TIMEOUT', message: 'Scan exceeded 30000 ms.' },
          }),
        ],
      }),
    );
    renderApp();
    await pasteAndScan('<p>keep me</p>');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('The scan took too long')).toBeInTheDocument();
    expect(screen.getByLabelText('HTML to scan')).toHaveValue('<p>keep me</p>');
  });

  it('counts down when rate-limited and only then allows a retry', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.stubGlobal(
        'fetch',
        mockApi({
          create: reply(
            429,
            { error: { code: 'RATE_LIMITED', message: 'Too many requests.', requestId: 'r1' } },
            { ratelimit: '"scans";r=0;t=2' },
          ),
        }),
      );
      renderApp();
      await pasteAndScan();
      expect(await screen.findByText('You can scan again in 2 s.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeDisabled();
      expect(screen.getByText('Request ID: r1')).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(2_500));
      expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows URL_BLOCKED from the API in plain language', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi({
        create: reply(422, {
          error: {
            code: 'URL_BLOCKED',
            message: 'localhost points to a private or reserved network address.',
          },
        }),
      }),
    );
    renderApp();
    await pasteAndScan();
    expect(await screen.findByText('That URL cannot be scanned')).toBeInTheDocument();
  });

  it('disables scanning with a reason when the scanner is offline', async () => {
    vi.stubGlobal('fetch', mockApi({ healthBody: health({ status: 'degraded' }) }));
    renderApp();
    expect(await screen.findByText('Scanning is unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Scan' })).toBeDisabled();
  });

  it('shows the score card with band, disclaimer and formula', async () => {
    vi.stubGlobal('fetch', mockApi());
    renderApp();
    await pasteAndScan();
    expect(await screen.findByRole('heading', { name: 'Accessibility score' })).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Accessibility score' })).toHaveAttribute(
      'aria-valuenow',
      '62',
    );
    expect(screen.getByText('Needs work')).toBeInTheDocument();
    expect(
      screen.getByText(/A score of 100 does not mean the page is fully accessible/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText('Explain this score'));
    expect(screen.getByText(/round\(100 × \(1 − 40 \/ 105\)\) = 62/)).toBeInTheDocument();
    expect(screen.getAllByText('image-alt').length).toBeGreaterThan(0);
  });
});

it('keeps paused checklist edits private after recording resumes', async () => {
  const key = 'accessfix.manual.s_1';
  const scan = completedScan();
  scan.manualReview.push({ ...scan.manualReview[0], id: 'm2', ruleId: 'label', title: 'Label review' });
  vi.stubGlobal('fetch', mockApi({ scans: [scan] }));
  localStorage.clear();
  onHistoryStorage({ key: null });
  try {
    renderApp();
    await pasteAndScan();
    const first = await screen.findByRole('checkbox', { name: /by hand.*Contrast unclear/ });
    const second = screen.getByRole('checkbox', { name: /by hand.*Label review/ });
    setHistoryPaused(true);
    fireEvent.click(first);
    expect(localStorage.getItem(key)).toBeNull();
    setHistoryPaused(false);
    fireEvent.click(second);
    expect(first).toBeChecked();
    expect(JSON.parse(localStorage.getItem(key))).toEqual(['label']);
    fireEvent.click(second);
    expect(localStorage.getItem(key)).toBeNull();
  } finally {
    localStorage.clear();
    onHistoryStorage({ key: null });
  }
});

it('shows completed scans even when saving browser history exceeds quota', async () => {
  vi.stubGlobal('fetch', mockApi());
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  try {
    renderApp();
    await pasteAndScan();
    expect(await screen.findByRole('button', { name: 'Suggest fixes' })).toBeInTheDocument();
    expect(write).toHaveBeenCalledWith('accessfix.history.v1', expect.any(String));
  } finally {
    write.mockRestore();
  }
});

describe('repairs', () => {
  it('suggests fixes, shows a verified diff, then applies and raises the score', async () => {
    const fetch = mockApi();
    vi.stubGlobal('fetch', fetch);
    renderApp();
    await pasteAndScan();
    await screen.findByText('2 WCAG issues');

    fireEvent.click(screen.getByRole('button', { name: 'Suggest fixes' }));
    expect(await screen.findByText('Verified')).toBeInTheDocument();
    expect(screen.getAllByText('Needs your input').length).toBeGreaterThan(0);
    expect(screen.getByText('+color: #444;')).toBeInTheDocument();
    expect(screen.getByText(/1 verified · 2 need your input/)).toBeInTheDocument();
    expect(
      screen.getByText('AI suggestions are off. Rule-based fixes still work.'),
    ).toBeInTheDocument();

    const post = fetch.mock.calls.find(([, init]) => init?.body?.includes('"useLlm":false'));
    expect(post[0]).toMatch(/\/scans\/s_1\/repairs$/);

    fireEvent.click(screen.getByRole('button', { name: 'Apply verified fixes' }));
    expect(await screen.findByText('62 → 98')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Accessibility score' })).toHaveAttribute(
      'aria-valuenow',
      '98',
    );
    expect(screen.getByRole('link', { name: 'Download patched HTML' })).toHaveAttribute(
      'href',
      expect.stringMatching(/\/scans\/s_1\/patched\.html$/),
    );
    expect(screen.getByRole('heading', { name: 'Resolved (1)' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Remaining (2)' })).toBeInTheDocument();

    const verify = fetch.mock.calls.find((c) => String(c[0]).endsWith('/verify'));
    expect(JSON.parse(verify[1].body)).toEqual({ repairIds: ['r3'] });
  });

  it('includes filled placeholder text when applying', async () => {
    const fetch = mockApi({
      verify: sampleVerification({
        status: 'partial',
        repairs: [
          { repairId: 'r1', outcome: 'resolved', detail: null },
          { repairId: 'r3', outcome: 'resolved', detail: null },
        ],
        after: sampleScore({ value: 99, failingElements: 1, weightedFailures: 10 }),
      }),
    });
    vi.stubGlobal('fetch', fetch);
    renderApp();
    await pasteAndScan();
    fireEvent.click(await screen.findByRole('button', { name: 'Suggest fixes' }));
    const field = await screen.findAllByLabelText('Replacement text');
    fireEvent.change(field[0], { target: { value: 'A crusty sourdough loaf' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply verified fixes' }));
    await screen.findByText('62 → 99');
    const verify = fetch.mock.calls.find((c) => String(c[0]).endsWith('/verify'));
    expect(JSON.parse(verify[1].body)).toEqual({
      repairIds: ['r1', 'r3'],
      edits: [{ repairId: 'r1', text: 'A crusty sourdough loaf' }],
    });
  });

  it('sends useLlm when AI is on and only applies an accepted draft', async () => {
    const fetch = mockApi({
      healthBody: health({ checks: { browser: 'up', store: 'memory', llm: 'on' } }),
      repairs: sampleRepairsResponse({
        repairs: [
          sampleRepair({
            strategy: 'llm',
            draft: 'A crusty sourdough loaf',
            placeholder: 'TODO: describe this image',
          }),
          sampleRepair({
            id: 'r2',
            violationId: 'v2',
            patch: {
              kind: 'attribute',
              target: ['#v2'],
              before: '<img id="v2">',
              after: '<img id="v2" alt="TODO: describe this image">',
              diff: '-<img id="v2">\n+<img id="v2" alt="TODO: describe this image">\n',
              copy: 'Add a short description of the image.',
            },
          }),
          sampleRepair({
            id: 'r3',
            violationId: 'v3',
            ruleId: 'color-contrast',
            strategy: 'deterministic',
            status: 'verified',
            confidence: 'high',
            placeholder: null,
            needsHumanInput: false,
            notes: [],
            rationale: 'Darken the text colour so it meets 4.5:1 contrast.',
            patch: {
              kind: 'css',
              target: ['#v3'],
              before: 'color: #777;',
              after: 'color: #444;',
              diff: '-color: #777;\n+color: #444;\n',
              copy: 'Darken the text colour.',
            },
          }),
        ],
        tokenUsage: {
          provider: 'mock',
          model: 'mock-cheap',
          calls: 1,
          promptTokens: 80,
          completionTokens: 20,
          totalTokens: 100,
          cacheHits: 0,
          estimatedCostUsd: null,
          budget: 8000,
          budgetExhausted: false,
          deterministicFixes: 1,
          dedupedItems: 0,
          naiveEstimateTokens: 900,
          tokensSaved: 800,
          tokensPerVerifiedFix: 100,
        },
      }),
    });
    vi.stubGlobal('fetch', fetch);
    renderApp();
    await pasteAndScan();
    const optIn = await screen.findByRole('checkbox', { name: 'Use AI drafts' });
    expect(optIn).not.toBeChecked();
    expect(optIn).toHaveAccessibleDescription(/HTML snippets, nearby text and images/);
    fireEvent.click(optIn);
    fireEvent.click(await screen.findByRole('button', { name: 'Suggest fixes' }));
    expect(await screen.findByText('AI draft, needs review')).toBeInTheDocument();
    expect(screen.getByLabelText('Use AI drafts')).toBeChecked();
    expect(screen.getByText(/100 tokens used/)).toBeInTheDocument();
    expect(
      screen.getByText(/A naive one-call-per-issue approach would have used about 900 tokens/),
    ).toBeInTheDocument();
    const post = fetch.mock.calls.find(([, init]) => init?.body?.includes('"useLlm":true'));
    expect(post[0]).toMatch(/\/scans\/s_1\/repairs$/);

    fireEvent.click(screen.getByRole('button', { name: 'Accept draft' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply verified fixes' }));
    await screen.findByText('62 → 98');
    const verify = fetch.mock.calls.find((c) => String(c[0]).endsWith('/verify'));
    expect(JSON.parse(verify[1].body)).toEqual({
      repairIds: ['r1', 'r3'],
      acceptedRepairIds: ['r1'],
    });
  });

  it('shows SOURCE_EXPIRED in plain language', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi({
        repairs: reply(410, {
          error: { code: 'SOURCE_EXPIRED', message: 'The scanned page is kept for one hour only.' },
        }),
      }),
    );
    renderApp();
    await pasteAndScan();
    fireEvent.click(await screen.findByRole('button', { name: 'Suggest fixes' }));
    expect(await screen.findByText('The scanned page has expired')).toBeInTheDocument();
    expect(screen.getByText(/Scan the page again to get fixes/)).toBeInTheDocument();
  });

  it('flags private-network scanning when the API allows it', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi({
        healthBody: health({ limits: { maxHtmlBytes: 512_000, privateUrlsAllowed: true } }),
      }),
    );
    renderApp();
    expect(
      await screen.findByText('Private network scanning enabled (dev only)'),
    ).toBeInTheDocument();
  });
});
