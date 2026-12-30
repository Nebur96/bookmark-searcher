import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeChrome } from './fake-chrome.js';
import { recordOpen, openUrl, clearUsage, pruneUsage } from '../search.js';
import { NUDGE_AT, getSupportState, shouldNudge, dismissNudge, supportText, reviewUrl } from '../support.js';

const URL_A = 'https://a.example/';
const KOFI = 'https://ko-fi.com/example';

describe('open counter', () => {
  test('recordOpen adds one to stats.opens in the same write as usage', async () => {
    const { storage, calls } = installFakeChrome();
    await recordOpen(URL_A);
    await recordOpen('https://b.example/');
    assert.deepEqual(storage.stats, { opens: 2 });
    assert.deepEqual(calls.map(([name, items]) => [name, Object.keys(items).sort()]),
      [['storage.set', ['stats', 'usage']], ['storage.set', ['stats', 'usage']]]);
  });

  test('existing users start counting from 0', async () => {
    const { storage } = installFakeChrome({ storage: { usage: { [URL_A]: { score: 5, last: 0 } } } });
    await recordOpen(URL_A);
    assert.deepEqual(storage.stats, { opens: 1 });
  });

  test('switching to an already-open tab counts as an open', async () => {
    const { storage } = installFakeChrome({ tabs: [{ id: 7, windowId: 1, url: URL_A, incognito: false }] });
    await openUrl(URL_A, 'newForegroundTab', { switchToOpen: true });
    assert.deepEqual(storage.stats, { opens: 1 });
  });

  test('clearUsage and pruneUsage leave stats.opens alone', async () => {
    const entry = { score: 1, last: 0 };
    const { storage } = installFakeChrome({
      storage: { usage: { [URL_A]: entry, 'https://gone.example/': entry }, stats: { opens: 42 } },
    });
    await pruneUsage([{ url: URL_A }]);
    assert.deepEqual(storage.stats, { opens: 42 });
    await clearUsage();
    assert.equal(storage.usage, undefined);
    assert.deepEqual(storage.stats, { opens: 42 });
  });
});

describe('support nudge', () => {
  test('shouldNudge is false with an empty URL, even past the threshold', () => {
    assert.equal(shouldNudge({ opens: 250, nudgeDone: false }, ''), false);
  });

  test('shouldNudge is false at 199 and true at 200 and above', () => {
    assert.equal(NUDGE_AT, 200);
    assert.equal(shouldNudge({ opens: 199, nudgeDone: false }, KOFI), false);
    assert.equal(shouldNudge({ opens: 200, nudgeDone: false }, KOFI), true);
    assert.equal(shouldNudge({ opens: 250, nudgeDone: false }, KOFI), true);
  });

  test('shouldNudge is false once dismissed', () => {
    assert.equal(shouldNudge({ opens: 300, nudgeDone: true }, KOFI), false);
  });

  test('getSupportState reads the counter and the flag, defaulting to 0 and not done', async () => {
    installFakeChrome();
    assert.deepEqual(await getSupportState(), { opens: 0, nudgeDone: false });
    installFakeChrome({ storage: { stats: { opens: 201 }, supportNudge: 'done' } });
    assert.deepEqual(await getSupportState(), { opens: 201, nudgeDone: true });
  });

  test('dismissNudge stores supportNudge: done', async () => {
    const { storage } = installFakeChrome();
    await dismissNudge();
    assert.equal(storage.supportNudge, 'done');
    assert.deepEqual(await getSupportState(), { opens: 0, nudgeDone: true });
  });
});

describe('support section', () => {
  test('supportText has no count before the first open', () => {
    const plain = 'Bookmark Search is free and runs entirely on your device. If it saves you time, you can buy me a coffee on Ko-fi.';
    assert.equal(supportText(0), plain);
    assert.equal(supportText(undefined), plain);
  });

  test('supportText leads with the open count, singular for one, with thousands separators', () => {
    assert.equal(supportText(1), "You've opened 1 bookmark with Bookmark Search. It's free and runs entirely on your device. If it saves you time, you can buy me a coffee on Ko-fi.");
    assert.match(supportText(2), /^You've opened 2 bookmarks with Bookmark Search\. /);
    assert.match(supportText(1284), /^You've opened 1,284 bookmarks /);
  });

  test('reviewUrl points at the extension\'s reviews on the Chrome Web Store', () => {
    assert.equal(reviewUrl('abcdefghijklmnopabcdefghijklmnop'),
      'https://chromewebstore.google.com/detail/abcdefghijklmnopabcdefghijklmnop/reviews');
  });
});
