# Contributing to AccessFix

A useful first contribution is a small HTML example that reproduces a missed issue or a false positive. Use fictional content and remove private URLs, credentials and personal data.

## Report an issue

1. Start from the [local setup](README.md#quick-start) with AI disabled.
2. Paste the smallest snippet that reproduces the behavior. Include the browser, Node version, reported rule and expected result.
3. If the problem involves a repair, include both HTML versions and the rescan result. Explain what still fails for a keyboard or screen reader user.

## Submit a change

Start from the default branch. Add a failing fixture and a passing counterpart. For example, test an input both with and without an associated label. Avoid guessing a label from unrelated text.

Run `npm run test:unit -w backend` and `npm run test:browser -w backend` after installing Chromium. Run `npm run lint` and `npm run build` for UI changes. In your pull request, list the checks you ran and any manual verification still needed.