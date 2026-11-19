import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

function extractRuleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  assert.ok(match, `missing CSS rule for ${selector}`);
  return match[1];
}

test('stat cards use opaque --pd-card background in both source and built CSS', async () => {
  for (const relPath of ['src/panels/diary.css', 'dist/webui.css']) {
    const css = await readFile(new URL(`../${relPath}`, import.meta.url), 'utf8');
    const statBody = extractRuleBody(css, '.pd-stat');
    assert.match(statBody, /background:\s*var\(--pd-card\)/, `${relPath} .pd-stat must use var(--pd-card)`);
    assert.doesNotMatch(statBody, /rgba\(\s*255\s*,\s*255\s*,\s*255\s*,/, `${relPath} .pd-stat must not use transparent white background`);
  }
});
