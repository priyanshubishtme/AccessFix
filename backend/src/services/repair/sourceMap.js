import { htmlInputHash } from '../../utils/hash.js';

/** Check once per batch. Bytes precede NUL stripping, the hash precedes scanner rewrites. */
export function createSourceMapper(ctx) {
  const { scan, source } = ctx ?? {};
  if (
    scan?.input?.type !== 'html' ||
    typeof source !== 'string' ||
    scan.input.bytes !== Buffer.byteLength(source, 'utf8') ||
    scan.inputHash !== htmlInputHash(source) ||
    typeof ctx.locate !== 'function'
  ) {
    return () => null;
  }
  return (patch, mark) => openingTagLocation(patch, ctx, mark);
}

/** Single-patch adapter. Batch callers can reuse the verified mapper. */
export function mapPatchToSource(patch, { ctx, mark } = {}) {
  return createSourceMapper(ctx)(patch, mark);
}

/**
 * Suggest the opening tag of the fixer's target in the submitted HTML.
 * index.html is the virtual filename used by unifiedDiff.
 */
function openingTagLocation(patch, ctx, mark) {
  if (!mark) return null;
  if (!['attribute', 'element', 'document'].includes(patch?.kind)) return null;
  const { target } = patch;
  if (!Array.isArray(target) || target.length !== 1) return null;
  const [selector] = target;
  // Exclude shadow paths, markup, selector lists and nonstandard positional filters.
  if (
    typeof selector !== 'string' ||
    !selector.trim() ||
    />>>|[<,]|:(?!(?:nth-(?:child|of-type)\(\d+\)|first-child\b|last-child\b))/.test(selector)
  ) {
    return null;
  }

  // Some document fixers bypass locate(). Require the same unique element here.
  const { el, implicit } = ctx.locate(target);
  if (implicit || el !== mark) return null;
  const tag = el.sourceCodeLocation?.startTag;
  const line = tag?.startLine;
  const column = tag?.startCol;
  if (!Number.isSafeInteger(line) || line < 1 || !Number.isSafeInteger(column) || column < 1) {
    return null;
  }
  return { source: 'submitted-html', file: 'index.html', line, column };
}
