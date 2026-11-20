import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

function extractRuleBody(css, ...selectors) {
  for (const selector of selectors) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`));
    if (match) return match[1];
  }
  assert.fail(`missing CSS rule for ${selectors.join(' / ')}`);
}

test('panel CSS defines light-green palette by default and dark palette under :root[data-color-mode="dark"]', async () => {
  for (const relPath of ['src/panels/diary.css', 'dist/webui.css']) {
    const css = await readFile(new URL(`../${relPath}`, import.meta.url), 'utf8');

    const lightPanel = extractRuleBody(css, '.pd-panel');
    assert.match(lightPanel, /--pd-card:\s*#f6fbf8/i, `${relPath} light .pd-panel must define light-green --pd-card`);
    assert.match(lightPanel, /--pd-text:\s*#163024/i, `${relPath} light .pd-panel must define dark-green --pd-text`);
    assert.match(lightPanel, /--pd-accent:\s*#00a870/i, `${relPath} light .pd-panel must define mint --pd-accent`);

    const darkPanel = extractRuleBody(
      css,
      ':root[data-color-mode="dark"] .pd-panel',
      ':root[data-color-mode=dark] .pd-panel',
    );
    assert.match(darkPanel, /--pd-card:\s*#1a202c/i, `${relPath} dark .pd-panel must keep dark --pd-card`);
    assert.match(darkPanel, /--pd-text:\s*#e8ebf2/i, `${relPath} dark .pd-panel must keep light --pd-text`);

    const statBody = extractRuleBody(css, '.pd-stat');
    assert.match(statBody, /background:\s*var\(--pd-card\)/, `${relPath} .pd-stat must use var(--pd-card)`);
    assert.doesNotMatch(statBody, /rgba\(\s*255\s*,\s*255\s*,\s*255\s*,/, `${relPath} .pd-stat must not use transparent white background`);
  }
});
