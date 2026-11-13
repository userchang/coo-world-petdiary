import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { loadTs } from './load-ts.mjs';

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const recentMod = await loadTs(here('../src/panels/recent.ts'), 'recent');

async function loadPanelBundle() {
  const buildRoot = join(repoRoot, '.p4-build');
  await mkdir(buildRoot, { recursive: true });
  const dir = await mkdtemp(join(buildRoot, 'panel-test-'));
  const outfile = join(dir, 'diary-panel.mjs');
  try {
    await build({
      entryPoints: [here('../src/panels/diary.ts')],
      outfile,
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node22',
      loader: { '.css': 'empty' },
      logLevel: 'silent',
      sourcemap: false,
    });
    const mod = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
    return mod.default;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function makeMockNode(tag, cls = '', text = '') {
  const classes = new Set(String(cls || '').split(/\s+/).filter(Boolean));
  const node = {
    tagName: tag.toUpperCase(),
    className: cls || '',
    textContent: text ?? '',
    dataset: {},
    children: [],
    classList: {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      toggle: (name, force) => {
        if (force === undefined) {
          if (classes.has(name)) classes.delete(name);
          else classes.add(name);
        } else if (force) classes.add(name);
        else classes.delete(name);
      },
      contains: (name) => classes.has(name),
    },
    get lastElementChild() {
      return node.children[node.children.length - 1] ?? null;
    },
    append(...items) {
      for (const item of items) {
        if (item !== undefined && item !== null) node.children.push(item);
      }
    },
    replaceChildren(...items) {
      node.children.length = 0;
      node.append(...items);
    },
    querySelectorAll(selector) {
      const out = [];
      const attrMatch = /^\[data-entry-id\]$/.test(selector);
      function walk(curr) {
        for (const child of curr.children || []) {
          if (attrMatch && child.dataset?.entryId !== undefined) out.push(child);
          walk(child);
        }
      }
      walk(node);
      return out;
    },
  };
  return node;
}

function makeMockContext(state) {
  const root = makeMockNode('div');
  const toasts = [];
  const ctx = {
    language: 'zh',
    root,
    ui: {
      h: (tag, cls, value) => makeMockNode(tag, cls, value),
      button: (label) => makeMockNode('button', '', label),
      msgline: () => makeMockNode('div', 'pd-msg', ''),
      toast: (msg, kind) => toasts.push({ msg, kind }),
    },
    async invoke(method) {
      if (method === 'state') return state;
      return { ok: true };
    },
    stream() {
      return { close() {} };
    },
    own() {},
  };
  return { ctx, root, toasts };
}

function findRecentSection(root) {
  const panelNode = root.children[0];
  // root -> [head, stats, integritySection, entriesSection, auditSection, msg]
  return panelNode.children[3];
}

function collectCards(node) {
  const cards = [];
  function walk(curr) {
    for (const child of curr.children || []) {
      if (child.tagName === 'ARTICLE' && child.className.includes('pd-card')) {
        cards.push(child);
      }
      walk(child);
    }
  }
  walk(node);
  return cards;
}

function makeEntries(count, shelf) {
  return Array.from({ length: count }, (_, idx) => {
    const n = idx + 1;
    return {
      id: `${shelf}#${n}`,
      book: shelf === 'private' ? 'private' : 'daily',
      book_title: shelf === 'private' ? 'private' : 'daily',
      date: '2026-10-22',
      time: `10:${String(n).padStart(2, '0')}`,
      title: `${shelf}-title-${n}`,
      kind: '日常',
      shelf,
      body: `body ${n}`,
    };
  });
}

test('selectRecentEntries caps public at 6 and private at 2 even when private > 8', () => {
  const entries = [...makeEntries(10, 'public'), ...makeEntries(12, 'private')];
  const { publicEntries, privateEntries } = recentMod.selectRecentEntries(entries);

  assert.equal(recentMod.PUBLIC_RECENT_LIMIT, 6);
  assert.equal(recentMod.PRIVATE_RECENT_LIMIT, 2);
  assert.deepEqual(
    publicEntries.map((e) => e.id),
    ['public#10', 'public#9', 'public#8', 'public#7', 'public#6', 'public#5'],
  );
  assert.deepEqual(
    privateEntries.map((e) => e.id),
    ['private#12', 'private#11'],
  );
});

test('selectRecentEntries keeps all available public entries when public <= 6 and private > 8', () => {
  const entries = [...makeEntries(3, 'public'), ...makeEntries(10, 'private')];
  const { publicEntries, privateEntries } = recentMod.selectRecentEntries(entries);

  assert.deepEqual(publicEntries.map((e) => e.id), ['public#3', 'public#2', 'public#1']);
  assert.deepEqual(privateEntries.map((e) => e.id), ['private#10', 'private#9']);
});

test('selectRecentEntries treats missing shelf as public and backfills flagged entries without duplicates', () => {
  const legacyPublic = Array.from({ length: 8 }, (_, idx) => ({
    id: `legacy#${idx + 1}`,
    title: `legacy ${idx + 1}`,
  }));
  const priv = makeEntries(5, 'private');
  const entries = [...legacyPublic, ...priv];

  const { publicEntries, privateEntries } = recentMod.selectRecentEntries(
    entries,
    ['legacy#1', 'legacy#8', 'private#2', 'private#5', 'missing#99'],
  );

  assert.deepEqual(
    publicEntries.map((e) => e.id),
    ['legacy#8', 'legacy#7', 'legacy#6', 'legacy#5', 'legacy#4', 'legacy#3', 'legacy#1'],
  );
  assert.deepEqual(
    privateEntries.map((e) => e.id),
    ['private#5', 'private#4', 'private#2'],
  );
});

test('diary panel renders max 6 public and max 2 private entries when private > 8', async () => {
  const bundle = await loadPanelBundle();
  const entries = [...makeEntries(9, 'public'), ...makeEntries(10, 'private')];
  const { ctx, root } = makeMockContext({
    ok: true,
    library: { name: '测试库', mode: 'dual' },
    counts: { total: entries.length, private: 10, shelf_public: 9 },
    entries,
    integrity: { status: 'ok', total: entries.length, ids: [], changed_ids: [], missing_ids: [], issues: [], checked_at: 1 },
    audit: { total: 0, read: 0, edit: 0, build: 0, recent: [] },
    progress: { last_write: '刚刚' },
  });

  await bundle.panels.diary.mount(ctx);

  const entriesSection = findRecentSection(root);
  const entriesList = entriesSection.children[1];
  // dual mode: [<h3>公开本</h3>, pubWrap, <h3>私密本</h3>, privWrap]
  assert.equal(entriesList.children.length, 4);
  assert.equal(entriesList.children[0].textContent, '公开本');
  assert.equal(entriesList.children[2].textContent, '私密本');

  const pubCards = collectCards(entriesList.children[1]);
  const privCards = collectCards(entriesList.children[3]);
  assert.deepEqual(
    pubCards.map((c) => c.dataset.entryId),
    ['public#9', 'public#8', 'public#7', 'public#6', 'public#5', 'public#4'],
  );
  assert.deepEqual(
    privCards.map((c) => c.dataset.entryId),
    ['private#10', 'private#9'],
  );
});

test('diary panel handles single mode (6 max) and dual mode with empty public or empty all', async () => {
  const bundle = await loadPanelBundle();

  // single mode with 8 public entries -> 6 cards, no book headings
  {
    const entries = makeEntries(8, 'public');
    const { ctx, root } = makeMockContext({
      ok: true,
      library: { name: '单本库', mode: 'single' },
      counts: { total: 8, private: 0, shelf_public: 8 },
      entries,
      audit: { total: 0, recent: [] },
    });
    await bundle.panels.diary.mount(ctx);
    const entriesList = findRecentSection(root).children[1];
    assert.equal(entriesList.children.length, 1);
    assert.deepEqual(
      collectCards(entriesList).map((c) => c.dataset.entryId),
      ['public#8', 'public#7', 'public#6', 'public#5', 'public#4', 'public#3'],
    );
  }

  // dual mode with 0 public + 10 private -> 公开本 shows empty placeholder, 私密本 shows 2 cards
  {
    const entries = makeEntries(10, 'private');
    const { ctx, root } = makeMockContext({
      ok: true,
      library: { name: '双本库', mode: 'dual' },
      counts: { total: 10, private: 10, shelf_public: 0 },
      entries,
      audit: { total: 0, recent: [] },
    });
    await bundle.panels.diary.mount(ctx);
    const entriesList = findRecentSection(root).children[1];
    assert.equal(entriesList.children.length, 4);
    assert.equal(entriesList.children[1].children[0].textContent, '还没有条目。');
    assert.deepEqual(
      collectCards(entriesList.children[3]).map((c) => c.dataset.entryId),
      ['private#10', 'private#9'],
    );
  }

  // dual mode with 0 entries total -> single empty placeholder
  {
    const { ctx, root } = makeMockContext({
      ok: true,
      library: { name: '空库', mode: 'dual' },
      counts: { total: 0, private: 0, shelf_public: 0 },
      entries: [],
      audit: { total: 0, recent: [] },
    });
    await bundle.panels.diary.mount(ctx);
    const entriesList = findRecentSection(root).children[1];
    assert.equal(entriesList.children.length, 1);
    assert.equal(entriesList.children[0].textContent, '还没有条目。');
  }

  // integrity mismatch backfills older public and private entries so 查看 can find them
  {
    const entries = [...makeEntries(8, 'public'), ...makeEntries(5, 'private')];
    const { ctx, root } = makeMockContext({
      ok: true,
      library: { name: '校验库', mode: 'dual' },
      counts: { total: 13, private: 5, shelf_public: 8 },
      entries,
      integrity: {
        status: 'mismatch',
        total: 13,
        ids: ['public#1', 'private#1'],
        changed_ids: ['public#1', 'private#1'],
        missing_ids: [],
        issues: ['⚠ public#1 被外部修改（哈希不匹配）', '⚠ private#1 被外部修改（哈希不匹配）'],
        checked_at: 1,
      },
      audit: { total: 0, recent: [] },
    });
    await bundle.panels.diary.mount(ctx);
    const entriesList = findRecentSection(root).children[1];
    assert.deepEqual(
      collectCards(entriesList.children[1]).map((c) => c.dataset.entryId),
      ['public#8', 'public#7', 'public#6', 'public#5', 'public#4', 'public#3', 'public#1'],
    );
    assert.deepEqual(
      collectCards(entriesList.children[3]).map((c) => c.dataset.entryId),
      ['private#5', 'private#4', 'private#1'],
    );
  }
});

test('end-to-end with python admin.py state: >8 private entries still leaves 6 public and 2 private in panel', async (t) => {
  let py = null;
  for (const cand of ['python3', 'python']) {
    try {
      execFileSync(cand, ['--version'], { stdio: 'pipe' });
      py = cand;
      break;
    } catch {
      // try next
    }
  }
  if (!py) {
    t.skip('需要 python3 / python');
    return;
  }

  const adminPy = join(repoRoot, 'runtime', 'diary', 'admin.py');
  const root = await mkdtemp(join(tmpdir(), 'petdiary-panel-e2e-'));
  try {
    execFileSync(py, ['-B', adminPy, 'init', '--root', root, '--name', '端到端'], { stdio: 'pipe' });
    for (let i = 1; i <= 8; i += 1) {
      execFileSync(
        py,
        [
          '-B', adminPy, 'append', '--root', root, '--book', 'daily',
          '--date', '2026-10-22', '--time', `09:${String(i).padStart(2, '0')}`,
          '--title', `公开${i}`, '--body', `公开正文${i}`, '--json',
        ],
        { stdio: 'pipe' },
      );
    }
    for (let i = 1; i <= 10; i += 1) {
      execFileSync(
        py,
        [
          '-B', adminPy, 'append', '--root', root, '--book', 'daily', '--private',
          '--date', '2026-10-22', '--time', `20:${String(i).padStart(2, '0')}`,
          '--title', `私密${i}`, '--body', `私密正文${i}`, '--json',
        ],
        { stdio: 'pipe' },
      );
    }
    for (let i = 1; i <= 2; i += 1) {
      execFileSync(
        py,
        [
          '-B', adminPy, 'append', '--root', root, '--book', 'daily',
          '--date', '2026-10-23', '--time', `11:${String(i).padStart(2, '0')}`,
          '--title', `双本公开${i}`, '--body', `双本公开正文${i}`, '--json',
        ],
        { stdio: 'pipe' },
      );
    }
    const raw = execFileSync(py, ['-B', adminPy, 'state', '--root', root, '--json'], { encoding: 'utf8' });
    const parsed = JSON.parse(raw.trim());
    assert.equal(parsed.ok, true);

    const bundle = await loadPanelBundle();
    const { ctx, root: panelRoot } = makeMockContext({
      ...parsed.state,
      ok: true,
      configured: true,
    });
    await bundle.panels.diary.mount(ctx);

    const entriesList = findRecentSection(panelRoot).children[1];
    const pubCards = collectCards(entriesList.children[1]);
    const privCards = collectCards(entriesList.children[3]);
    assert.equal(pubCards.length, 6);
    assert.equal(privCards.length, 2);
    assert.deepEqual(
      pubCards.map((c) => c.dataset.entryId),
      [
        'public/2026-10-23-daily#2',
        'public/2026-10-23-daily#1',
        '2026-10-22-daily#8',
        '2026-10-22-daily#7',
        '2026-10-22-daily#6',
        '2026-10-22-daily#5',
      ],
    );
    assert.deepEqual(
      privCards.map((c) => c.dataset.entryId),
      [
        'private/2026-10-22-daily#10',
        'private/2026-10-22-daily#9',
      ],
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
