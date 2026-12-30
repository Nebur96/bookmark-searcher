// Support link and the one-time thank-you nudge. Nothing is gated and nothing is sent anywhere:
// the extension only opens SUPPORT_URL, or the store's review page, in a tab when the user
// clicks a Support button or the review link.
// Stored in chrome.storage.local: stats: { opens } (counted by recordOpen in search.js) and
// supportNudge: 'done' once the popup banner is dismissed.

// The Ko-fi page. Set it to '' to hide the Settings section and the popup banner.
export const SUPPORT_URL = 'https://ko-fi.com/rfpereira';

// Opens through the extension before the popup shows the banner, once.
export const NUDGE_AT = 200;

// The Settings section's text. Once there are opens, it leads with the user's own count, as a
// reminder of what the extension has done for them. Numbers are formatted in English, like the text.
export function supportText(opens) {
  const pitch = 'free and runs entirely on your device. If it saves you time, you can buy me a coffee on Ko-fi.';
  if (!(opens > 0)) return `Bookmark Search is ${pitch}`;
  const bookmarks = `${opens.toLocaleString('en')} bookmark${opens === 1 ? '' : 's'}`;
  return `You've opened ${bookmarks} with Bookmark Search. It's ${pitch}`;
}

// This extension's reviews on the Chrome Web Store, from its ID. Only right for an install from
// the store: an unpacked copy has another ID, so Settings shows the link only for those.
export const reviewUrl = (id) => `https://chromewebstore.google.com/detail/${id}/reviews`;

export async function getSupportState() {
  const { stats = {}, supportNudge } = await chrome.storage.local.get(['stats', 'supportNudge']);
  return { opens: stats.opens ?? 0, nudgeDone: supportNudge === 'done' };
}

// >= rather than ===, so someone already past NUDGE_AT when the URL is set still sees it once.
export const shouldNudge = ({ opens, nudgeDone }, url = SUPPORT_URL) =>
  Boolean(url) && !nudgeDone && opens >= NUDGE_AT;

export async function dismissNudge() {
  await chrome.storage.local.set({ supportNudge: 'done' });
}
