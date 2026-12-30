// Support link and the one-time thank-you nudge. Nothing is gated and nothing is sent anywhere:
// the extension only opens SUPPORT_URL in a tab when the user clicks a Support button.
// Stored in chrome.storage.local: stats: { opens } (counted by recordOpen in search.js) and
// supportNudge: 'done' once the popup banner is dismissed.

// The Ko-fi page. Set it to '' to hide the Settings section and the popup banner.
export const SUPPORT_URL = 'https://ko-fi.com/rfpereira';

// Opens through the extension before the popup shows the banner, once.
export const NUDGE_AT = 200;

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
