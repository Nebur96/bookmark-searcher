import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeChrome } from './fake-chrome.js';
import {
  loadBookmarks, rank, matchedOffsets, openUrl, prunePins, pruneUsage, mostUsed, recordOpen, getUsage, listTemplates,
  parseValues, foldChromeOpens, clearUsage,
} from '../search.js';

// Loads bookmarks into the fake tree and returns the titles rank puts first for query.
async function search(tree, query, usage = {}) {
  installFakeChrome({ tree });
  return rank(await loadBookmarks(), usage, query).map((b) => b.title);
}

const bookmark = (title, url = `https://example.com/${encodeURIComponent(title)}`) => ({ title, url });

describe('rank', () => {
  test('"pu1" finds "PROD US-01 Dashboard" first', async () => {
    const titles = await search({
      'Bookmarks Bar': [
        bookmark('Pull requests'),
        bookmark('Public holidays 2021'),
        bookmark('PROD US-01 Dashboard'),
        bookmark('Puppet runbook'),
      ],
    }, 'pu1');
    assert.equal(titles[0], 'PROD US-01 Dashboard');
  });

  test('"gh" ranks "GitHub" above "Grafana Health"', async () => {
    const titles = await search({
      'Bookmarks Bar': [
        bookmark('Grafana Health', 'https://grafana.example.com/health'),
        bookmark('GitHub', 'https://github.com/'),
      ],
    }, 'gh');
    assert.ok(titles.indexOf('GitHub') < titles.indexOf('Grafana Health'), titles.join(', '));
  });

  test('"work" ranks a title match above a folder match', async () => {
    const titles = await search({
      'Bookmarks Bar': [
        { title: 'Work', children: [bookmark('Jira board')] },
        bookmark('Work log'),
      ],
    }, 'work');
    assert.deepEqual(titles, ['Work log', 'Jira board']);
  });

  test('"log" ranks a match at the start of a word above one inside a word', async () => {
    const titles = await search({ 'Bookmarks Bar': [bookmark('Blog'), bookmark('Login page')] }, 'log');
    assert.deepEqual(titles, ['Login page', 'Blog']);
  });

  test('"github" finds a bookmark by its site address', async () => {
    const titles = await search({
      'Bookmarks Bar': [
        bookmark('Code reviews', 'https://github.com/pulls'),
        bookmark('Team calendar', 'https://calendar.example.com/'),
      ],
    }, 'github');
    assert.deepEqual(titles, ['Code reviews']);
  });

  test('more opens break a tie between equal matches', async () => {
    const now = Date.now();
    installFakeChrome({ tree: { 'Bookmarks Bar': [bookmark('Docs A'), bookmark('Docs B')] } });
    const bookmarks = await loadBookmarks();
    const usage = { [bookmarks[1].url]: { score: 5, last: now } };
    assert.deepEqual(rank(bookmarks, usage, 'docs', now).map((b) => b.title), ['Docs B', 'Docs A']);
  });

  test('an empty query lists only used bookmarks, most used first', async () => {
    const now = Date.now();
    installFakeChrome({ tree: { 'Bookmarks Bar': [bookmark('A'), bookmark('B'), bookmark('C')] } });
    const [a, b] = await loadBookmarks();
    const usage = { [a.url]: { score: 1, last: now }, [b.url]: { score: 3, last: now } };
    assert.deepEqual(rank([a, b], usage, '', now).map((x) => x.title), ['B', 'A']);
  });
});

describe('non-Latin titles and accents', () => {
  const tree = {
    'Bookmarks Bar': [
      bookmark('Новости дня'),
      bookmark('ガイドブック'),
      bookmark('Λογαριασμός τράπεζας'),
      bookmark('Café São Paulo'),
      bookmark('Unrelated'),
    ],
  };

  test('Cyrillic', async () => {
    assert.equal((await search(tree, 'новости'))[0], 'Новости дня');
  });

  test('Japanese, including letters with dakuten', async () => {
    assert.equal((await search(tree, 'ガイド'))[0], 'ガイドブック');
  });

  test('Greek, with or without final sigma and accents', async () => {
    assert.equal((await search(tree, 'λογαριασμός'))[0], 'Λογαριασμός τράπεζας');
    assert.equal((await search(tree, 'λογαριασμοσ'))[0], 'Λογαριασμός τράπεζας');
    assert.equal((await search(tree, 'τραπεζα'))[0], 'Λογαριασμός τράπεζας');
  });

  test('"cafe sao" finds "Café São Paulo"', async () => {
    assert.deepEqual(await search(tree, 'cafe sao'), ['Café São Paulo']);
  });
});

test('an untitled bookmark with a 500k-character data: URL does not break search', async () => {
  const url = 'data:text/plain,' + 'x'.repeat(500_000);
  installFakeChrome({ tree: { 'Bookmarks Bar': [{ title: '', url }, bookmark('Data warehouse')] } });
  const bookmarks = await loadBookmarks();
  const titles = rank(bookmarks, {}, 'data').map((b) => b.title);
  assert.equal(titles.length, 2);
  assert.equal(titles[0], 'Data warehouse');
  const untitled = bookmarks.find((b) => b.url === url);
  assert.deepEqual([...matchedOffsets(untitled, 'data')[1]].sort(), [0, 1, 2, 3]);
});

describe('matchedOffsets', () => {
  // [folder, title, site] offsets as sorted arrays, for comparing.
  const offsets = (b, query) => matchedOffsets(b, query).map((set) => [...set].sort((x, y) => x - y));

  async function load(title, url, folder) {
    const item = bookmark(title, url);
    installFakeChrome({ tree: { 'Bookmarks Bar': folder ? [{ title: folder, children: [item] }] : [item] } });
    return (await loadBookmarks())[0];
  }

  test('highlights word starts in the title', async () => {
    assert.deepEqual(offsets(await load('PROD US-01 Dashboard'), 'pu1'), [[], [0, 5, 9], []]);
    assert.deepEqual(offsets(await load('GitHub', 'https://github.com/'), 'gh'), [[], [0, 3], []]);
  });

  test('highlights the folder and the site', async () => {
    assert.deepEqual(offsets(await load('Jira board', 'https://x.com/', 'Work'), 'work'), [[0, 1, 2, 3], [], []]);
    assert.deepEqual(offsets(await load('Code reviews', 'https://www.github.com/pulls'), 'github'),
      [[], [], [0, 1, 2, 3, 4, 5]]);
  });

  test('offsets point into the original text, past accents and separators', async () => {
    assert.deepEqual(offsets(await load('Café São Paulo'), 'cafe sao'), [[], [0, 1, 2, 3, 5, 6, 7], []]);
  });

  test('letters outside the BMP such as 𝒳', async () => {
    // 𝒳 takes two UTF-16 units, so "b" is at offset 5, not 4.
    assert.deepEqual(offsets(await load('a 𝒳 b'), '𝒳b'), [[], [2, 5], []]);
  });

  test('no highlights for a token that does not match', async () => {
    assert.deepEqual(offsets(await load('GitHub'), 'zzz'), [[], [], []]);
  });
});

describe('openUrl', () => {
  const URL = 'https://example.com/page';

  test('with switching on, prefers a tab in the focused window', async () => {
    const { calls } = installFakeChrome({
      windows: [{ id: 1, focused: false, incognito: false }, { id: 2, focused: true, incognito: false }],
      tabs: [
        { id: 10, windowId: 1, url: URL, lastAccessed: 200, incognito: false },
        { id: 20, windowId: 2, url: URL, lastAccessed: 100, incognito: false },
      ],
    });
    await openUrl(URL, 'newForegroundTab', { switchToOpen: true });
    assert.deepEqual(calls.filter(([c]) => c !== 'storage.set'), [['tabs.update', 20, { active: true }]]);
  });

  test('with switching on, uses the most recently used tab and focuses its window', async () => {
    const { calls } = installFakeChrome({
      windows: [{ id: 1, focused: true, incognito: false }, { id: 2, focused: false, incognito: false }],
      tabs: [
        { id: 20, windowId: 2, url: URL, lastAccessed: 100, incognito: false },
        { id: 21, windowId: 2, url: URL, lastAccessed: 300, incognito: false },
      ],
    });
    await openUrl(URL, 'newForegroundTab', { switchToOpen: true });
    assert.deepEqual(calls.filter(([c]) => c !== 'storage.set'), [
      ['tabs.update', 21, { active: true }],
      ['windows.update', 2, { focused: true }],
    ]);
  });

  test('ignores #fragment and trailing-slash differences', async () => {
    for (const tabUrl of [URL + '#section', URL + '/', URL + '/#top']) {
      const { calls } = installFakeChrome({ tabs: [{ id: 5, windowId: 1, url: tabUrl, incognito: false }] });
      await openUrl(URL, 'newForegroundTab', { switchToOpen: true });
      assert.deepEqual(calls.filter(([c]) => c !== 'storage.set'), [['tabs.update', 5, { active: true }]], tabUrl);
    }
  });

  test('finds a tab that is still loading', async () => {
    const { calls } = installFakeChrome({
      tabs: [{ id: 5, windowId: 1, url: '', pendingUrl: URL, incognito: false }],
    });
    await openUrl(URL, 'newForegroundTab', { switchToOpen: true });
    assert.deepEqual(calls.filter(([c]) => c !== 'storage.set'), [['tabs.update', 5, { active: true }]]);
  });

  test('does not switch between private and normal windows', async () => {
    const { calls } = installFakeChrome({
      windows: [{ id: 1, focused: true, incognito: false }, { id: 2, focused: false, incognito: true }],
      tabs: [{ id: 5, windowId: 2, url: URL, incognito: true }],
    });
    await openUrl(URL, 'newForegroundTab', { switchToOpen: true });
    assert.deepEqual(calls.filter(([c]) => c !== 'storage.set'), [['tabs.create', { url: URL, active: true }]]);

    const fromPrivate = installFakeChrome({
      windows: [{ id: 1, focused: false, incognito: false }, { id: 2, focused: true, incognito: true }],
      tabs: [{ id: 5, windowId: 1, url: URL, incognito: false }],
    });
    await openUrl(URL, 'newForegroundTab', { switchToOpen: true });
    assert.deepEqual(fromPrivate.calls.filter(([c]) => c !== 'storage.set'), [['tabs.create', { url: URL, active: true }]]);
  });

  test('with switching off, opens a new tab even if one is open', async () => {
    const { calls } = installFakeChrome({ tabs: [{ id: 5, windowId: 1, url: URL, incognito: false }] });
    await openUrl(URL);
    assert.deepEqual(calls.filter(([c]) => c !== 'storage.set'), [['tabs.create', { url: URL, active: true }]]);
  });

  test('new window, background tab and current tab', async () => {
    let fake = installFakeChrome();
    await openUrl(URL, 'newWindow');
    assert.deepEqual(fake.calls.filter(([c]) => c !== 'storage.set'), [['windows.create', { url: URL, focused: true }]]);

    fake = installFakeChrome();
    await openUrl(URL, 'newBackgroundTab');
    assert.deepEqual(fake.calls.filter(([c]) => c !== 'storage.set'), [['tabs.create', { url: URL, active: false }]]);

    fake = installFakeChrome({ tabs: [{ id: 7, windowId: 1, url: 'https://other.example/', active: true, incognito: false }] });
    await openUrl(URL, 'currentTab');
    assert.deepEqual(fake.calls.filter(([c]) => c !== 'storage.set'), [['tabs.update', 7, { url: URL }]]);
  });

  test('records the open', async () => {
    const { storage } = installFakeChrome();
    await openUrl(URL);
    await openUrl(URL);
    assert.ok(storage.usage[URL].score > 1.99 && storage.usage[URL].score <= 2);
  });
});

describe('prunePins and pruneUsage', () => {
  const live = [{ url: 'https://a.example/' }, { url: 'https://b.example/' }];
  const stale = 'https://gone.example/';

  test('prunePins drops pins that are no longer bookmarked, keeping their order', async () => {
    const { storage } = installFakeChrome({ storage: { pins: ['https://b.example/', stale, 'https://a.example/'] } });
    assert.deepEqual(await prunePins(live), ['https://b.example/', 'https://a.example/']);
    assert.deepEqual(storage.pins, ['https://b.example/', 'https://a.example/']);
  });

  test('prunePins does not write when nothing changed', async () => {
    const { calls } = installFakeChrome({ storage: { pins: ['https://a.example/'] } });
    assert.deepEqual(await prunePins(live), ['https://a.example/']);
    assert.deepEqual(calls, []);
  });

  test('pruneUsage drops history for URLs that are no longer bookmarked', async () => {
    const entry = { score: 1, last: 0 };
    const { storage } = installFakeChrome({ storage: { usage: { 'https://a.example/': entry, [stale]: entry } } });
    assert.deepEqual(await pruneUsage(live), { 'https://a.example/': entry });
    assert.deepEqual(storage.usage, { 'https://a.example/': entry });
  });

  test('pruneUsage does not write when nothing changed', async () => {
    const { calls } = installFakeChrome({ storage: { usage: { 'https://a.example/': { score: 1, last: 0 } } } });
    await pruneUsage(live);
    assert.deepEqual(calls, []);
  });
});

describe('value lists', () => {
  const GRAFANA = 'https://grafana.example.com/d/abc?var-cluster=%s';
  const filled = (value) => `https://grafana.example.com/d/abc?var-cluster=${value}`;
  const regions = { id: 'r1', name: 'Regions', values: ['us-01', 'eu-01', 'ap-01'] };

  // Grafana with the Regions list, plus an ordinary bookmark.
  function install({ lists = [regions], assigned = { [GRAFANA]: 'r1' }, storage = {}, tree } = {}) {
    return installFakeChrome({
      tree: tree ?? { 'Bookmarks Bar': [bookmark('Grafana', GRAFANA), bookmark('Docs', 'https://docs.example.com/')] },
      sync: { valueLists: lists, valueListFor: assigned },
      storage,
    });
  }

  test('loadBookmarks expands an assigned template into one entry per value, in list order', async () => {
    install();
    const bookmarks = await loadBookmarks();
    assert.deepEqual(bookmarks.map((b) => [b.title, b.url]), [
      ['Grafana · us-01', filled('us-01')],
      ['Grafana · eu-01', filled('eu-01')],
      ['Grafana · ap-01', filled('ap-01')],
      ['Docs', 'https://docs.example.com/'],
    ]);
    assert.equal(bookmarks[1].template, GRAFANA);
    assert.equal(bookmarks[1].value, 'eu-01');
    assert.equal(bookmarks[1].host, 'grafana.example.com');
  });

  test('every %s gets the value, unencoded', async () => {
    install({
      tree: { 'Bookmarks Bar': [bookmark('Logs', 'https://logs.example.com/%s/search?c=%s')] },
      assigned: { 'https://logs.example.com/%s/search?c=%s': 'r1' },
      lists: [{ id: 'r1', name: 'Teams', values: ['eu-01', 'team/a'] }],
    });
    assert.deepEqual((await loadBookmarks()).map((b) => b.url), [
      'https://logs.example.com/eu-01/search?c=eu-01',
      'https://logs.example.com/team/a/search?c=team/a',
    ]);
  });

  test('a %s stored escaped as %25s counts as the placeholder', async () => {
    const url = 'https://example.com/?q=%25s';
    install({ tree: { 'Bookmarks Bar': [bookmark('Q', url)] }, assigned: { [url]: 'r1' } });
    assert.deepEqual((await loadBookmarks()).map((b) => b.url),
      ['https://example.com/?q=us-01', 'https://example.com/?q=eu-01', 'https://example.com/?q=ap-01']);
  });

  test('a template with no list, a deleted list or an empty list stays one entry with the raw URL', async () => {
    for (const setup of [
      { assigned: {} },
      { lists: [] },
      { lists: [{ ...regions, values: [] }] },
    ]) {
      install(setup);
      const bookmarks = await loadBookmarks();
      assert.deepEqual(bookmarks.map((b) => [b.title, b.url]),
        [['Grafana', GRAFANA], ['Docs', 'https://docs.example.com/']], JSON.stringify(setup));
      assert.equal(bookmarks[0].template, undefined);
    }
  });

  test('rank: "graf" returns all three in list order, "graf eu" puts eu-01 first', async () => {
    install();
    const bookmarks = await loadBookmarks();
    assert.deepEqual(rank(bookmarks, {}, 'graf').map((b) => b.title),
      ['Grafana · us-01', 'Grafana · eu-01', 'Grafana · ap-01']);
    assert.equal(rank(bookmarks, {}, 'graf eu')[0].title, 'Grafana · eu-01');
  });

  test('recordOpen on the eu-01 URL boosts only that row, and mostUsed lists only opened values', async () => {
    const now = Date.now();
    install();
    const bookmarks = await loadBookmarks();
    for (let i = 0; i < 3; i++) await recordOpen(filled('eu-01'), now);
    const usage = await getUsage();
    assert.deepEqual(rank(bookmarks, usage, 'graf', now).map((b) => b.title),
      ['Grafana · eu-01', 'Grafana · us-01', 'Grafana · ap-01']);
    assert.deepEqual(mostUsed(bookmarks, usage, [], 10, now).map((b) => b.title), ['Grafana · eu-01']);
    assert.deepEqual(mostUsed(bookmarks, usage, [filled('ap-01')], 10, now).map((b) => b.title),
      ['Grafana · ap-01', 'Grafana · eu-01']);
  });

  test('pruneUsage and prunePins drop a removed value and keep the others', async () => {
    const entry = { score: 1, last: 0 };
    const { storage } = install({
      lists: [{ ...regions, values: ['us-01', 'eu-01'] }], // ap-01 removed
      storage: {
        usage: { [filled('eu-01')]: entry, [filled('ap-01')]: entry },
        pins: [filled('ap-01'), filled('us-01')],
      },
    });
    const bookmarks = await loadBookmarks();
    await pruneUsage(bookmarks);
    await prunePins(bookmarks);
    assert.deepEqual(storage.usage, { [filled('eu-01')]: entry });
    assert.deepEqual(storage.pins, [filled('us-01')]);
  });

  test('listTemplates finds every %s bookmark, outside the search scope too', async () => {
    install({
      tree: {
        'Bookmarks Bar': [bookmark('Grafana', GRAFANA), bookmark('Docs', 'https://docs.example.com/')],
        'Other Bookmarks': [{ title: 'Work', children: [bookmark('Jira', 'https://jira.example.com/browse/%s')] },
          bookmark('Run', 'javascript:alert("%s")')],
      },
    });
    assert.deepEqual(await listTemplates(), [
      { title: 'Grafana', url: GRAFANA, folder: '' },
      { title: 'Jira', url: 'https://jira.example.com/browse/%s', folder: 'Work' },
    ]);
  });

  test('parseValues trims, and drops blank lines and repeats', () => {
    assert.deepEqual(parseValues(' us-01\n\neu-01 \nus-01\n'), ['us-01', 'eu-01']);
  });
});

describe('foldChromeOpens', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2026, 11, 28, 12);
  const JIRA = 'https://jira.example.com/';
  const WIKI = 'https://wiki.example.com/';
  const HALF_LIFE = 14 * DAY;

  async function setup({ tree, storage } = {}) {
    const fake = installFakeChrome({ tree, storage });
    return { fake, bookmarks: await loadBookmarks() };
  }

  test('adds one open at lastUsed for an unseen bookmark, and mostUsed lists them', async () => {
    const { fake, bookmarks } = await setup({
      tree: { 'Bookmarks Bar': [
        bookmark('Wiki', WIKI), bookmark('Docs'), bookmark('Jira', JIRA),
      ].map((b) => ({ ...b, dateLastUsed: { [WIKI]: now - 3 * DAY, [JIRA]: now - DAY }[b.url] })) },
    });
    const usage = await foldChromeOpens(bookmarks, now);
    assert.deepEqual(usage, { [WIKI]: { score: 1, last: now - 3 * DAY }, [JIRA]: { score: 1, last: now - DAY } });
    assert.deepEqual(fake.storage.usage, usage);
    assert.deepEqual(mostUsed(bookmarks, usage, [], 10, now).map((b) => b.title), ['Jira', 'Wiki']);
  });

  test('folding the same date twice counts once, and does not write again', async () => {
    const { fake, bookmarks } = await setup({ tree: { 'Bookmarks Bar': [{ ...bookmark('Jira', JIRA), dateLastUsed: now - DAY }] } });
    await foldChromeOpens(bookmarks, now);
    fake.calls.length = 0;
    const usage = await foldChromeOpens(bookmarks, now + 1000);
    assert.equal(usage[JIRA].score, 1);
    assert.deepEqual(fake.calls, []);
  });

  test('a date within 60 s after the last open is skipped; a later one adds one, decayed to its time', async () => {
    const last = now - 2 * HALF_LIFE;
    const storage = { usage: { [JIRA]: { score: 4, last } } };
    let { fake, bookmarks } = await setup({ tree: { 'Bookmarks Bar': [{ ...bookmark('Jira', JIRA), dateLastUsed: last + 60_000 }] }, storage });
    assert.deepEqual(await foldChromeOpens(bookmarks, now), storage.usage);
    assert.deepEqual(fake.calls, []);

    ({ bookmarks } = await setup({ tree: { 'Bookmarks Bar': [{ ...bookmark('Jira', JIRA), dateLastUsed: last + HALF_LIFE }] }, storage }));
    assert.deepEqual((await foldChromeOpens(bookmarks, now))[JIRA], { score: 4 / 2 + 1, last: last + HALF_LIFE });
  });

  test('bar opens on 5 days score like 5 opens through the extension on those days', async () => {
    const days = [10, 8, 5, 2, 1].map((d) => now - d * DAY);
    installFakeChrome();
    for (const t of days) await recordOpen(JIRA, t);
    const viaExtension = (await getUsage())[JIRA];

    let storage = {};
    for (const t of days) {
      const fake = installFakeChrome({ tree: { 'Bookmarks Bar': [{ ...bookmark('Jira', JIRA), dateLastUsed: t }] }, storage });
      await foldChromeOpens(await loadBookmarks(), t + 1000);
      storage = fake.storage;
    }
    assert.deepEqual(storage.usage[JIRA], viaExtension);
  });

  test('dates up to usageResetAt, older than 90 days or in the future are skipped', async () => {
    const { fake, bookmarks } = await setup({
      tree: { 'Bookmarks Bar': [
        { ...bookmark('Reset', 'https://a.example/'), dateLastUsed: now - 5 * DAY },
        { ...bookmark('Old', 'https://b.example/'), dateLastUsed: now - 100 * DAY },
        { ...bookmark('Future', 'https://c.example/'), dateLastUsed: now + DAY },
        { ...bookmark('After reset', 'https://d.example/'), dateLastUsed: now - 4 * DAY },
      ] },
      storage: { usageResetAt: now - 5 * DAY },
    });
    assert.deepEqual(Object.keys(await foldChromeOpens(bookmarks, now)), ['https://d.example/']);
    assert.deepEqual(Object.keys(fake.storage.usage), ['https://d.example/']);
  });

  test('duplicate bookmarks of one URL fold oldest date first', async () => {
    const { bookmarks } = await setup({
      tree: { 'Bookmarks Bar': [
        { ...bookmark('Jira new', JIRA), dateLastUsed: now - HALF_LIFE },
        { ...bookmark('Jira old', JIRA), dateLastUsed: now - 2 * HALF_LIFE },
      ] },
    });
    assert.deepEqual((await foldChromeOpens(bookmarks, now))[JIRA], { score: 1 / 2 + 1, last: now - HALF_LIFE });
  });

  test('no storage.set when nothing changed', async () => {
    const { fake, bookmarks } = await setup({ tree: { 'Bookmarks Bar': [bookmark('Jira', JIRA)] } });
    assert.deepEqual(await foldChromeOpens(bookmarks, now), {});
    assert.deepEqual(fake.calls, []);
  });

  test('keeps at most 500 tracked URLs, dropping the least used', async () => {
    const usage = Object.fromEntries(Array.from({ length: 500 }, (_, i) =>
      [`https://u${i}.example/`, { score: i === 0 ? 0.01 : 5, last: now - DAY }]));
    const { fake, bookmarks } = await setup({
      tree: { 'Bookmarks Bar': [{ ...bookmark('Jira', JIRA), dateLastUsed: now - DAY }] },
      storage: { usage },
    });
    await foldChromeOpens(bookmarks, now);
    assert.equal(Object.keys(fake.storage.usage).length, 500);
    assert.ok(fake.storage.usage[JIRA]);
    assert.ok(!fake.storage.usage['https://u0.example/']);
  });

  test('clearUsage removes usage and stores usageResetAt, so Chrome dates before it are ignored', async () => {
    const { fake, bookmarks } = await setup({
      tree: { 'Bookmarks Bar': [{ ...bookmark('Jira', JIRA), dateLastUsed: now - DAY }] },
      storage: { usage: { [JIRA]: { score: 3, last: now - DAY } } },
    });
    await clearUsage(now);
    assert.equal(fake.storage.usage, undefined);
    assert.equal(fake.storage.usageResetAt, now);
    assert.deepEqual(await foldChromeOpens(bookmarks, now + 1000), {});
  });
});

describe('lastUsed from Chrome', () => {
  const GRAFANA = 'https://grafana.example.com/d/abc?var-cluster=%s';
  const T = Date.UTC(2026, 11, 27);

  test('fake-chrome passes dateLastUsed through', async () => {
    const { root } = installFakeChrome({ tree: { 'Bookmarks Bar': [{ ...bookmark('Jira'), dateLastUsed: T }, bookmark('Wiki')] } });
    const [jira, wiki] = root.children[0].children;
    assert.equal(jira.dateLastUsed, T);
    assert.ok(!('dateLastUsed' in wiki));
  });

  test('loadBookmarks sets lastUsed on plain entries and unassigned templates, not on value rows', async () => {
    const JIRA_T = 'https://jira.example.com/browse/%s';
    installFakeChrome({
      tree: { 'Bookmarks Bar': [
        { ...bookmark('Grafana', GRAFANA), dateLastUsed: T },
        { ...bookmark('Jira', JIRA_T), dateLastUsed: T },
        { ...bookmark('Docs', 'https://docs.example.com/'), dateLastUsed: T },
        bookmark('Never', 'https://never.example.com/'),
      ] },
      sync: { valueLists: [{ id: 'r1', name: 'Regions', values: ['us-01', 'eu-01'] }], valueListFor: { [GRAFANA]: 'r1' } },
    });
    const bookmarks = await loadBookmarks();
    assert.deepEqual(bookmarks.map((b) => [b.title, b.lastUsed]), [
      ['Grafana · us-01', undefined],
      ['Grafana · eu-01', undefined],
      ['Jira', T],
      ['Docs', T],
      ['Never', undefined],
    ]);
    const usage = await foldChromeOpens(bookmarks, T + 1000);
    assert.deepEqual(Object.keys(usage).sort(), [JIRA_T, 'https://docs.example.com/'].sort());
  });
});
