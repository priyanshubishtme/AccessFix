import { describe, expect, it } from 'vitest';
import { Patch } from '../../src/schemas/repair.js';
import {
  createContext,
  fillPlaceholder,
  proposeRepairs,
  toPublicRepair,
} from '../../src/services/repair/index.js';
import { mapPatchToSource } from '../../src/services/repair/sourceMap.js';
import { htmlInputHash } from '../../src/utils/hash.js';
import { scanStub, violation } from './helpers.js';

function propose(source, rule, target, metadata = {}, node = {}) {
  const scan = scanStub({
    input: { type: 'html', bytes: Buffer.byteLength(source) },
    inputHash: htmlInputHash(source),
    ...metadata,
  });
  const violations = [violation(rule, target, { node })];
  const [repair] = proposeRepairs({ scan, source, violations });
  return { repair, scan, source };
}

describe('static HTML source suggestions', () => {
  it('requires a unique selector even when the fixer has marked one of two images', () => {
    const input = propose('<img>\n  <img id="logo">', 'image-alt', '#logo');
    const ctx = createContext(input);
    const { patch } = input.repair;
    const { el: mark } = ctx.locate(patch.target);
    expect(mapPatchToSource(patch, { ctx, mark })).toMatchObject({ line: 2, column: 3 });
    expect(mapPatchToSource({ ...patch, target: ['img'] }, { ctx, mark })).toBeNull();
  });

  it('requires provenance even when the adapter is called directly with a unique match', () => {
    const source = '<img>';
    const patch = { kind: 'element', target: ['img'] };
    const ctx = createContext({ source, scan: scanStub() });
    const { el: mark } = ctx.locate(patch.target);
    expect(mapPatchToSource(patch, { locate: ctx.locate, mark })).toBeNull();
    expect(mapPatchToSource(patch, { ctx, mark })).toBeNull();
  });

  it('leaves a missing static target manual even if the rendered snippet looks similar', () => {
    const { repair } = propose('<img>', 'image-alt', '#dynamic', {}, { html: '<img id="dynamic">' });
    expect(repair).toMatchObject({ strategy: 'manual', patch: null });
  });

  it('keeps the original opening tag through template edits and public serialization', () => {
    const input = propose('<main>\n <img>\n    <img>\n</main>', 'image-alt', 'main > img:nth-child(2)');
    const filled = fillPlaceholder(input.repair, 'Logo', input);
    const patch = Patch.parse(toPublicRepair(filled).patch);
    expect(patch.sourceLocation).toEqual({
      source: 'submitted-html',
      file: 'index.html',
      line: 3,
      column: 5,
    });
    expect(patch.after).toContain('alt="Logo"');
  });

  it('maps an explicit document element', () => {
    const { repair } = propose('<!doctype html>\n<html><body>Hi</body></html>', 'html-has-lang', 'html');
    expect(repair.patch.sourceLocation).toMatchObject({ line: 2, column: 1 });
  });

  // The language fixer can propose a patch without resolving the finding's selector.
  it.each([
    ['ambiguous', '*'],
    ['missing', '#missing'],
    ['different element', 'body'],
    ['invalid selector', '['],
    ['iframe', ['iframe', 'html']],
    ['shadow', ['host >>> html']],
    ['nested shadow', [['host', 'html']]],
    ['nonstandard filter', 'html:first'],
  ])('keeps the patch without a location when the target is %s', (_, target) => {
    const { repair } = propose('<html><body>Hi</body></html>', 'html-has-lang', target);
    expect(repair.patch.after).toContain('lang=');
    expect(repair.patch).not.toHaveProperty('sourceLocation');
  });

  it('does not infer a location for a parser-created html element', () => {
    const { repair } = propose('<p>Hi</p>', 'html-has-lang', 'html');
    expect(repair.patch).not.toHaveProperty('sourceLocation');
  });

  it('leaves ambiguous image repairs manual', () => {
    const { repair } = propose('<img><img>', 'image-alt', 'img');
    expect(repair).toMatchObject({ strategy: 'manual', patch: null });
  });

  it('does not suggest an HTML tag for a CSS patch', () => {
    const source = '<p style="color:#aaa">Hi</p>';
    const evidence = { fgColor: '#aaaaaa', bgColor: '#ffffff', expectedContrastRatio: 4.5 };
    const { repair } = propose(source, 'color-contrast', 'p', {}, { evidence });
    expect(repair.patch.kind).toBe('css');
    expect(repair.patch).not.toHaveProperty('sourceLocation');
  });

  it('requires a known input hash even when the byte length matches', () => {
    const { repair } = propose('<img>', 'image-alt', 'img', { inputHash: undefined });
    expect(repair.patch).not.toHaveProperty('sourceLocation');
  });
});
