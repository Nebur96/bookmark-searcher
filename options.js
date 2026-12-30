import {
  loadBookmarks, rank, pruneUsage, prunePins, clearUsage, foldChromeOpens, usageScore, getPins, setPins,
  getValueLists, saveValueLists, listTemplates, templateParts, parseValues,
} from './search.js';
import { getSettings, saveSettings, applySettings, applyAccent, clampMaxResults, ACCENT_PRESETS } from './settings.js';
import { icons } from './icons.js';
import { keyCombo, labelKeys } from './keys.js';
import { SUPPORT_URL, supportText, reviewUrl, getSupportState } from './support.js';

labelKeys();

const summary = document.getElementById('usage-summary');
const topList = document.getElementById('usage-top');
const status = document.getElementById('usage-status');
const resetButton = document.getElementById('reset-usage');
const toggleButton = document.getElementById('usage-toggle');
const themeGroup = document.getElementById('theme');
const compactSwitch = document.getElementById('compact');

document.getElementById('logo').innerHTML = icons.logo(20);

const faviconUrl = (pageUrl) =>
  `chrome-extension://${chrome.runtime.id}/_favicon/?pageUrl=${encodeURIComponent(pageUrl)}&size=32`;

// Appearance

const accentGroup = document.getElementById('accent');
const customSwatch = accentGroup.querySelector('.custom');
const customInput = document.getElementById('accent-custom');

for (const preset of ACCENT_PRESETS) {
  const b = document.createElement('button');
  b.className = 'swatch';
  b.title = preset.name;
  b.dataset.value = preset.value;
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-label', preset.name);
  b.style.setProperty('--c', preset.value);
  b.addEventListener('click', async () => renderAppearance(await saveSettings({ accent: preset.value })));
  accentGroup.insertBefore(b, customSwatch);
}
customInput.addEventListener('input', () => applyAccent(customInput.value)); // live preview while dragging
customInput.addEventListener('change', async () => renderAppearance(await saveSettings({ accent: customInput.value })));

function renderAppearance(settings) {
  for (const b of themeGroup.querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.value === settings.theme));
  }
  compactSwitch.setAttribute('aria-checked', String(settings.density === 'compact'));

  const accent = settings.accent.toLowerCase();
  let isPreset = false;
  for (const b of accentGroup.querySelectorAll('button.swatch')) {
    const on = b.dataset.value === accent;
    isPreset ||= on;
    b.setAttribute('aria-checked', String(on));
  }
  customSwatch.setAttribute('aria-checked', String(!isPreset));
  customSwatch.style.setProperty('--c', accent);
  customInput.value = accent;
}

themeGroup.addEventListener('click', async (e) => {
  const value = e.target.closest('button')?.dataset.value;
  if (value) renderAppearance(await saveSettings({ theme: value }));
});
compactSwitch.addEventListener('click', async () => {
  const compact = compactSwitch.getAttribute('aria-checked') !== 'true';
  renderAppearance(await saveSettings({ density: compact ? 'compact' : 'comfortable' }));
});

// Most used

const maxResultsInput = document.getElementById('max-results');
maxResultsInput.addEventListener('change', async () => {
  const { maxResults } = await saveSettings({ maxResults: clampMaxResults(maxResultsInput.valueAsNumber) });
  maxResultsInput.value = maxResults; // show the clamped value if it was out of range
  renderUsage();
});

// Search scope

const treeEl = document.getElementById('folder-tree');
const scopeSummary = document.getElementById('scope-summary');
const scopeClear = document.getElementById('scope-clear');
let searchFolders = new Set();
let expanded = null; // folder ids shown open; seeded on first render

const subfolders = (node) => (node.children ?? []).filter((c) => !c.url);
const bookmarkCount = (node) =>
  (node.children ?? []).reduce((n, c) => n + (c.url ? 1 : bookmarkCount(c)), 0);
const descendantIds = (node) => subfolders(node).flatMap((f) => [f.id, ...descendantIds(f)]);

// Opens the top-level folders plus the path to every selected folder.
function seedExpanded(root) {
  expanded = new Set(subfolders(root).map((f) => f.id));
  const visit = (node, ancestors) => {
    if (searchFolders.has(node.id)) ancestors.forEach((id) => expanded.add(id));
    subfolders(node).forEach((f) => visit(f, [...ancestors, node.id]));
  };
  subfolders(root).forEach((f) => visit(f, []));
}

function folderNode(folder, inherited) {
  const li = document.createElement('li');
  const children = subfolders(folder);
  const checked = searchFolders.has(folder.id);
  const open = expanded.has(folder.id);

  const row = document.createElement('label');
  row.className = 'node' + (inherited ? ' inherited' : '');
  row.innerHTML = `<button class="chev${children.length ? '' : ' leaf'}" aria-expanded="${open}"
      aria-label="Expand">${icons.chevron()}</button><input type="checkbox">
    <span class="ficon">${icons.folder(15)}</span><span class="name"></span><span class="count"></span>`;
  row.querySelector('.name').textContent = folder.title || '(untitled)';
  row.querySelector('.count').textContent = bookmarkCount(folder);

  const box = row.querySelector('input');
  box.checked = checked || inherited;
  box.disabled = inherited;
  if (inherited) row.title = 'Included because a parent folder is checked';
  box.addEventListener('change', () => {
    if (box.checked) {
      searchFolders.add(folder.id);
      descendantIds(folder).forEach((id) => searchFolders.delete(id)); // now implied by the parent
    } else {
      searchFolders.delete(folder.id);
    }
    saveScope();
  });

  row.querySelector('.chev').addEventListener('click', (e) => {
    e.preventDefault(); // don't toggle the checkbox via the label
    if (open) expanded.delete(folder.id); else expanded.add(folder.id);
    renderScope();
  });

  li.append(row);
  if (open && children.length) {
    const ul = document.createElement('ul');
    ul.append(...children.map((c) => folderNode(c, inherited || checked)));
    li.append(ul);
  }
  return li;
}

async function renderScope() {
  const [[root], inScope] = await Promise.all([chrome.bookmarks.getTree(), loadBookmarks([...searchFolders])]);

  // Forget folders that have since been deleted, so the summary only counts real ones.
  const live = new Set(descendantIds(root));
  const stale = [...searchFolders].filter((id) => !live.has(id));
  if (stale.length) {
    stale.forEach((id) => searchFolders.delete(id));
    await saveSettings({ searchFolders: [...searchFolders] });
  }

  if (!expanded) seedExpanded(root);
  treeEl.replaceChildren(...subfolders(root).map((f) => folderNode(f, false)));

  const n = searchFolders.size;
  scopeSummary.textContent = n === 0
    ? `Searching all ${inScope.length} bookmarks. Check folders to search only inside them.`
    : `Searching ${inScope.length} bookmarks in ${n} folder${n === 1 ? '' : 's'} (subfolders included).`;
  scopeClear.disabled = n === 0;
}

async function saveScope() {
  await saveSettings({ searchFolders: [...searchFolders] });
  renderScope();
}

scopeClear.addEventListener('click', () => {
  searchFolders.clear();
  saveScope();
});

// Usage history

const COLLAPSED_ROWS = 10;
let usageExpanded = false;

// Long lists start collapsed to COLLAPSED_ROWS; the extra rows are hidden by CSS.
function renderUsageToggle(count) {
  toggleButton.hidden = count <= COLLAPSED_ROWS;
  topList.classList.toggle('collapsed', !usageExpanded);
  toggleButton.textContent = usageExpanded ? 'Show fewer' : `Show all ${count}`;
  toggleButton.setAttribute('aria-expanded', String(usageExpanded));
}

toggleButton.addEventListener('click', () => {
  usageExpanded = !usageExpanded;
  renderUsageToggle(topList.children.length);
});

async function renderUsage() {
  const [bookmarks, { maxResults, searchFolders }] = await Promise.all([loadBookmarks(), getSettings()]);
  // Opens elsewhere in Chrome count like in the popup: only bookmarks in the search scope.
  await foldChromeOpens(await loadBookmarks(searchFolders));
  const usage = await pruneUsage(bookmarks); // so totals only count bookmarks that still exist
  const tracked = Object.keys(usage).length;
  summary.textContent = tracked === 0
    ? 'Nothing tracked yet. Bookmarks you open get ranked higher over time.'
    : `${tracked} bookmark${tracked === 1 ? '' : 's'} tracked. Clicks fade by half every two weeks.`;

  const top = rank(bookmarks, usage, '').slice(0, maxResults);
  const max = top.length ? usageScore(usage, top[0].url) : 1;
  const total = Object.keys(usage).reduce((sum, url) => sum + usageScore(usage, url), 0);
  topList.replaceChildren(...top.map((b) => {
    const li = document.createElement('li');
    li.innerHTML = '<img alt=""><span class="name"></span><span class="bar"><span></span></span>';
    li.querySelector('img').src = faviconUrl(b.url);
    li.querySelector('.name').textContent = b.title;
    const score = usageScore(usage, b.url);
    const pct = total ? (score / total) * 100 : 0;
    const bar = li.querySelector('.bar');
    bar.dataset.tip = `${pct < 1 ? '<1' : Math.round(pct)}% of your picks`;
    bar.setAttribute('aria-label', bar.dataset.tip);
    bar.querySelector('span').style.width = `${Math.max(6, (score / max) * 100)}%`;
    return li;
  }));
  renderUsageToggle(top.length);
  resetButton.disabled = tracked === 0;
}

resetButton.addEventListener('click', async () => {
  if (!confirm('Reset usage history? Search results go back to text-match order only.')) return;
  await clearUsage();
  await renderUsage();
  status.textContent = 'Usage history cleared.';
  status.hidden = false;
});

// Pinned

const pinsList = document.getElementById('pins-list');
const pinsSummary = document.getElementById('pins-summary');
let refocus = null; // { index, action } of the button to focus again after a re-render

async function renderPins() {
  const bookmarks = await loadBookmarks();
  const pins = await prunePins(bookmarks); // pins of deleted bookmarks are dropped, like usage history
  const byUrl = new Map(bookmarks.map((b) => [b.url, b]));
  pinsSummary.textContent = pins.length
    ? 'Shown first in the popup, in this order.'
    : `Nothing pinned yet. In the popup, press ${keyCombo('alt P')} or the pin button on a row.`;
  pinsList.replaceChildren(...pins.map((url, i) => {
    const b = byUrl.get(url);
    const li = document.createElement('li');
    li.innerHTML = `<img alt=""><span class="name"></span><span class="site"></span>
      <button class="icon-btn" data-action="up" title="Move up" aria-label="Move up">${icons.arrowUp()}</button>
      <button class="icon-btn" data-action="down" title="Move down" aria-label="Move down">${icons.arrowDown()}</button>
      <button class="icon-btn" data-action="unpin" title="Unpin" aria-label="Unpin">${icons.x()}</button>`;
    li.querySelector('img').src = faviconUrl(url);
    li.querySelector('.name').textContent = b.title;
    li.querySelector('.site').textContent = b.host;
    li.title = url;
    li.querySelector('[data-action="up"]').disabled = i === 0;
    li.querySelector('[data-action="down"]').disabled = i === pins.length - 1;
    return li;
  }));

  if (refocus) {
    const li = pinsList.children[Math.min(refocus.index, pinsList.children.length - 1)];
    const button = li?.querySelector(`[data-action="${refocus.action}"]`);
    (button && !button.disabled ? button : li?.querySelector('[data-action="unpin"]'))?.focus();
    refocus = null;
  }
}

pinsList.addEventListener('click', async (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  const i = [...pinsList.children].indexOf(button.closest('li'));
  const pins = await getPins();
  const { action } = button.dataset;
  if (action === 'unpin') {
    pins.splice(i, 1);
    refocus = { index: i, action: 'unpin' };
  } else {
    const j = action === 'up' ? i - 1 : i + 1;
    [pins[i], pins[j]] = [pins[j], pins[i]];
    refocus = { index: j, action };
  }
  await setPins(pins); // re-rendered by the storage listener below
});

// Value lists

const vlistsEl = document.getElementById('vlists');
const vlistAdd = document.getElementById('vlist-add');
const vlistError = document.getElementById('vlist-error');
const templatesEl = document.getElementById('templates');
const templatesSummary = document.getElementById('templates-summary');
const listEls = new Map(); // list id -> its <li>, kept between renders so a re-render doesn't interrupt typing

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Saves what change(stored lists) returns. It reads the stored lists first, so edits made
// on another device in the meantime aren't lost. Re-rendered by the storage listener below.
async function editValueLists(change) {
  try {
    await saveValueLists(change(await getValueLists()));
    vlistError.hidden = true;
  } catch (err) { // e.g. over chrome.storage.sync's size or write limits
    vlistError.textContent = `Couldn't save: ${err.message}`;
    vlistError.hidden = false;
    renderValueLists(); // show what is stored
  }
}

const updateList = (id, patch) => editValueLists(({ valueLists }) =>
  ({ valueLists: valueLists.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));

function listItem(id) {
  const li = document.createElement('li');
  li.innerHTML = `<div class="vhead"><button class="vtoggle" aria-expanded="false">${icons.chevron()}<span class="vtitle"></span></button>
      <input class="field vname" type="text" aria-label="List name">
      <span class="vcount"></span>
      <button class="btn danger vdelete">Delete list</button></div>
    <textarea class="field" aria-label="Values, one per line" spellcheck="false"></textarea>`;
  const name = li.querySelector('input');
  const values = li.querySelector('textarea');
  // Collapsed by default; the open state lives on the element, which is kept between renders.
  li.querySelector('.vtoggle').addEventListener('click', () => setListOpen(li, !li.classList.contains('open')));
  values.placeholder = 'One value per line, e.g.\nus-01\neu-01';
  // Saved when an edit is done (blur or Enter), never on every keystroke.
  name.addEventListener('change', () => {
    const value = name.value.trim();
    if (!value) { name.value = li.dataset.name; return; } // a list needs a name
    updateList(id, { name: value });
  });
  values.addEventListener('change', () => updateList(id, { values: parseValues(values.value) }));
  li.querySelector('.vdelete').addEventListener('click', async () => {
    // Its bookmarks go back to "No list".
    await editValueLists(({ valueLists, valueListFor }) => ({
      valueLists: valueLists.filter((l) => l.id !== id),
      valueListFor: Object.fromEntries(Object.entries(valueListFor).filter(([, listId]) => listId !== id)),
    }));
    vlistAdd.focus();
  });
  return li;
}

function setListOpen(li, open) {
  li.classList.toggle('open', open);
  const toggle = li.querySelector('.vtoggle');
  toggle.setAttribute('aria-expanded', String(open));
  toggle.title = open ? 'Collapse list' : 'Expand list';
}

function templateItem(t, valueLists, assigned) {
  const li = document.createElement('li');
  li.dataset.url = t.url;
  li.innerHTML = `<img alt=""><div class="info"><div class="name"></div><div class="url"></div></div>
    <select class="field" aria-label="Value list"></select>`;
  li.querySelector('img').src = faviconUrl(t.url);
  const name = li.querySelector('.name');
  name.textContent = t.title;
  if (t.folder) name.append(Object.assign(document.createElement('span'), { className: 'folder', textContent: ` · ${t.folder}` }));
  const url = li.querySelector('.url');
  url.title = t.url;
  templateParts(t.url).forEach((part, i) => {
    if (i > 0) url.append(Object.assign(document.createElement('mark'), { textContent: '%s' }));
    url.append(part);
  });

  const select = li.querySelector('select');
  select.add(new Option('No list', ''));
  for (const list of valueLists) select.add(new Option(list.name, list.id));
  select.value = assigned ?? '';
  select.classList.toggle('none', !assigned);
  select.addEventListener('change', () => editValueLists(({ valueListFor }) => {
    const next = { ...valueListFor };
    if (select.value) next[t.url] = select.value; else delete next[t.url];
    return { valueListFor: next };
  }));
  return li;
}

async function renderValueLists() {
  const [{ valueLists, valueListFor }, templates] = await Promise.all([getValueLists(), listTemplates()]);
  const listIds = new Set(valueLists.map((l) => l.id));
  const assignedTo = (url) => (listIds.has(valueListFor[url]) ? valueListFor[url] : undefined);

  // Lists: reuse each list's element and leave a field alone while it's being edited.
  for (const [id, li] of listEls) if (!listIds.has(id)) { li.remove(); listEls.delete(id); }
  valueLists.forEach((list, i) => {
    let li = listEls.get(list.id);
    if (!li) listEls.set(list.id, (li = listItem(list.id)));
    if (vlistsEl.children[i] !== li) vlistsEl.insertBefore(li, vlistsEl.children[i] ?? null);
    li.dataset.name = list.name;
    const name = li.querySelector('input');
    const values = li.querySelector('textarea');
    li.querySelector('.vtitle').textContent = list.name;
    if (document.activeElement !== name) name.value = list.name;
    if (document.activeElement !== values) values.value = list.values.join('\n');
    const used = templates.filter((t) => assignedTo(t.url) === list.id).length;
    li.querySelector('.vcount').textContent = `${plural(list.values.length, 'value')} · ${plural(used, 'bookmark')}`;
  });

  // Bookmarks with %s, each with its list.
  templatesSummary.textContent = templates.length
    ? 'Choose the list whose values fill in each bookmark’s %s. A bookmark with no list opens its URL as written.'
    : 'No bookmarks use %s yet. Put %s in a bookmark\'s URL where the value should go, e.g. https://grafana.example.com/d/abc?var-cluster=%s';
  const focusedUrl = templatesEl.contains(document.activeElement) ? document.activeElement.closest('li').dataset.url : null;
  templatesEl.replaceChildren(...templates.map((t) => templateItem(t, valueLists, assignedTo(t.url))));
  if (focusedUrl) [...templatesEl.children].find((li) => li.dataset.url === focusedUrl)?.querySelector('select').focus();
}

vlistAdd.addEventListener('click', async () => {
  const id = crypto.randomUUID();
  await editValueLists(({ valueLists }) => {
    const names = new Set(valueLists.map((l) => l.name));
    let name = 'New list';
    for (let n = 2; names.has(name); n++) name = `New list ${n}`;
    return { valueLists: [...valueLists, { id, name, values: [] }] };
  });
  await renderValueLists();
  const li = listEls.get(id);
  if (li) setListOpen(li, true); // a new list opens so it can be filled in
  const name = li?.querySelector('input');
  name?.focus();
  name?.select();
});

chrome.storage.onChanged.addListener((changes, area) => {
  // Pins also change from the popup while this page is open.
  if (area === 'local' && changes.pins) renderPins();
  // Lists change here or on another device. They decide which rows exist, so the usage
  // and pins of a removed value are dropped when those re-render.
  if (area === 'sync' && (changes.valueLists || changes.valueListFor)) {
    renderValueLists();
    renderScope();
    renderUsage();
    renderPins();
  }
});

// Opening

const switchTabsToggle = document.getElementById('switch-tabs');
switchTabsToggle.addEventListener('click', async () => {
  const on = switchTabsToggle.getAttribute('aria-checked') !== 'true';
  const { switchToOpenTab } = await saveSettings({ switchToOpenTab: on });
  switchTabsToggle.setAttribute('aria-checked', String(switchToOpenTab));
});

// Shortcuts

const [command] = await chrome.commands.getAll();
document.getElementById('shortcut').textContent = command?.shortcut || 'Not set';
document.getElementById('change-shortcut').addEventListener('click', () =>
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));

// Support: hidden until there's a Ko-fi page to link to. The text shows the user's open count,
// and the review link shows only for a store install, whose ID is the one on the store.
// management.getSelf needs no permission.
async function renderSupport() {
  document.getElementById('support-heart').innerHTML = icons.heart();
  document.getElementById('support-coffee').innerHTML = icons.coffee();
  document.getElementById('support-open').addEventListener('click', () => chrome.tabs.create({ url: SUPPORT_URL }));
  document.getElementById('support-text').textContent = supportText((await getSupportState()).opens);
  document.getElementById('support').hidden = false;
  if ((await chrome.management?.getSelf())?.installType !== 'normal') return;
  const review = document.getElementById('support-review');
  review.addEventListener('click', () => chrome.tabs.create({ url: reviewUrl(chrome.runtime.id) }));
  review.hidden = false;
}

if (SUPPORT_URL) renderSupport(); // not awaited, so the rest of Settings doesn't wait on it

const settings = await getSettings();
applySettings(settings);
renderAppearance(settings);
maxResultsInput.value = settings.maxResults;
switchTabsToggle.setAttribute('aria-checked', String(settings.switchToOpenTab));
searchFolders = new Set(settings.searchFolders);
renderScope();
renderUsage();
renderPins();
renderValueLists();
