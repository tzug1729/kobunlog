import { REACTIONS, directReactions, topReactions } from './reactions.js';
import { validTags, parseContent, excerptContent, assessmentHighlights, isPublicationApproved, applyFormat, readDraftStore, migrateLegacyDraft, upsertDraft, passwordRequirements, mergeIssueRanges, isAssessmentWarning, displayNameInput, emailInput, createSaveFeedback, formatJapaneseDate, formatCount } from './content.js';

const $ = (id) => document.getElementById(id);
const legacyStorageKey = 'kobunlog.vertical-prototype.draft.v1';
const guestStorageKey = 'kobunlog.vertical-prototype.drafts.v2';
let storageKey = guestStorageKey;
let currentUser = null;
let draftStore = { version: 2, drafts: [] };
let activeDraftId = null;
let editingRevision = 0;
const pendingSaves = new Map();
let storageAvailable = true;
const deletedOnDevice = new Set();
let routePending = false;
let renderedHash = '';
let publicPosts = [];
let readingVersion = 0;
function dateMetadata(post) {
  return '掲げし日　' + formatJapaneseDate(post.published_at) + '\n改めし日　' + formatJapaneseDate(post.updated_at);
}

const title = $('title');
const body = $('body');
let composing = false;
let previewPending = false;
let savePending = false;
let hasUnsavedChanges = false;
let recoveringDraft = false;
let lastFocusedField = body;
let selection = { field: body, start: 0, end: 0, direction: 'none', left: 0, top: 0 };

let lastSaveMessage = '';
let publicationBusy = false;
const saveFeedback = createSaveFeedback(({ label, state, message }) => {
  lastSaveMessage = message;
  $('save').textContent = publicationBusy ? '下書きを留む' : label;
  $('save').dataset.state = state;
  $('save').title = state === 'error' ? message : '';
  $('save-status').textContent = publicationBusy || (assessmentBusy && state !== 'error') ? '' :
    state === 'saved' || state === 'saving' ? '' : message;
  if (!publicationBusy && !assessmentBusy && state === 'saved') notifyReader(message.includes('手もと') ? '端末に控えたり' : '保存済');
});
function status(message = '', state = '') { saveFeedback(message, state); }

function renderContent(container, source, limit) {
  const parsed = limit ? excerptContent(source, limit) : parseContent(source);
  const previewBlocks = container.id === 'preview-body' ? new Set(parsed.blocks) : null;
  container.replaceChildren();
  function render(node) {
    const tags = { paragraph: 'p', quote: 'blockquote', item: 'li', strong: 'strong', em: 'em', code: 'code', pre: 'pre', blank: 'br', poem: 'div', verse: 'p', modern: 'span', text: 'span' };
    const element = document.createElement(node.kind === 'heading' ? `h${node.level + 1}` : tags[node.kind]);
    if (previewBlocks?.has(node)) {
      element.dataset.sourceStart = node.start;
      element.dataset.sourceEnd = node.end;
    }
    if (node.kind === 'poem') element.className = 'poem';
    if (node.kind === 'verse') { element.className = 'verse'; element.style.setProperty('--verse-indent', node.indent); }
    if (node.kind === 'modern') element.setAttribute('aria-label', `今のことば：${node.text}`);
    if (node.kind === 'poem') { const lines = document.createElement('div'); lines.className = 'poem-lines'; for (const child of node.children) lines.append(render(child)); element.append(lines); }
    else if (node.children) for (const child of node.children) element.append(render(child));
    else if (node.text !== undefined) element.textContent = node.text;
    return element;
  }
  let list = null;
  for (const block of parsed.blocks) {
    if (block.kind === 'item') {
      if (!list) { list = document.createElement('ul'); container.append(list); }
      list.append(render(block));
    } else {
      list = null;
      container.append(render(block));
    }
  }
  return parsed;
}

function listingTitle(heading, text) {
  const letters = Array.from(text);
  heading.textContent = letters.length > 20 ? letters.slice(0, 19).join('') + '…' : text;
  if (letters.length > 20) {
    heading.title = text;
    heading.setAttribute('aria-label', text);
  }
}

let noticeTimer;
const reactNotice = $('scroll-notice').hasAttribute('data-react-notice');
function notifyReader(message) {
  if (reactNotice) {
    window.dispatchEvent(new CustomEvent('kobunlog:notice', {detail:message}));
    return;
  }
  clearTimeout(noticeTimer);
  $('notice-text').textContent = message;
  $('scroll-notice').hidden = false;
  noticeTimer = setTimeout(() => { $('scroll-notice').hidden = true; }, 3600);
}
if (!reactNotice) $('notice-close').onclick = () => { $('scroll-notice').hidden = true; };
for (const button of document.querySelectorAll('[data-dismiss]')) {
  button.onclick = () => button.closest('dialog').close();
}
const bookmarkKey = 'kobunlog.bookmarks.v1';
function bookmarks() {
  try {
    const ids = JSON.parse(localStorage.getItem(bookmarkKey) || '[]');
    return ids.filter(id => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id));
  } catch { return []; }
}
function updateBookmark(id) {
  $('share').disabled = $('bookmark').disabled = !id;
  const saved = bookmarks().includes(id);
  $('bookmark').setAttribute('aria-pressed', String(saved));
  $('bookmark').setAttribute('aria-label', saved ? '栞を外す' : 'この端末に栞を挟む');
}
$('bookmark').onclick = () => {
  if (!displayedPostId) return;
  const ids = bookmarks();
  const remove = ids.includes(displayedPostId);
  try {
    localStorage.setItem(bookmarkKey, JSON.stringify(remove ? ids.filter(id => id !== displayedPostId) : [displayedPostId,...ids]));
    updateBookmark(displayedPostId);
    notifyReader(remove ? '栞を外したり' : 'この端末に栞を挟みたり');
    if (filters.saved) loadPublicPosts();
  } catch { notifyReader('栞を保存できず'); }
};
$('share').onclick = async () => {
  if (!displayedPostId) return;
  const url = location.origin + '/#read-' + displayedPostId;
  if (navigator.share) {
    try { await navigator.share({ title: $('read-heading').textContent, url }); return; }
    catch (error) { if (error.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); notifyReader('リンクを写したり'); }
  catch {
    $('share-link').value = url;
    $('share-window').showModal();
    $('share-link').select();
  }
};
let filters = {};
let shelfChoices = [];
let nextOffset = null;
function findPosts(options) {
  filters = options;
  $('find-word').value = options.q || '';
  $('find-tag').value = options.tag || '';
  $('find-error').hidden = true;
  nextOffset = null;
  authorAnchor = '';
  $('articles').scrollTop = 0;
  if (location.hash !== '#list') location.hash = '#list';
  loadPublicPosts();
}
$('bookmarks').onclick = () => findPosts(filters.saved ? {} : { saved:true });
$('clear-filter').onclick = () => {
  findPosts({});
  $('find-word').focus();
};
$('find-form').oninput = () => {
  $('find-error').hidden = true;
  $('clear-filter').disabled = false;
};
$('find-form').onkeydown = event => {
  if (event.key === 'Enter' && (event.isComposing || event.keyCode === 229)) event.preventDefault();
};
$('find-form').onsubmit = event => {
  event.preventDefault();
  const q = $('find-word').value.trim();
  const tag = $('find-tag').value.trim().replace(/^[＃#]/,'');
  $('find-error').hidden = !tag || validTags([tag]);
  if (!$('find-error').hidden) { $('find-tag').focus(); $('find-tag').select(); return; }
  findPosts({q,tag});
};
function renderTags(container, tags) {
  container.replaceChildren();
  container.hidden = !tags?.length;
  for (const tag of tags || []) {
    const button = document.createElement('button');
    button.textContent = tag;
    button.setAttribute('aria-label', tag + 'の文を探す');
    button.onclick = () => findPosts({tag});
    container.append(button);
  }
}
let draftTags = [];
function setTags(tags) {
  draftTags = tags || [];
  $('tag-open').textContent = '公開札' + (draftTags.length ? '　' + formatCount(draftTags.length) : '');
  $('preview-tags').textContent = draftTags.join('　');
  $('preview-tags').hidden = !draftTags.length;
}
$('tag-open').onclick = () => {
  if (publicationBusy || assessmentBusy || recoveringDraft) return;
  $('tag-input').value = draftTags.join('、');
  $('tag-error').hidden = true;
  if (!$('tag-form').hidden) return closeTagForm();
  $('tag-form').hidden = false;
  $('tag-open').setAttribute('aria-expanded','true');
  $('tag-input').focus();
};
function closeTagForm() {
  $('tag-form').hidden = true;
  $('tag-open').setAttribute('aria-expanded','false');
  $('tag-open').focus();
}
$('tag-close').onclick = closeTagForm;
$('tag-form').onkeydown = event => {
  if (event.key === 'Escape' && !event.isComposing) closeTagForm();
};
$('tag-form').onsubmit = event => {
  event.preventDefault();
  const tags = [...new Set($('tag-input').value.split(/[、,\s]+/).map(t=>t.replace(/^[＃#]/,'')).filter(Boolean))];
  if (!validTags(tags)) {
    $('tag-error').hidden = false;
    $('tag-error').textContent = '枚数と文字を見直すべし';
    return;
  }
  if (JSON.stringify(tags) !== JSON.stringify(draftTags)) {
    setTags(tags);
    hasUnsavedChanges = true;
    status('未保存');
  }
  closeTagForm();
};

function renderPosts() {
  const tags = [...new Set([...shelfChoices,...publicPosts.flatMap(post => post.tags || [])])];
  if (filters.tag && !tags.includes(filters.tag)) tags.unshift(filters.tag);
  const select = tag => {
    $('find-tag').value = tag;
    $('find-form').requestSubmit();
  };
  if ($('articles').hasAttribute('data-react-list')) {
    window.dispatchEvent(new CustomEvent('kobunlog:posts', { detail: {
      posts: publicPosts.map(post => ({
        id:post.id, title:post.title, author:post.author_name, date:formatJapaneseDate(post.published_at),
        reactions:post.reaction_counts ? topReactions(post.reaction_counts, REACTIONS, 5)
          .map(item=>item.label + '　' + formatCount(post.reaction_counts[item.id])) : ['心　―'],
      })),
      tags, active:filters.tag || '', select, more:nextOffset === null ? null : () => loadPublicPosts(true),
    }}));
    return;
  }
  const shelf = $('shelf-tags');
  shelf.replaceChildren();
  for (const tag of ['', ...tags]) {
    const button = document.createElement('button');
    button.textContent = tag || 'すべて';
    button.setAttribute('aria-pressed', String((filters.tag || '') === tag));
    button.onclick = () => select(tag);
    shelf.append(button);
  }
  $('articles').replaceChildren();
  for (const sample of publicPosts) {
  const row = document.createElement('article');
  row.className = 'article-row';
  const link = document.createElement('a');
  link.className = 'article-link';
  link.href = '#read-' + sample.id;
  const heading = document.createElement('h2');
  heading.className = 'vertical';
  listingTitle(heading, sample.title);
  const excerpt = document.createElement('div');
  excerpt.className = 'vertical excerpt prose';
  renderContent(excerpt, sample.body, 100);
  const more = document.createElement('span');
  more.className = 'vertical read-more';
  more.textContent = '続きを読む';
  const titleGroup = document.createElement('div');
  titleGroup.className = 'article-title';
  const author = document.createElement('p');
  author.className = 'author vertical';
  author.textContent = sample.author_name;
  const dates = document.createElement('p');
  dates.className = 'article-dates vertical';
  dates.textContent = formatJapaneseDate(sample.published_at);
  titleGroup.append(heading, author, dates);
  const tail = document.createElement('div'); tail.className = 'read-tail';
  tail.append(more);
  const counts = document.createElement('div');
  counts.className = 'reaction-counts';
  if (sample.reaction_counts == null) {
    const unknown = document.createElement('span');
    unknown.className = 'vertical';
    const visual = document.createElement('span');
    visual.textContent = '心　―';
    visual.setAttribute('aria-hidden', 'true');
    const spoken = document.createElement('span');
    spoken.className = 'sr-only';
    spoken.textContent = '心の数、読み取り得ず';
    unknown.append(visual, spoken);
    counts.append(unknown);
  } else {
    for (const item of topReactions(sample.reaction_counts, REACTIONS, 5)) {
      const line = document.createElement('span');
      line.className = 'vertical';
      line.textContent = item.label + '　' + formatCount(sample.reaction_counts[item.id]);
      counts.append(line);
    }
  }
  if (counts.children.length) tail.append(counts);
  link.append(titleGroup, excerpt, tail);
  row.append(link);
  if (sample.tags?.length) {
    const tags = document.createElement('div');
    tags.className = 'tag-list';
    renderTags(tags, sample.tags);
    row.append(tags);
  }
  $('articles').append(row);
}
  if (nextOffset !== null) {
    const more = document.createElement('button');
    more.textContent = '次の文へ';
    more.onclick = () => loadPublicPosts(true);
    $('articles').append(more);
  }

}
let postsVersion = 0;
let postsLoaded = false;
let displayedPostId = null;
function pageStatus(id, message, error = false) {
  const el = $(id);
  if (!error && ['読み直したり。','文を消したり。','下書きを読み直したり。'].includes(message)) {
    if (!el.closest('[hidden]')) notifyReader(message);
    message = '';
  }
  el.textContent = message;
  el.dataset.state = error ? 'error' : '';
}
let authorAnchor = '';
async function loadPublicPosts(append = false) {
  const offset = append === true ? nextOffset : 0;
  const active = filters.q || filters.tag || filters.saved;
  $('clear-filter').disabled = !active && !authorAnchor && !$('find-word').value && !$('find-tag').value;
  $('bookmarks').setAttribute('aria-pressed', String(!!filters.saved));
  const version = ++postsVersion;
  const reopening = postsLoaded && append === true;
  pageStatus('posts-status', postsLoaded ? '読み直しつつ…' : '文どもを読みつつ…');
  try {
    const ids = bookmarks();
    const params = new URLSearchParams();
    if (authorAnchor) params.set('authorOf', authorAnchor);
    else if (filters.saved) params.set('ids', ids.slice(offset,offset+40).join(','));
    else {
      if (filters.q) params.set('q', filters.q);
      if (filters.tag) params.set('tag', filters.tag);
      if (offset) params.set('offset', offset);
    }
    const result = filters.saved && !ids.length ? {posts:[]} :
      await cloudRequest('/api/posts' + (params.size ? '?' + params : ''));
    if (version !== postsVersion) return;
    $('list-heading').textContent = authorAnchor ? (result.posts[0]?.author_name || '作者') + 'の文' : '文ども';
    if (active) $('list-heading').textContent = filters.saved ? '栞の文' : [filters.q,filters.tag].filter(Boolean).join('・');
    nextOffset = filters.saved ? (ids.length > offset+40 ? offset+40 : null) : result.next ?? null;
    const oldLeft = $('articles').scrollLeft;
    publicPosts = offset ? [...new Map([...publicPosts,...result.posts].map(post=>[post.id,post])).values()] : result.posts;
    postsLoaded = true;
    if (!active && !authorAnchor) shelfChoices = [...new Set(publicPosts.flatMap(post=>post.tags || []))];
    renderPosts();
    $('articles').scrollLeft = oldLeft;
    $('empty-posts').textContent = filters.saved ? '読める栞なし' : active ? '該当なし' : '掲げし文、いまだなし。';
    $('empty-posts').hidden = publicPosts.length > 0 || nextOffset !== null;
    if (offset && !result.posts.length && nextOffset === null) notifyReader('ここまで');
    pageStatus('posts-status', reopening ? '読み直したり。' : '');
  } catch { if (version === postsVersion) pageStatus('posts-status', postsLoaded ? '読み直し得ず。先の文は残れり。' : '文どもを読み開き得ず。読み直すべし。', true); }
}
$('posts-refresh').addEventListener('click', async () => {
  if ($('posts-refresh').disabled) return;
  $('posts-refresh').disabled = true; $('posts-refresh').setAttribute('aria-busy','true');
  try { const id = /^#read-([a-f0-9-]{36})$/i.exec(location.hash)?.[1]; await (id ? loadPost(id) : loadPublicPosts()); }
  finally { $('posts-refresh').disabled = false; $('posts-refresh').setAttribute('aria-busy','false'); }
});
async function loadPost(id) {
  const version = ++readingVersion;
  const reopening = displayedPostId === id;
  const previousScroll = reopening ? $('reading').scrollLeft : 0;
  const shell = $('reading').parentElement;
  pageStatus('read-status', reopening ? '読み直しつつ…' : '文を読みつつ…');
  if (!reopening) {
    displayedPostId = null;
    updateBookmark(null);
    shell.hidden = true;
    reactionVersion++;
    reactionPostId = null;
    reactionLoaded = false;
    reactionState = { counts: {}, selected: [] };
    renderReactions();
  }
  try {
    const result = await cloudRequest('/api/posts?id=' + encodeURIComponent(id));
    if (version !== readingVersion || location.hash !== '#read-' + id) return;
    const post = result.posts[0];
    if (!post) throw new Error('post-not-found');
    displayedPostId = id;
    updateBookmark(id);
    renderTags($('read-tags'), post.tags);
    $('read-heading').textContent = post.title;
    $('read-author').href = '#author-' + id;
    $('read-author').textContent = post.author_name || '名なし';
    $('read-dates').textContent = dateMetadata(post);
    renderContent($('read-body'), post.body);
    shell.hidden = false;
    $('reading').scrollLeft = previousScroll;
    document.title = post.title + ' — 古文録';
    if (await loadReactions(id) && version === readingVersion) pageStatus('read-status', reopening ? '読み直したり。' : '');
  } catch (error) {
    if (version !== readingVersion || location.hash !== '#read-' + id) return;
    const deleted = error.message === 'post-deleted';
    const missing = error.message === 'post-not-found';
    if (deleted || missing) {
      shell.hidden = true;
      displayedPostId = null;
      updateBookmark(null);
      removePublicPost(id);
      pageStatus('read-status', deleted ? 'この文は消されたり。' : 'この文は見つからず。', true);
    } else {
      pageStatus('read-status', reopening ? '読み直し得ず。先の文は残れり。' : '文を読み開き得ず。読み直すべし。', true);
    }
  }
}
function removePublicPost(id) {
  if (!id) return;
  postsVersion++;
  publicPosts = publicPosts.filter(post => post.id !== id);
  renderPosts();
  $('empty-posts').hidden = !postsLoaded || publicPosts.length > 0;
  loadPublicPosts();
}

let reactionPostId = null;
let reactionVersion = 0;
let reactionBusy = false;
let reactionState = { counts: {}, selected: [] };
let reactionLoaded = false;
function reactionMessage(message) { pageStatus('read-status', message); $('reaction-dialog-status').textContent = message; }
// Keep direct targets stable until the reader opens the picker or reloads.
let reactionRail = null;
function reactionButton(item) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.reactionId = item.id;
  if (item.image) {
    const image = document.createElement('img');
    image.src = item.image;
    image.alt = '';
    image.addEventListener('error', () => { image.hidden = true; });
    button.append(image);
  }
  const label = document.createElement('span');
  label.textContent = item.label;
  button.append(label, document.createElement('span'), document.createElement('small'));
  button.addEventListener('click', () => setReaction(item.id));
  return button;
}
function syncReactionRail() {
  if ($('read-view').hidden) return;
  const bar = document.querySelector('.reaction-bar');
  const header = document.querySelector('.site-header').getBoundingClientRect().height;
  const top = Math.max(bar.getBoundingClientRect().top,header + 16);
  bar.style.maxHeight = Math.max(68,Math.min($('reading').clientHeight,window.innerHeight - top - 16)) + 'px';
}
window.addEventListener('scroll',syncReactionRail,{passive:true});
window.addEventListener('resize',syncReactionRail);
const reactionObserver = new ResizeObserver(syncReactionRail);
for (const selector of ['.reading-shell', '.site-header', '#read-status']) {
  reactionObserver.observe(document.querySelector(selector));
}
function renderReactions() {
  if (!reactionLoaded || $('reaction-window').open) reactionRail = null;
  const rail = reactionRail ?? directReactions(reactionState.counts);
  if (reactionLoaded && !$('reaction-window').open) reactionRail = rail;
  $('reaction-refresh').disabled = reactionBusy;
  $('reaction-refresh').hidden = reactionLoaded;
  for (const [container, items] of [
    [$('reaction-buttons'), rail],
    [$('reaction-choices'), REACTIONS],
  ]) {
    if (container.children.length !== items.length ||
        items.some((item, i) => container.children[i].dataset.reactionId !== item.id)) {
      container.replaceChildren(...items.map(reactionButton));
    }
    items.forEach((item, i) => {
      const button = container.children[i];
      const selected = reactionState.selected.includes(item.id);
      const count = formatCount(reactionLoaded ? reactionState.counts[item.id] || 0 : null);
      button.setAttribute('aria-pressed', String(selected));
      button.setAttribute('aria-label', item.label + ' ' + (reactionLoaded ? count : '数を読み取り得ず'));
      button.setAttribute('aria-disabled', String(reactionBusy || !reactionLoaded));
      button.setAttribute('aria-busy', String(reactionBusy));
      button.lastElementChild.previousElementSibling.textContent = count;
      button.lastElementChild.textContent = reactionBusy ? '待つ' : selected ? '添へたり' : '';
    });
  }
  syncReactionRail();
}
$('reaction-add').addEventListener('click', () => {
  $('reaction-dialog-status').textContent = reactionLoaded ? '' : '心を読み直すべし。';
  $('reaction-window').showModal();
  renderReactions();
});
$('reaction-close').addEventListener('click', () => $('reaction-window').close());
$('reaction-window').addEventListener('close', () => $('reaction-add').focus({ preventScroll: true }));
$('reaction-refresh').addEventListener('click', async () => {
  if (!reactionBusy && reactionPostId) await loadReactions(reactionPostId);
});
function validReactions(data) {
  return data && data.counts && typeof data.counts === 'object' && !Array.isArray(data.counts)
    && Object.values(data.counts).every(count => Number.isSafeInteger(count) && count >= 0)
    && Array.isArray(data.selected) && data.selected.every(id => typeof id === 'string');
}
async function loadReactions(id) {
  const version = ++reactionVersion; reactionPostId = id; reactionBusy = true;
  reactionLoaded = false; renderReactions(); reactionMessage('読み直しつつ…');
  try {
    const data = await cloudRequest('/api/reactions?postId=' + encodeURIComponent(id));
    if (version !== reactionVersion || location.hash !== '#read-' + id) return;
    if (!validReactions(data)) throw new Error('invalid-response');
    reactionState = data; reactionLoaded = true; reactionMessage(''); return true;
  } catch {
    if (version === reactionVersion) reactionMessage('心を読み取り得ず。読み直すべし。');
  } finally { if (version === reactionVersion) { reactionBusy = false; renderReactions(); } }
}
async function setReaction(reactionId) {
  if (reactionBusy || !reactionPostId || !reactionLoaded) return;
  if (!currentUser) { openAuth('心を寄するには、先に入るべし。'); return; }
  const id = reactionPostId, owner = currentUser.id, version = ++reactionVersion;
  const active = !reactionState.selected.includes(reactionId);
  reactionBusy = true; renderReactions(); reactionMessage('留めつつ…');
  try {
    const data = await cloudRequest('/api/reactions', {method:'POST',body:JSON.stringify({postId:id,reactionId,active})});
    if (currentUser?.id !== owner) return;
    if (!validReactions(data)) throw new Error('invalid-response');
    const post = publicPosts.find(item => item.id === id);
    if (post) {
      postsVersion++; // An earlier list response may contain the old count.
      post.reaction_counts = data.counts;
      renderPosts();
      pageStatus('posts-status', '');
    }
    if (version !== reactionVersion || location.hash !== '#read-' + id) return;
    reactionState = data;
    reactionLoaded = true;
    const feedback = active ? '心を留めたり。' : '心を取り消したり。';
    if ($('reaction-window').open) reactionMessage(feedback);
    else { reactionMessage(''); notifyReader(feedback); }
    const count = Object.values(data.counts).reduce((sum,value)=>sum+value,0);
    for (const draft of [...draftStore.drafts]) if (draft.publishedPostId === id) persistDraft({...draft,reactionTotal:count});
    renderDrafts(); renderDraftDetails();
  } catch { if (version === reactionVersion) reactionMessage('心を留め得ず。読み直すべし。'); }
  finally { if (version === reactionVersion) { reactionBusy = false; renderReactions(); } }
}

// Keep the old single-draft entry intact; migrate only into the new collection.
try {
  const raw = localStorage.getItem(storageKey);
  const legacy = raw === null ? localStorage.getItem(legacyStorageKey) : null;
  const restored = raw !== null ? readDraftStore(raw)
    : legacy !== null ? migrateLegacyDraft(legacy, crypto.randomUUID(), new Date().toISOString()) : draftStore;
  if (!restored) throw new Error('invalid-storage');
  if (legacy !== null) localStorage.setItem(storageKey, JSON.stringify(restored));
  draftStore = restored;
} catch {
  storageAvailable = false;
  $('drafts-status').textContent = '留めし文を開き得ず。元の記録は改めず。器の備へを確かむべし。';
  $('drafts-status').dataset.state = 'error';
  $('new-draft').disabled = true;
}

// Keep the selected text and scroll position only for this tab and user.
const editingPositions = new Map();
function rememberEditor() {
  if (!activeDraftId || recoveringDraft) return;
  const field = lastFocusedField;
  const position = $('editor-fields').hidden ? selection : {
    field, start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection,
    left: field.scrollLeft, top: field.scrollTop,
  };
  editingPositions.set(activeDraftId, { ...position, bodyLeft: $('editor-fields').hidden && field === body ? position.left : body.scrollLeft });
}

function renderDrafts() {
  draftStore = excludeDeletedDrafts(draftStore);
  $('drafts').replaceChildren();
  $('empty-drafts').hidden = draftStore.drafts.length > 0 || !storageAvailable;
  const drafts = [...draftStore.drafts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const draft of drafts) {
    const row = document.createElement('article');
    row.className = 'draft-row';
    const link = document.createElement('a');
    link.className = 'draft-link';
    link.href = '#draft-' + draft.id;
    const heading = document.createElement('h2');
    heading.className = 'vertical';
    listingTitle(heading, draft.title.trim() || '名なき文');
    const excerpt = document.createElement('div');
    excerpt.className = 'vertical excerpt prose';
    if (draft.body) renderContent(excerpt, draft.body, 70);
    else excerpt.textContent = '白紙の文';
    const resume = document.createElement('span');
    resume.className = 'vertical read-more';
    resume.textContent = draft.publishedPostId ? '改む' : '書きつづく';
    const titleGroup = document.createElement('div');
    titleGroup.className = 'article-title';
    const author = document.createElement('p');
    author.className = 'author vertical';
    author.textContent = draft.publishedPostId ? '掲げし文' : draft.localBackup ? '手もとの控へ' : '下書き';
    author.classList.add('draft-state');
    if (draft.publishedPostId) author.classList.add('published');
    const details = document.createElement('p'); details.className = 'article-dates vertical'; details.textContent = draftDetails(draft);
    titleGroup.append(heading, author, details);
    link.append(titleGroup, excerpt, resume);
    row.append(link);
    if (currentUser) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'draft-delete';
      remove.dataset.draftId = draft.id;
      remove.textContent = '消す';
      remove.setAttribute('aria-label', '「' + (draft.title.trim() || '名なき文') + '」を消す');
      remove.addEventListener('click', () => openDeleteDialog(draft, remove));
      row.append(remove);
    }
    $('drafts').append(row);
  }
}
renderDrafts();

function deletionKey(id, key = storageKey) { return key + '.deleted.' + id; }
function draftWasDeleted(id, key = storageKey) {
  const marker = deletionKey(id, key);
  if (deletedOnDevice.has(marker)) return true;
  try { return localStorage.getItem(marker) === '1'; } catch { return false; }
}
function excludeDeletedDrafts(store, key = storageKey) {
  return { ...store, drafts: store.drafts.filter(draft => !draftWasDeleted(draft.id, key)) };
}
function discardDrafts(ids, key = storageKey) {
  for (const id of ids) {
    const marker = deletionKey(id, key);
    deletedOnDevice.add(marker);
    editingPositions.delete(id);
    try { localStorage.setItem(marker, '1'); } catch {}
  }
  try {
    const latest = readDraftStore(localStorage.getItem(key));
    if (latest) localStorage.setItem(key, JSON.stringify(excludeDeletedDrafts(latest, key)));
  } catch {}
  if (key !== storageKey) return;
  const cached = draftStore.drafts.find(draft => draft.id === activeDraftId);
  draftStore = excludeDeletedDrafts(draftStore);
  if (activeDraftId && draftWasDeleted(activeDraftId)) {
    if (cached?.localBackup || pendingSaves.has(activeDraftId)) hasUnsavedChanges = true;
    if (composing || publicationBusy) return; // Keep the live textarea through composition or a pending request.
    if (!recoveringDraft && hasUnsavedChanges) {
      recoveringDraft = true;
      hasUnsavedChanges = true;
      invalidateAssessment();
      closePreview(false);
      setFormatOpen(false);
      $('format-band').hidden = $('editor-options').hidden = true;
      $('document-info').hidden = true;
      $('deleted-editor').hidden = false;
      title.readOnly = body.readOnly = true;
      $('auth-logout').disabled = true;
      $('deleted-editor-status').textContent = '別の画面でこの文は消されたり。書きかけはここにあり。写し取りてから閉づべし。';
    } else if (!recoveringDraft) {
      leaveDeletedEditor();
    }
  }
  renderDrafts();
}

function leaveDeletedEditor() {
  activeDraftId = null;
  recoveringDraft = hasUnsavedChanges = false;
  title.value = body.value = '';
  title.readOnly = body.readOnly = false;
  $('format-band').hidden = $('editor-options').hidden = false;
  $('deleted-editor').hidden = true;
  $('auth-logout').disabled = false;
  $('navigation-status').hidden = true;
  invalidateAssessment();
  location.hash = '#write';
  route(false);
  pageStatus('drafts-status', 'この文は消されたり。');
}

$('copy-deleted').addEventListener('click', async () => {
  if (!recoveringDraft) return;
  try {
    await navigator.clipboard.writeText(title.value ? title.value + '\n\n' + body.value : body.value);
    if (recoveringDraft) $('deleted-editor-status').textContent = '書きかけを写したり。';
  } catch {
    if (!recoveringDraft) return;
    body.focus({ preventScroll: true });
    body.select();
    $('deleted-editor-status').textContent = '自ら写すべし。題と本文はそれぞれ選び取ることができる。';
  }
});
$('close-deleted').addEventListener('click', () => {
  if (recoveringDraft) { leaveDeletedEditor(); $('new-draft').focus(); }
});

window.addEventListener('storage', event => {
  const prefix = storageKey + '.deleted.';
  if (event.key?.startsWith(prefix) && event.newValue === '1') discardDrafts([event.key.slice(prefix.length)]);
});

let deletion = null;
function closeDeleteDialog() {
  if (deletion?.busy) return;
  const origin = deletion?.button;
  const id = deletion?.id;
  deletion = null;
  $('delete-window').close();
  const current = origin?.isConnected ? origin : [...document.querySelectorAll('.draft-delete')].find(button => button.dataset.draftId === id);
  (current || $('new-draft')).focus();
}
function deviceDraft(pending) {
  return readDraftStore(localStorage.getItem(pending.key))?.drafts.find(item => item.id === pending.id) || pending.draft;
}
function sameDraftText(a, b) { return a.title === b.title && a.body === b.body && JSON.stringify(a.tags || []) === JSON.stringify(b.tags || []); }
function describeBlankDraft(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return '白紙。書き始めし刻の記録なし。';
  const time = new Intl.DateTimeFormat('ja-JP', {timeZone:'Asia/Tokyo', hour:'numeric', minute:'numeric', second:'numeric', hourCycle:'h23'})
    .formatToParts(new Date(value));
  const number = type => formatCount(Number(time.find(part => part.type === type).value));
  return '白紙。書き始めし刻　' + formatJapaneseDate(value) + '　' + number('hour') + '時' + number('minute') + '分' + number('second') + '秒';
}
async function openDeleteDialog(draft, button) {
  const pending = { id: draft.id, owner: currentUser.id, key: storageKey, draft, button, snapshot: null, busy: false };
  deletion = pending;
  $('delete-cancel').disabled = false;
  $('delete-window').showModal();
  $('delete-cancel').focus();
  await refreshDeleteConfirmation(pending);
}
async function refreshDeleteConfirmation(pending, notice = '') {
  pending.snapshot = null;
  $('delete-confirm').disabled = true;
  $('delete-title').textContent = $('delete-identity').textContent = $('delete-scope').textContent = '';
  $('delete-status').textContent = '消ゆるものを確かめつつ…';
  try {
    let snapshot = await cloudRequest('/api/drafts?id=' + encodeURIComponent(pending.id));
    if (deletion !== pending || currentUser?.id !== pending.owner) return;
    const local = deviceDraft(pending);
    if (snapshot.scope === 'missing' && !local.cloudRevision) {
      snapshot = { scope: 'local', title: local.title, revision: 0,
        excerpt: Array.from(local.body.trim()).slice(0, 40).join(''), createdAt: local.createdAt };
    }
    if (snapshot.scope === 'deleted') {
      closeDeleteDialog();
      discardDrafts([pending.id]);
      pageStatus('drafts-status', 'この文は消されたり。');
      return;
    }
    const descriptions = {
      local: 'この手もとの下書きの控へを消す。元へ戻し得ず。',
      private: '名に結びし下書きと、この手もとの控へを消す。元へ戻し得ず。',
      published: '掲げし文、寄せられし心、元の下書きと、この手もとの控へを消す。元へ戻し得ず。',
    };
    if (!descriptions[snapshot.scope]) throw new Error('draft-not-found');
    pending.snapshot = snapshot;
    pending.device = local;
    $('delete-title').textContent = snapshot.title.trim() || '名なき文';
    $('delete-identity').textContent = snapshot.title.trim() ? '' : snapshot.excerpt.trim()
      ? '文のはじめ　' + snapshot.excerpt
      : describeBlankDraft(snapshot.createdAt || local.createdAt);
    if (local.localBackup && snapshot.scope !== 'local') {
      $('delete-identity').textContent += '\n手もとの控へ　' + (local.title.trim() || Array.from(local.body.trim()).slice(0, 24).join('') || '白紙');
    }
    $('delete-scope').textContent = descriptions[snapshot.scope];
    $('delete-status').textContent = notice;
    $('delete-confirm').disabled = false;
  } catch {
    if (deletion === pending) $('delete-status').textContent = '消ゆるものを確かめ得ず。窓を閉ぢ、読み直すべし。';
  }
}
$('delete-window').addEventListener('cancel', event => { event.preventDefault(); closeDeleteDialog(); });
$('delete-cancel').addEventListener('click', closeDeleteDialog);
$('delete-confirm').addEventListener('click', async () => {
  const pending = deletion;
  if (!pending?.snapshot || pending.busy || currentUser?.id !== pending.owner) return;
  const {scope, revision} = pending.snapshot;
  pending.busy = true;
  $('delete-cancel').disabled = $('delete-confirm').disabled = true;
  $('delete-status').textContent = '消しつつ…';
  try {
    if (!sameDraftText(pending.device, deviceDraft(pending))) {
      throw new Error('deletion-revision-changed');
    }
    const result = await cloudRequest('/api/drafts', {
      method: 'DELETE', body: JSON.stringify({ id: pending.id, scope, revision }),
    });
    if (result.id !== pending.id) throw new Error('invalid-response');
    pending.busy = false;
    if (pending.key === storageKey && activeDraftId === result.id) leaveDeletedEditor();
    discardDrafts([result.id], pending.key);
    removePublicPost(result.postId);
    closeDeleteDialog();
    if (currentUser?.id === pending.owner) {
      pageStatus('drafts-status', '文を消したり。');
      $('new-draft').focus();
    }
  } catch (error) {
    if (['deletion-revision-changed','deletion-scope-changed','draft-not-found'].includes(error.message)) {
      pending.busy = false;
      $('delete-cancel').disabled = false;
      $('delete-cancel').focus();
      await refreshDeleteConfirmation(pending, '文が改められたり。今の文を確かむべし。');
    } else {
      $('delete-status').textContent = '消えたるか確かめ得ず。もう一度試むべし。';
    }
  } finally {
    if (deletion === pending) {
      pending.busy = false;
      $('delete-cancel').disabled = false;
      $('delete-confirm').disabled = !pending.snapshot;
    }
  }
});

function persistDraft(draft) {
  if (draftWasDeleted(draft.id)) throw new Error('draft-deleted');
  if (!storageAvailable) throw new Error('storage-unavailable');
  // Merge the latest collection so editing another article in a second tab
  // does not overwrite drafts that were added since this tab was opened.
  const raw = localStorage.getItem(storageKey);
  const latest = raw === null ? draftStore : readDraftStore(raw);
  if (!latest) throw new Error('invalid-storage');
  const next = upsertDraft(excludeDeletedDrafts(latest), draft);
  localStorage.setItem(storageKey, JSON.stringify(next));
  draftStore = next;
}

function draftDetails(draft) {
  return '書き始めし日　' + (draft.createdAt ? formatJapaneseDate(draft.createdAt) : '記録なし')
    + '\n改めし日　' + formatJapaneseDate(draft.updatedAt) + '\n寄せられし心　' + formatCount(draft.reactionTotal);
}
function renderDraftDetails() {
  const draft = draftStore.drafts.find(item => item.id === activeDraftId);
  const published = draft?.publishedPostId;
  $('draft-details').textContent = draft ? (published ? '掲げし文　掲げ直すまでは前の文のままなり' : '下書き') + '\n' + draftDetails(draft) : '';
  $('public-version').hidden = !published;
  if (published) $('public-version').href = '#read-' + published;
  $('publish').textContent = published ? '掲げ直す' : '文を掲ぐ';
}
$('edit-delete').addEventListener('click', () => {
  if (!currentUser || recoveringDraft || composing || publicationBusy || pendingSaves.has(activeDraftId) || assessmentBusy) {
    status('しばし待ちて、改めて試むべし。');
    return;
  }
  if (hasUnsavedChanges && !saveDraft()) return;
  const draft = draftStore.drafts.find(item => item.id === activeDraftId);
  if (draft) openDeleteDialog(draft, $('edit-delete'));
});
document.addEventListener('click', event => {
  if (!$('document-info').contains(event.target)) $('document-info').open = false;
});

function loadDraft(draft) {
  setParallel(false);
  setFormatOpen(false);
  invalidateAssessment();
  checkStatus('');
  closePreview(false);
  activeDraftId = draft.id;
  editingRevision = draft.cloudRevision || 0;
  $('tag-form').hidden = true;
  $('tag-open').setAttribute('aria-expanded','false');
  setTags(draft.tags);
  syncSaveButton();
  title.value = draft.title;
  body.value = draft.body;
  title.scrollLeft = body.scrollLeft = 0;
  history.length = 0;
  historyIndex = -1;
  recordHistory();
  hasUnsavedChanges = false;
  lastFocusedField = body;
  selection = { field: body, start: 0, end: 0, direction: 'none', left: 0, top: 0 };
  status(); renderDraftDetails();
  if (editingRevision && !draft.localBackup) restoreAssessment(draft);
}

function dirty() {
  refreshParallel();
  invalidateAssessment();
  hasUnsavedChanges = true;
  status('文、まだ留めず。');
}
const history = [];
let historyIndex = -1;
function snapshot() {
  return { source: body.value, start: body.selectionStart, end: body.selectionEnd, left: body.scrollLeft, top: body.scrollTop };
}
function updateHistoryButtons() {
  $('undo').disabled = historyIndex < 1 || composing;
  $('redo').disabled = historyIndex >= history.length - 1 || composing;
}
function recordHistory() {
  if (composing) return;
  const current = snapshot();
  if (history[historyIndex]?.source !== current.source) {
    history.splice(historyIndex + 1);
    history.push(current);
    if (history.length > 100) history.shift();
    historyIndex = history.length - 1;
  } else history[historyIndex] = current;
  updateHistoryButtons();
}
recordHistory();
body.addEventListener('input', recordHistory);
function moveHistory(direction) {
  if (lastFocusedField !== body || body.disabled || $('editor-fields').hidden) return;
  if (recoveringDraft || composing || historyIndex + direction < 0 || historyIndex + direction >= history.length) return;
  history[historyIndex] = snapshot();
  historyIndex += direction;
  const value = history[historyIndex];
  body.value = value.source;
  body.focus({ preventScroll: true });
  body.setSelectionRange(value.start, value.end);
  body.scrollLeft = value.left;
  body.scrollTop = value.top;
  dirty();
  updateHistoryButtons();
  setFormatOpen(false);
}
$('undo').addEventListener('click', () => moveHistory(-1));
$('redo').addEventListener('click', () => moveHistory(1));
function formatSelection(command) {
  if (lastFocusedField !== body) return;
  if (recoveringDraft || composing || body.disabled || $('editor-fields').hidden) return;
  history[historyIndex] = snapshot();
  let result;
  try { result = applyFormat(body.value, body.selectionStart, body.selectionEnd, command); }
  catch (error) {
    setFormatOpen(true);
    $('format-note').textContent = error.message;
    placeFormatPanel();
    return;
  }
  body.value = result.source;
  body.focus({ preventScroll: true });
  body.setSelectionRange(result.start, result.end);
  revealSelection(body);
  dirty(); recordHistory();
  return true;
}
body.addEventListener('keydown', (event) => {
  if (composing || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return;
  const key = event.key.toLowerCase();
  if (key === 'z' || key === 'y') {
    event.preventDefault();
    moveHistory(key === 'y' || event.shiftKey ? 1 : -1);
    return;
  }
  const command = !event.shiftKey && ({b:'strong',i:'emphasis','`':'code'})[key];
  if (command) { event.preventDefault(); if (formatSelection(command)) setFormatOpen(false); }
});
for (const button of document.querySelectorAll('[data-format]')) {
  const shortcut = {strong:'B',emphasis:'I',code:'`'}[button.dataset.format];
  if (shortcut) {
    button.setAttribute('aria-label', button.textContent);
    button.title = 'Ctrl / ⌘ + ' + shortcut;
    button.setAttribute('aria-keyshortcuts', 'Control+' + shortcut + ' Meta+' + shortcut);
  }
  button.addEventListener('click', () => { if (formatSelection(button.dataset.format)) setFormatOpen(false); });
}
function preserveEditorFocus(event) {
  if (document.activeElement === title || document.activeElement === body) event.preventDefault();
}
$('format-toggle').addEventListener('pointerdown', preserveEditorFocus);
$('format-toggle').addEventListener('mousedown', preserveEditorFocus);
function syncFormatTarget() {
  $('format-toolbar').disabled = lastFocusedField !== body || composing || body.disabled;
  $('format-note').textContent = lastFocusedField === title ? '本文にて用ゐる' : '';
}
for (const trigger of $('format-toolbar').querySelectorAll('[aria-controls]')) {
  trigger.addEventListener('click', () => {
    const expand = trigger.getAttribute('aria-expanded') !== 'true';
    for (const button of $('format-toolbar').querySelectorAll('[aria-controls]')) {
      button.setAttribute('aria-expanded', String(expand && button === trigger));
    }
    placeFormatPanel();
    if (expand) $(trigger.getAttribute('aria-controls')).querySelector('button').focus();
  });
}
function setFormatOpen(open) {
  $('format-tools').hidden = !open;
  $('format-toggle').setAttribute('aria-expanded', String(open));
  $('format-toggle').textContent = open ? '道具を閉づ' : '道具を開く';
  if (open) {
    syncFormatTarget();
    placeFormatPanel();
  }
}
function placeFormatPanel() {
  const panel = $('format-tools');
  if (panel.hidden) return;
  const tabTop = $('format-toggle').getBoundingClientRect().top;
  const headerBottom = document.querySelector('.site-header').getBoundingClientRect().bottom;
  panel.style.maxWidth = Math.max(0, $('format-toggle').getBoundingClientRect().left
    - $('editor-fields').getBoundingClientRect().left) + 'px';
  const bottom = Math.min(innerHeight, $('editor-fields').getBoundingClientRect().bottom) - 8;
  const limit = bottom - panel.offsetHeight;
  const top = Math.max(headerBottom + 8, Math.min(tabTop, limit));
  const rect = body.getBoundingClientRect();
  const overlap = lastFocusedField === body && rect.top < top + panel.offsetHeight && rect.bottom > top;
  const offset = (overlap ? Math.max(top, limit) : top) - tabTop;
  panel.style.setProperty('--tool-panel-offset', offset + 'px');
}
window.addEventListener('scroll', placeFormatPanel, { passive: true });
window.addEventListener('resize', placeFormatPanel);
function returnToEditor() {
  const field = lastFocusedField;
  const left = field.scrollLeft;
  const top = field.scrollTop;
  field.focus({ preventScroll: true });
  field.scrollLeft = left;
  field.scrollTop = top;
}
$('format-toggle').addEventListener('click', event => {
  if (recoveringDraft || $('editor-fields').hidden) return;
  const open = $('format-tools').hidden;
  setFormatOpen(open);
  if (event.detail === 0) {
    if (open && !composing && lastFocusedField === body) {
      [...$('format-tools').querySelectorAll('button:enabled')].find(button => button.offsetWidth)?.focus({ preventScroll: true });
    }
    else if (!open && !composing) returnToEditor();
  }
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.isComposing || composing || $('format-tools').hidden
    || $('write-view').hidden || document.querySelector('dialog[open]')) return;
  event.preventDefault();
  setFormatOpen(false);
  returnToEditor();
});
title.addEventListener('input', dirty);
body.addEventListener('input', dirty);
for (const field of [title, body]) {
  field.addEventListener('focus', () => {
    lastFocusedField = field;
    syncFormatTarget();
    placeFormatPanel();
  });
  field.addEventListener('compositionstart', () => {
    composing = true;
    syncFormatTarget();
    for (const button of document.querySelectorAll('[data-format]')) button.disabled = true;
    updateHistoryButtons();
  });
  field.addEventListener('compositionend', () => {
    composing = false;
    syncFormatTarget();
    // Let the native input event commit the text, even if the tab stops painting.
    setTimeout(() => {
      for (const button of document.querySelectorAll('[data-format]')) button.disabled = false;
      if (activeDraftId && draftWasDeleted(activeDraftId)) { savePending = previewPending = routePending = false; discardDrafts([activeDraftId]); return; }
      recordHistory();
      if (savePending) { const cloud = savePending === 'cloud'; savePending = false; if (cloud) saveCloudDraft(); else saveDraft(); }
      if (previewPending) { previewPending = false; openPreview(); }
      if (routePending) { routePending = false; route(); }
    });
  });
}

function saveDraft() {
  if (composing) { savePending ||= 'device'; return false; }
  if (!activeDraftId) return false;
  try {
    status('下書きを留め中。', 'saving');
    persistDraft({ ...localSnapshot(), localBackup: true });
    hasUnsavedChanges = false;
    status('この手もとに下書きの控へを留めたり。', 'saved');
    return true;
  } catch {
    status('書き留め得ず。文はここに残れり。写し取りて守るべし。', 'error');
    return false;
  }
}
$('save').addEventListener('click', () => {
  if (!$('tag-form').hidden) {
    $('tag-form').requestSubmit();
    if (!$('tag-form').hidden) return;
  }
  return currentUser ? saveCloudDraft() : saveDraft();
});

// Native setSelectionRange does not reliably reveal a selection in a vertical
// textarea. Measure a temporary, invisible copy; never overlay or rewrite input.
function revealSelection(field) {
  const mirror = document.createElement('div');
  const style = getComputedStyle(field);
  for (const property of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle',
    'fontFeatureSettings', 'letterSpacing', 'lineHeight', 'writingMode',
    'textOrientation', 'textIndent', 'tabSize', 'wordBreak', 'overflowWrap',
    'whiteSpace', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']) {
    mirror.style[property] = style[property];
  }
  Object.assign(mirror.style, {
    position: 'fixed', top: '0', left: '0', visibility: 'hidden',
    pointerEvents: 'none', boxSizing: 'border-box', overflow: 'hidden',
    width: `${field.clientWidth}px`, height: `${field.clientHeight}px`,
  });
  const marker = document.createElement('span');
  marker.textContent = field.value.slice(field.selectionStart, field.selectionEnd) || '\u200b';
  mirror.append(document.createTextNode(field.value.slice(0, field.selectionStart)),
    marker, document.createTextNode(field.value.slice(field.selectionEnd)));
  document.body.append(mirror);
  try {
    const target = marker.getBoundingClientRect();
    const box = mirror.getBoundingClientRect();
    field.scrollLeft = target.left - box.left + target.width / 2 - field.clientWidth / 2;
    field.scrollTop = target.top - box.top + target.height / 2 - field.clientHeight / 2;
  } finally {
    mirror.remove();
  }
}

const sheet = document.querySelector('.writing-surface');
const wideSheet = matchMedia('(min-width: 1000px)');
let previewFrame = 0;
function setFocusMode(active) {
  document.body.classList.toggle('only-paper', active);
  $('focus-mode').setAttribute('aria-pressed', String(active));
  $('focus-mode').textContent = active ? '元に戻る' : '筆に集中す';
}
$('focus-mode').onclick = () => setFocusMode(!document.body.classList.contains('only-paper'));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented && !document.querySelector('dialog[open]')) setFocusMode(false);
});

function sourcePosition() {
  return Math.min(1, Math.abs(body.scrollLeft) / Math.max(1, body.scrollWidth - body.clientWidth));
}
function followSource(position) {
  const target = $('preview-reading');
  const max = target.scrollWidth - target.clientWidth;
  if (max <= 0 || position === 0 || position === 1) {
    target.scrollLeft = -position * max;
    return;
  }
  // Use parsed paragraph boundaries so omitted Markdown markers do not accumulate drift.
  const offset = position * body.value.length;
  const block = [...$('preview-body').querySelectorAll('[data-source-end]')]
    .find(node => Number(node.dataset.sourceEnd) >= offset);
  if (!block) { target.scrollLeft = -position * max; return; }
  const start = Number(block.dataset.sourceStart);
  const within = (offset - start) / Math.max(1, Number(block.dataset.sourceEnd) - start);
  const box = block.getBoundingClientRect();
  target.scrollLeft += box.right - target.getBoundingClientRect().right - within * box.width + position * target.clientWidth;
}
function refreshParallel() {
  if (!sheet.classList.contains('parallel') || composing) return;
  cancelAnimationFrame(previewFrame);
  previewFrame = requestAnimationFrame(() => {
    if (!sheet.classList.contains('parallel') || composing) return;
    $('preview-title').textContent = title.value || '（名なき文）';
    renderContent($('preview-body'), body.value);
    followSource(sourcePosition());
  });
}
function setParallel(active) {
  sheet.classList.toggle('parallel', active);
  $('parallel-mode').setAttribute('aria-pressed', String(active));
  $('parallel-mode').textContent = active ? '一面に戻す' : '並べて見る';
  if (!$('editor-fields').hidden) $('preview-panel').hidden = !active;
  if (active) {
    $('issues').replaceChildren();
    $('empty-preview').hidden = true;
    refreshParallel();
  }
}
$('parallel-mode').onclick = () => setParallel(!sheet.classList.contains('parallel'));
wideSheet.addEventListener('change', () => { if (!wideSheet.matches) setParallel(false); });
body.addEventListener('scroll', () => {
  if (sheet.classList.contains('parallel')) followSource(sourcePosition());
});
body.addEventListener('compositionend', refreshParallel);

function addPaging(id) {
  const area = $(id);
  const pages = document.createElement('div');
  pages.className = 'page-turn';
  pages.hidden = true;
  const next = document.createElement('button');
  const back = document.createElement('button');
  const count = document.createElement('span');
  count.className = 'vertical';
  const reading = id === 'reading';
  next.textContent = reading ? '続きへ' : '次の文へ';
  back.textContent = reading ? '前へ' : '前の文へ';
  for (const button of [next, back]) {
    button.type = 'button';
    button.setAttribute('aria-controls', id);
  }
  pages.append(back, count, next);
  area.closest('.workspace').querySelector('.page-heading-actions').append(pages);
  function update() {
    const max = area.scrollWidth - area.clientWidth;
    pages.hidden = !area.clientWidth || max <= 2;
    if (pages.hidden) return;
    const offset = Math.abs(area.scrollLeft);
    back.disabled = offset < 2;
    next.disabled = offset >= max - 2;
    if (reading) return;
    const edge = area.getBoundingClientRect().right;
    const rows = [...area.children];
    const index = rows.findIndex(row => row.getBoundingClientRect().left < edge - 32);
    const visible = rows.filter(row => row.getBoundingClientRect().right > edge - area.clientWidth + 32
      && row.getBoundingClientRect().left < edge - 32);
    const last = index + visible.length;
    count.textContent = formatCount(index + 1) + (visible.length > 1 ? '〜' + formatCount(last) : '') + '／' + formatCount(rows.length);
  }
  function turn(step) {
    const page = Math.max(48, area.clientWidth - 48);
    const edge = area.getBoundingClientRect().right;
    const padding = parseFloat(getComputedStyle(area).paddingRight);
    const distances = reading ? [] : [...area.children]
      .map(row => step * (edge - row.getBoundingClientRect().right - padding))
      .filter(delta => delta > 4);
    const distance = Math.min(...distances);
    area.scrollBy({left: -step * (distance <= area.clientWidth ? distance : page)});
  }
  next.onclick = () => turn(1);
  back.onclick = () => turn(-1);
  area.addEventListener('scroll', update, { passive: true });
  new ResizeObserver(update).observe(area);
  new MutationObserver(update).observe(area, { childList: true, subtree: true });
  document.fonts.ready.then(update);
}
for (const id of ['drafts', 'reading']) addPaging(id);
window.addEventListener('kobunlog:list-ready',renderPosts);

function closePreview(focus = true, locateIssue = false) {
  $('preview-panel').hidden = !sheet.classList.contains('parallel');
  $('editor-fields').hidden = false;
  $('format-band').hidden = recoveringDraft;
  $('preview-open').hidden = false;
  $('preview-close').hidden = true;
  for (const button of document.querySelectorAll('[data-format]')) button.disabled = composing;
  updateHistoryButtons();
  if (focus) {
    selection.field.setSelectionRange(selection.start, selection.end, selection.direction);
    selection.field.focus();
    if (locateIssue) {
      revealSelection(selection.field);
    } else {
      selection.field.scrollLeft = selection.left;
      selection.field.scrollTop = selection.top;
    }
  }
}

function openPreview() {
  const position = sourcePosition();
  setParallel(false);
  setFormatOpen(false);
  if (composing) {
    previewPending = true;
    return;
  }
  const field = lastFocusedField;
  selection = { field, start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection, left: field.scrollLeft, top: field.scrollTop };
  $('preview-title').textContent = title.value || '（名なき文）';
  const { issues } = renderContent($('preview-body'), body.value);
  $('empty-preview').hidden = body.value.length !== 0;
  $('issues').replaceChildren();
  for (const issue of issues) {
    const row = document.createElement('div');
    row.className = 'issue';
    const message = document.createElement('p');
    message.textContent = issue.message;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'このところを直す';
    button.addEventListener('click', () => {
      selection = { field: body, start: issue.start, end: issue.end, direction: 'forward', left: body.scrollLeft, top: body.scrollTop };
      closePreview(true, true);
    });
    row.append(message, button);
    $('issues').append(row);
  }
  $('editor-fields').hidden = true;
  $('format-band').hidden = true;
  $('preview-open').hidden = true;
  $('preview-panel').hidden = false;
  $('preview-close').hidden = false;
  for (const button of document.querySelectorAll('[data-format], #undo, #redo')) button.disabled = true;
  followSource(position);
  $('preview-close').focus();
}
$('preview-open').addEventListener('click', openPreview);
$('preview-close').addEventListener('click', () => closePreview());

$('new-draft').addEventListener('click', async () => {
  if (!currentUser) { openAuth('文を書くには、先に入るべし。'); return; }
  if (composing || !storageAvailable) return;
  try {
    const now = new Date().toISOString();
    const draft = { id: crypto.randomUUID(), title: '', body: '', createdAt: now, updatedAt: now, reactionTotal: 0 };
    persistDraft(draft);
    location.hash = '#draft-' + draft.id;
    route(false);
    await saveCloudDraft();
  } catch {
    $('drafts-status').textContent = '新しき文を留め得ず。先の文は残れり。器の空きを確かむべし。';
    $('drafts-status').dataset.state = 'error';
  }
});

const cloudErrors = {
  'draft-deleted': 'この文は消されたり。',
  'usage-unavailable': '使ふときの定め、いまだ整はず。預かる者に告ぐべし。',
  'publication-unavailable': '文を掲げ得ず。下書きは残れり。',
  'not-configured': '控への置きどころの備へなし。備へを整へ、開き直すべし。',
  'login-required': '先に入り口より入るべし。',
  'invalid-profile': '名は漢字・ひらがな・かたかなにて、一つより三十までとす。同じ名もよし。',
  'email-taken': 'この宛ては、既に記されしものなり。別の宛てを用ゐるべし。',
  'invalid-email': '宛てには半角の英字・数字と @ . + などのしるしを記すべし。',
  'same-email': '今と同じ宛てなり。',
  'code-required': '便りの確かめは期限切れ、または使ひ済みなり。改めて便りを送るべし。',
  'invalid-link': 'この便りを確かめ得ず。送信した同じ窓にて開くか、便りを送り直すべし。',
  'invalid-code': '数が違ふか、期限過ぎたり。便りを確かむべし。',
  'code-send-failed': '確かめの便りを送り得ず。時を置きて試むべし。',
  'password-change-failed': '合ひことばを改め得ず。便りを送り直し、改めて確かむべし。',
  'email-change-failed': '宛てを改め得ず。確かめの便りと宛てを見返すべし。',
  'profiles-unavailable': '名を留むる仕組み、いまだ整はず。預かる者に告ぐべし。',
  'weak-password': '八つ以上とし、半角の英字と数字 を交ふべし。',
  'auth-failed': '入り得ず。宛てと合ひことば、便りの確かめを見返すべし。',
  'invalid-credentials': '宛てと八字以上の合ひことばを記すべし。',
  'auth-limit': '入り口、今は混み合へり。しばし待つべし。',
  'revision-conflict': '別の留めし文あり。上書きできず。今の文はこの手もとに残れり。',
  'storage-unavailable': '名に結びて留め得ず。この手もとの控へは残れり。',
  'connection-error': '控への置きどころにつながらず。この手もとの控へは残れり。',
};
async function cloudRequest(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
    cache: 'no-store',
    signal: AbortSignal.timeout(60000),
  });
  let data;
  try { data = await response.json(); } catch { throw new Error('connection-error'); }
  if (!response.ok) throw new Error(data.error || 'connection-error');
  return data;
}
function cloudMessage(error) { return cloudErrors[error.message] || cloudErrors['connection-error']; }
function localSnapshot() {
  const cached = draftStore.drafts.find(item=>item.id===activeDraftId);
  const same = cached && sameDraftText(cached, {title:title.value,body:body.value,tags:draftTags});
  return { ...cached, id: activeDraftId, title: title.value, body: body.value, tags:draftTags,
    updatedAt: same ? cached.updatedAt : new Date().toISOString(), cloudRevision: editingRevision };
}
async function fetchCloudDrafts() {
  const requestedUser = currentUser?.id;
  const requestedStorage = storageKey;
  const result = await cloudRequest('/api/drafts');
  // An old response must never enter another account's local cache.
  if (!requestedUser || currentUser?.id !== requestedUser || storageKey !== requestedStorage) return false;
  if (result.deletedDrafts?.length) discardDrafts(result.deletedDrafts, requestedStorage);
  let merged = excludeDeletedDrafts(readDraftStore(localStorage.getItem(requestedStorage)) || draftStore);
  for (const remote of result.drafts) {
    // An open editor keeps the revision it actually read, even if a list refresh finishes late.
    if (draftWasDeleted(remote.id) || remote.id === activeDraftId || pendingSaves.has(remote.id)) continue;
    const cached = merged.drafts.find((item) => item.id === remote.id);
    if (cached?.cloudRevision > remote.revision) continue;
    const same = cached && sameDraftText(cached, remote);
    // Retain a different local backup rather than silently replacing prose.
    const advanced = cached && remote.revision > (cached.cloudRevision || 0);
    if (advanced && !same && (cached.localBackup || !cached.cloudRevision)) {
      // Preserve a diverged local copy without rebasing it onto another device's revision.
      merged = upsertDraft(merged, {
        id: crypto.randomUUID(), title: cached.title, body: cached.body, tags:cached.tags, updatedAt: cached.updatedAt,
        createdAt: cached.createdAt || cached.updatedAt, localBackup: true, cloudRevision: 0,
      });
      pageStatus('drafts-status', '別の所にて改まりたり。手もとの控へは別の文に残せり。');
    }
    if (!cached || same || advanced) merged = upsertDraft(merged, {
      id: remote.id, title: remote.title, body: remote.body, tags:remote.tags,
      updatedAt: remote.updated_at, cloudRevision: remote.revision,
      createdAt: remote.created_at || cached?.createdAt || null, reactionTotal: remote.reaction_total ?? null, publishedPostId: remote.post_id || null,
    });
    else merged = upsertDraft(merged, { ...cached, reactionTotal: remote.reaction_total ?? null, publishedPostId: remote.post_id || null, createdAt: remote.created_at || cached.createdAt || null });
  }
  localStorage.setItem(requestedStorage, JSON.stringify(merged));
  draftStore = merged;
  renderDrafts(); renderDraftDetails();
  return true;
}
async function changeUser(user, navigate = true) {
  if ((currentUser?.id || null) === (user?.id || null)) {
    currentUser = user;
    renderDrafts();
    if (user) await fetchCloudDrafts();
    return;
  }
  if (pendingSaves.size) await Promise.all(pendingSaves.values());
  if (activeDraftId && !draftWasDeleted(activeDraftId) && hasUnsavedChanges) persistDraft({ ...localSnapshot(), localBackup: true });
  const nextStorageKey = guestStorageKey + (user ? '.user.' + user.id : '');
  const raw = localStorage.getItem(nextStorageKey);
  const restored = raw === null ? { version: 2, drafts: [] } : readDraftStore(raw);
  if (!restored) throw new Error('storage-unavailable');
  invalidateAssessment();
  currentUser = user;
  if (reactionPostId) loadReactions(reactionPostId);
  editingPositions.clear();
  storageKey = nextStorageKey;
  draftStore = excludeDeletedDrafts(restored);
  activeDraftId = null;
  hasUnsavedChanges = false;
  title.value = body.value = '';
  $('auth-open').hidden = Boolean(user);
  $('account-menu').hidden = !user;
  if (!user) {
    hideAccount();
    $('cat-list').replaceChildren();
    $('cat-drafts').replaceChildren();
    $('cat-form').reset();
    categoryChanged = () => false;
  }
  $('cloud-refresh').hidden = renderedHash !== '#write';
  $('cloud-state').textContent = '';
  renderDrafts();
  if (navigate) location.hash = '#write';
  if (user) await fetchCloudDrafts();
}
const authWindow = $('auth-window');
let sessionRestored = false;
let authMode = 'login';
let authBusy = false;
let confirmationSent = false;
$('auth-back').addEventListener('click', () => setAuthMode('login'));
function authStatus(message, state = '') {
  $('auth-status').hidden = !message;
  $('auth-status').textContent = message;
  $('auth-status').tabIndex = message ? 0 : -1;
  $('auth-status').dataset.state = state;
}
function updatePasswordChecks() {
  const checks = passwordRequirements($('auth-password').value);
  for (const key of ['length', 'letter', 'number', 'characters']) $('password-' + key).checked = checks[key];
}
function setAuthMode(mode) {
  if (authBusy) return;
  authMode = mode;
  confirmationSent = false;
  $('auth-window').querySelector('.auth-modes').hidden = false;
  $('auth-mode-login').hidden = mode === 'login';
  $('auth-mode-signup').hidden = mode === 'signup';
  $('password-rules').hidden = mode !== 'signup';
  $('auth-name-column').hidden = mode !== 'signup';
  $('username-help').hidden = mode !== 'signup';
  $('auth-name').disabled = mode !== 'signup';
  $('auth-form').querySelector('.account-columns').hidden = false;
  $('auth-help').hidden = false;
  $('auth-submit').hidden = false;
  $('auth-back').hidden = true;
  $('auth-heading').textContent = mode === 'signup' ? '名を記す' : '入り口';
  $('auth-password').autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
  $('auth-submit').textContent = mode === 'signup' ? '名を記す' : '入る';
  authStatus('');
  updatePasswordChecks();
}
$('auth-mode-login').addEventListener('click', () => setAuthMode('login'));
$('auth-mode-signup').addEventListener('click', () => setAuthMode('signup'));
$('auth-password').addEventListener('input', updatePasswordChecks);
$('auth-email').addEventListener('input', () => $('auth-email').setCustomValidity(''));

$('password-toggle').addEventListener('click', () => {
  const showing = $('auth-password').type === 'password';
  $('auth-password').type = showing ? 'text' : 'password';
  $('password-toggle').textContent = showing ? '隠す' : '見る';
  $('password-toggle').setAttribute('aria-pressed', String(showing));
});
function openAuth(message = '') {
  setAuthMode('login');
  authStatus(message);
  authWindow.showModal();
  $('auth-email').focus();
}
$('auth-refresh').addEventListener('click', async () => {
  if (authBusy) return;
  authBusy = true; $('auth-refresh').disabled = true; $('auth-refresh').setAttribute('aria-busy','true'); authStatus('読み直しつつ…');
  try {
    const result = await cloudRequest('/api/auth');
    if (result.user) { await changeUser(result.user,false); authBusy = false; closeAuth(); }
    else authStatus('入り口を読み直したり。', 'saved');
  } catch(error) { authStatus(cloudMessage(error),'error'); }
  finally { authBusy = false; $('auth-refresh').disabled = false; $('auth-refresh').setAttribute('aria-busy','false'); }
});
$('auth-open').addEventListener('click', () => openAuth());
function closeAuth() {
  if (authBusy) return;
  $('auth-password').value = '';
  $('auth-password').type = 'password';
  $('password-toggle').textContent = '見る';
  $('password-toggle').setAttribute('aria-pressed', 'false');
  updatePasswordChecks();
  authWindow.close();
  if (!currentUser && ['#account', '#categories'].includes(renderedHash)) location.replace('/#list');
}
$('auth-close').addEventListener('click', closeAuth);
authWindow.addEventListener('cancel', (event) => { event.preventDefault(); closeAuth(); });
async function authenticate() {
  if (authBusy || confirmationSent) return;
  const email = emailInput($('auth-email').value);
  if (!email) { authStatus('宛てには半角の英字・数字と @ . + などのしるしを記すべし。', 'error'); $('auth-email').focus(); return; }
  if (!/^[A-Za-z0-9]{8,256}$/.test($('auth-password').value)) { authStatus('合ひことばは半角の英字・数字のみ。八つより二百五十六までとす。', 'error'); $('auth-password').focus(); return; }
  const profile = authMode === 'signup' ? displayNameInput($('auth-name').value) : null;
  if (authMode === 'signup' && !profile) {
    authStatus('名は漢字・ひらがな・かたかなにて、一つより三十までとす。同じ名もよし。', 'error');
    return;
  }
  if (authMode === 'signup' && !Object.values(passwordRequirements($('auth-password').value)).every(Boolean)) {
    authStatus('合ひことばの定めを、すべて満たすべし。', 'error');
    $('auth-password').focus();
    return;
  }
  authBusy = true;
  const action = authMode;
  for (const id of ['auth-submit', 'auth-mode-login', 'auth-mode-signup', 'auth-close', 'auth-refresh', 'auth-email', 'auth-password', 'auth-name', 'auth-back', 'password-toggle']) $(id).disabled = true;
  $('auth-form').setAttribute('aria-busy', 'true');
  $('auth-submit').textContent = action === 'signup' ? '便りを送りつつ…' : '入り口にて確かめつつ…';
  authStatus(action === 'signup' ? '名と宛てを確かめ、確かめの便りを送る。' : '宛てと合ひことばを確かめ中。');
  try {
    if (action === 'signup') {
      const capability = await cloudRequest('/api/auth');
      if (!capability.supportsJapaneseNames) throw new Error('profiles-unavailable');
    }
    const result = await cloudRequest('/api/auth', { method: 'POST', body: JSON.stringify({
      action, email, password: $('auth-password').value, ...(profile ? { displayName: profile.displayName } : {}),
    }) });
    if (result.confirmationRequired) {
      $('auth-password').value = '';
      updatePasswordChecks();
      confirmationSent = true;
      $('auth-window').querySelector('.auth-modes').hidden = true;
      $('auth-form').querySelector('.account-columns').hidden = true;
      $('password-rules').hidden = $('auth-help').hidden = $('auth-submit').hidden = true;
      $('auth-back').hidden = false;
      $('auth-heading').textContent = '便りを送りたり';
      authStatus('確かめの便りを送りたり。届きし便りの道しるべを開き、ここに戻りて「入る」を選ぶべし。届かぬ折は、迷惑便りも確かむべし。', 'saved');
      return;
    }
    await changeUser(result.user);
    authBusy = false;
    closeAuth();
    $('drafts-status').textContent = '';
    notifyReader(action === 'signup' ? '名を記して入りたり。' : '入りたり。');
  } catch (error) {
    authStatus(cloudMessage(error), 'error');
  } finally {
    authBusy = false;
    for (const id of ['auth-submit', 'auth-mode-login', 'auth-mode-signup', 'auth-close', 'auth-refresh', 'auth-email', 'auth-password', 'auth-name', 'auth-back', 'password-toggle']) $(id).disabled = false;
    $('auth-name').disabled = authMode !== 'signup';
    $('auth-form').setAttribute('aria-busy', 'false');
    $('auth-submit').textContent = authMode === 'signup' ? '名を記す' : '入る';
  }
}
$('auth-form').addEventListener('submit', (event) => { event.preventDefault(); authenticate(); });
$('auth-logout').addEventListener('click', async () => {
  if (composing || $('auth-logout').disabled) return;
  if (!accountPage.hidden && !canLeaveAccount(() => $('auth-logout').click())) return;
  if ($('cat-form').getAttribute('aria-busy') === 'true') return;
  if (categoryChanged() && !allowDiscard(() => $('auth-logout').click())) return;
  $('auth-logout').disabled = true;
  $('auth-logout').textContent = '出でつつ…';
  try {
    if (pendingSaves.size) await Promise.all(pendingSaves.values());
    if (activeDraftId && !draftWasDeleted(activeDraftId) && hasUnsavedChanges) persistDraft({ ...localSnapshot(), localBackup: true });
    await cloudRequest('/api/auth', { method: 'POST', body: JSON.stringify({ action: 'logout' }) });
    await changeUser(null);
  } catch (error) {
    if (!accountPage.hidden) accountStatus(cloudMessage(error), 'error');
    else {
      pageStatus('navigation-status', cloudMessage(error), true);
      $('navigation-status').hidden = false;
    }
  }
  finally { $('auth-logout').disabled = false; $('auth-logout').textContent = '出づ'; }
});
for (const id of ['auth-name','auth-email','auth-password','account-name','account-email','account-password']) {
  $(id).addEventListener('paste', event => {
    if (/[\r\n]/u.test(event.clipboardData?.getData('text') || '')) {
      event.preventDefault();
      if (id.startsWith('auth-')) authStatus('改行を交ふべからず。');
      else accountStatus('改行を交ふべからず。');
    }
  });
}
let accountReadVersion = 0;
let accountBusy = false;
let passwordPhase = 'start';
function accountStatus(message, state = '') { $('account-status').textContent = message; $('account-status').dataset.state = state; $('account-status').tabIndex = message ? 0 : -1; }
function syncPasswordAvailability() {
  $('account-password').disabled = accountBusy || passwordPhase !== 'new';
  $('account-password').tabIndex = passwordPhase === 'new' ? 0 : -1;
}
function passwordStage(phase) {
  passwordPhase = phase;
  $('account-password').readOnly = phase !== 'new';
  $('account-password').parentElement.hidden = phase !== 'new';
  $('account-instructions').hidden = phase === 'new';
  syncPasswordAvailability();
  $('account-password').value = '';
  $('account-password').type = 'password';
  $('account-password-toggle').hidden = phase !== 'new';
  $('account-password-toggle').textContent = '見る';
  $('account-password-label').textContent = '合ひことば';
  $('account-password-action').textContent = phase === 'new' ? '改む' : phase === 'waiting' ? '送り直す' : '便りを送る';
}
async function accountAction(action, values = {}) {
  if (accountBusy) return null;
  accountBusy = true;
  for (const node of $('account-window').querySelectorAll('button,textarea,input')) node.disabled = true;
  $('account-window').setAttribute('aria-busy','true');
  accountStatus('確かめつつ…');
  try { return await cloudRequest('/api/account',{method:'POST',body:JSON.stringify({action,...values})}); }
  catch(error) {
    if (['code-required','password-change-failed'].includes(error.message)) passwordStage('start');
    accountStatus(cloudMessage(error),'error'); return null;
  } finally {
    accountBusy = false;
    for (const node of $('account-window').querySelectorAll('button,textarea,input')) node.disabled = false;
    syncPasswordAvailability();
    $('account-window').setAttribute('aria-busy','false');
  }
}
let accountReturn = '#list';
let accountField = '';
let accountOriginal = '';
const accountPage = $('account-window');

function showAccountField(field = '') {
  const previous = accountField;
  accountField = field;
  passwordStage('start');
  accountStatus('');
  $('account-options').hidden = Boolean(field);
  $('account-editor').hidden = !field;
  for (const column of accountPage.querySelectorAll('[data-field]')) {
    column.hidden = column.dataset.field !== field;
  }
  $('account-name').value = field === 'name' ? currentUser.displayName || '' : '';
  $('account-email').value = field === 'email' ? currentUser.email || '' : '';
  if (field) {
    const input = $('account-' + field);
    accountOriginal = input.value;
    (field === 'password' ? $('account-password-action') : input).focus();
  } else {
    accountOriginal = '';
    const email = currentUser?.email || '';
    $('account-current-name').textContent = currentUser?.displayName || '';
    $('account-current-email').textContent = email ? email.slice(0, 1) + '•••@' + email.split('@').pop() : '';
    if (previous) accountPage.querySelector('[data-setting="' + previous + '"]').focus();
  }
}
function accountChanged() {
  return accountField && $('account-' + accountField).value !== accountOriginal;
}
let discardAction;
let categoryReturn = '#write';
let categoryChanged = () => false;
function allowDiscard(action) {
  if ($('leave-window').open) return false;
  discardAction = action;
  $('leave-window').showModal();
  return false;
}
$('stay').onclick = () => $('leave-window').close();
$('discard-edit').onclick = () => {
  $('leave-window').close();
  categoryChanged = () => false;
  if (!accountPage.hidden) showAccountField();
  discardAction?.();
};
function canLeaveAccount(retry) {
  return !accountBusy && (!accountChanged() || allowDiscard(retry));
}
function hideAccount() {
  accountReadVersion++;
  accountPage.hidden = true;
  showAccountField();
}
async function refreshAccount() {
  const userId = currentUser?.id;
  const version = ++accountReadVersion;
  $('account-refresh').hidden = $('account-options').hidden = true;
  accountStatus('読み込みつつ…');
  try {
    const result = await cloudRequest('/api/account');
    if (currentUser?.id !== userId || version !== accountReadVersion) return;
    currentUser = result.user;
    showAccountField();
    renderDrafts();
  } catch (error) {
    if (version !== accountReadVersion) return;
    $('account-refresh').hidden = false;
    accountStatus(cloudMessage(error), 'error');
  }
}
async function openAccount() {
  if (!currentUser) {
    if (sessionRestored) {
      location.replace('#list');
      openAuth('先に入るべし。');
    }
    return;
  }
  if (!accountPage.hidden) return;
  accountPage.hidden = false;
  document.title = '名の定め — 古文録';
  $('account-heading').focus();
  await refreshAccount();
}
function closeAccount() {
  if (!canLeaveAccount(closeAccount)) return;
  hideAccount();
  location.replace(accountReturn);
}
window.addEventListener('beforeunload', event => {
  if (accountChanged()) { event.preventDefault(); event.returnValue = true; }
});
for (const button of accountPage.querySelectorAll('[data-setting]')) {
  button.addEventListener('click', () => showAccountField(button.dataset.setting));
}
$('account-cancel').addEventListener('click', () => {
  if (canLeaveAccount(() => showAccountField())) showAccountField();
});
$('account-close').addEventListener('click', closeAccount);
$('account-refresh').addEventListener('click', refreshAccount);
for (const menu of [$('account-menu'), $('header-tools')]) {
  document.addEventListener('click', event => {
    if (!menu.contains(event.target) || event.target.closest('a,button')) menu.open = false;
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  });
}
$('account-rename').addEventListener('click',async()=>{
  const displayName = $('account-name').value;
  if (!displayNameInput(displayName)) {accountStatus('名は漢字・ひらがな・かたかなにて、一つより三十までとす。同じ名もよし。','error');return;}
  const result=await accountAction('rename',{displayName});
  if(result){accountReadVersion++;currentUser=result.user;showAccountField();renderDrafts();loadPublicPosts();accountStatus('名を改めたり。','saved');}
});
$('account-email-save').addEventListener('click',async()=>{
  const email=emailInput($('account-email').value);
  if(!email){accountStatus('宛てには半角の英字・数字と @ . + などのしるしを記すべし。','error');return;}
  const result=await accountAction('email',{email});
  if(result) { showAccountField(); accountStatus('確かめの便りを送りたり。届きし便りより確かむべし。確かめ終ふるまでは、元の宛てを用ゐる。','saved'); }
});
$('account-password-action').addEventListener('click',async()=>{
  if(passwordPhase!=='new'){
    const result = await accountAction('password-link');
    if(result){passwordStage('waiting');accountStatus('確かめの便りを送りたり。同じブラウザにて便りの道しるべを開くべし。','saved');}
    return;
  }
  const password=$('account-password').value;
  if(!Object.values(passwordRequirements(password)).every(Boolean)){accountStatus('合ひことばは半角の英字・数字のみ。八つ以上とし、よその国の字と数を交ふべし。','error');return;}
  const result=await accountAction('password',{password});
  if(result){showAccountField();accountStatus('合ひことばを改めたり。','saved');}
});
async function completePasswordLink() {
  const url = new URL(location.href);
  if(url.searchParams.get('recovery')!=='1') return;
  const code = url.searchParams.get('code');
  // Remove one-time codes before any subsequent navigation or message.
  window.history.replaceState(null,'',url.pathname + '#write');
  route(false);
  if(!currentUser){openAuth('先に入り直し、確かめの便りを送り直すべし。');return;}
  accountReturn = '#write';
  window.history.replaceState(null, '', '/#account');
  await openAccount();
  route(false);
  if (accountPage.hidden) return;
  $('account-refresh').hidden = true;
  showAccountField('password');
  if(!code){accountStatus(cloudErrors['invalid-link'],'error');return;}
  const result = await accountAction('password-verify',{code});
  if(result){passwordStage('new');accountStatus('便りを確かめたり。五分のうちに新たな合ひことばを記すべし。','saved');$('account-password').focus();}
}
$('account-password-toggle').addEventListener('click',()=>{const show=$('account-password').type==='password';$('account-password').type=show?'text':'password';$('account-password-toggle').textContent=show?'隠す':'見る';});

$('cloud-refresh').addEventListener('click', async () => {
  const requestedUser = currentUser?.id;
  $('cloud-refresh').disabled = true;
  $('cloud-refresh').setAttribute('aria-busy','true');
  $('drafts-status').textContent = '下書きを読み直しつつ…';
  try {
    if (currentUser) {
      if (await fetchCloudDrafts() && $('drafts-status').textContent === '下書きを読み直しつつ…') {
        pageStatus('drafts-status','下書きを読み直したり。');
      }
    }
    else { const restored = readDraftStore(localStorage.getItem(storageKey) || JSON.stringify(draftStore)); if (!restored) throw new Error('storage-unavailable'); draftStore = restored; renderDrafts(); pageStatus('drafts-status','下書きを読み直したり。'); }
  }
  catch (error) { if (currentUser?.id === requestedUser) $('drafts-status').textContent = cloudMessage(error); }
  finally { $('cloud-refresh').disabled = false; $('cloud-refresh').setAttribute('aria-busy','false'); }
});
function syncSaveButton() {
  const saving = pendingSaves.has(activeDraftId);
  $('save').disabled = saving;
  $('save').setAttribute('aria-busy', String(saving));
}
async function saveCloudDraft() {
  if (recoveringDraft) return null;
  if (!currentUser) { status(cloudErrors['login-required'], 'error'); return null; }
  if (!activeDraftId) { status('先に文を開くべし。', 'error'); return null; }
  if (draftWasDeleted(activeDraftId)) { discardDrafts([activeDraftId]); return null; }
  if (composing) {
    savePending = 'cloud';
    status('仮名の改めを終へてより、名に結びて留む。');
    return null;
  }
  if (pendingSaves.has(activeDraftId)) {
    const pending = localSnapshot();
    const saved = await pendingSaves.get(pending.id);
    if (activeDraftId !== pending.id || !sameDraftText(pending, localSnapshot())) return null;
    if (saved?.id === pending.id && sameDraftText(saved, pending)) return saved;
    return saveCloudDraft();
  }
  const snapshot = localSnapshot();
  try { persistDraft({ ...snapshot, localBackup: true }); }
  catch (error) {
    if (error.message === 'draft-deleted') discardDrafts([snapshot.id]);
    else status('手もとに書き留め得ず。文はここに残れり。', 'error');
    return null;
  }
  status('下書きを留め中。', 'saving');
  const task = (async () => {
    try {
      const result = await cloudRequest('/api/drafts', { method: 'POST', body: JSON.stringify({
        id: snapshot.id, title: snapshot.title, body: snapshot.body, tags:snapshot.tags, expectedRevision: snapshot.cloudRevision,
      }) });
      const inEditor = activeDraftId === snapshot.id;
      // Always advance the base revision; preserve text typed during the save.
      const current = draftStore.drafts.find((item) => item.id === snapshot.id) || snapshot;
      if (inEditor) editingRevision = result.draft.revision;
      const latest = inEditor ? localSnapshot() : current;
      const unchanged = sameDraftText(latest, snapshot);
      persistDraft({ ...latest, localBackup: !unchanged, cloudRevision: result.draft.revision, createdAt: result.draft.created_at || latest.createdAt || null, ...(unchanged ? {updatedAt:result.draft.updated_at || latest.updatedAt} : {}) });
      renderDraftDetails();
      if (unchanged && inEditor) {
        hasUnsavedChanges = false;
        status('名に結びて下書きを留めたり。', 'saved');
      } else if (activeDraftId === snapshot.id) status('先の文は留めたり。今の書き直しは、改めて留むべし。');
      return unchanged ? result.draft : null;
    } catch (error) {
      if (error.message === 'draft-deleted') discardDrafts([snapshot.id]);
      else if (activeDraftId === snapshot.id) status(cloudMessage(error), 'error');
      return null;
    } finally {
      pendingSaves.delete(snapshot.id);
      syncSaveButton();
    }
  })();
  pendingSaves.set(snapshot.id, task);
  syncSaveButton();
  return task;
}
async function restoreSession() {
  try {
    const result = await cloudRequest('/api/auth');
    if (result.user) await changeUser(result.user, false);
    else if (!result.configured) $('cloud-state').textContent = cloudErrors['not-configured'];
  } catch (error) { $('cloud-state').textContent = cloudMessage(error); }
}

// The current text is checked only after explicit action and an owned save.
let assessmentController = null;
let assessmentVersion = 0;
let assessmentBusy = false;
let highlightIssues = [];
let approvedArticle = null;
let checkedArticle = null;
function rememberAssessment(article, result) {
  checkedArticle = article;
  approvedArticle = isPublicationApproved(result) ? article : null;
  $('assessment-open').dataset.checked = approvedArticle ? 'yes' : 'review';
}
async function restoreAssessment(draft) {
  const version = assessmentVersion;
  try {
    const result = await cloudRequest('/api/assessment', {
      method:'POST', body:JSON.stringify({draftId:draft.id,revision:draft.cloudRevision,cachedOnly:true}),
    });
    if (version !== assessmentVersion || activeDraftId !== draft.id || assessmentBusy ||
        draft.title !== title.value || draft.body !== body.value) return;
    rememberAssessment(draft, result);
    if (!approvedArticle) showReview(assessmentHighlights(result.passages), false);
    else checkStatus(result.exemption ? '歌のみ・投稿可' : '投稿可', 'saved');
  } catch {
    // A lookup cannot start a paid assessment or block local editing.
  }
}
const assessmentErrors = {
  'not-configured': '古きことばを確かむる鍵が未備へなり。',
  'empty-input': '先に本文を書くべし。',
  'input-too-long': '題は百六十字、本文は五千字まで。',
  'too-many-passages': '区切り多し。文を分けて確かむべし。',
  'invalid-syntax': '囲みの書きざまを見返すべし。',
  'no-target': '確かむべき古きことばなし。',
  'provider-auth': '古きことばの確かめに接続できず。鍵を確かむべし。',
  quota: '古きことばの確かめ、使へる数を超えたり。',
  busy: 'しばし待ちて、改めて確かむべし。',
  'daily-limit': '今日の確かめは五度まで。日を改めて試むべし。',
  'monthly-limit': 'この月の確かめは尽きたり。月を改めて試むべし。',
  'invalid-response': '結果を正しく受け取れず。',
  'connection-error': '確かめ得ず。下書きは留めたり。改めて試むべし。',
};
function checkStatus(message, state = '') {
  $('check-status').hidden = !message;
  $('check-actions').replaceChildren();
  if ($('check-message').textContent !== message) $('check-message').textContent = message;
  $('check-status').dataset.state = state;
  if (state === 'error') notifyReader('確認できず');
  $('check-status').scrollLeft = 0;
}
function showReview(issues, publish, syntax = '') {
  highlightIssues = [title, body].flatMap(field =>
    mergeIssueRanges(field.value, issues.filter(issue => issue.field === field.id))
      .map(range => ({ ...range, field: field.id })));
  syncHighlights();
  const count = highlightIssues.length;
  const prefix = (publish ? '文を掲げず。' : '') + syntax;
  const summary = syntax ? '囲みを見直す' : count ? '要確認　' + formatCount(count) + 'か所' : '文全体を見直すべし。';
  checkStatus((publish ? '文を掲げず。' : '') + summary, 'warning');
  if (assessmentBusy) notifyReader((publish ? '未公開　' : '') + summary);
  if (!count) return;
  let current = -1;
  const controls = [];
  function add(label, destination) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => {
      if (composing || assessmentBusy || publicationBusy) return;
      const index = destination();
      const issue = highlightIssues[index];
      if (!issue) return;
      current = index;
      $('check-message').textContent = prefix + '見直すところ　' + formatCount(index + 1) + '／' + formatCount(count);
      const field = $(issue.field);
      selection = { ...issue, field, direction: 'forward', left: field.scrollLeft, top: field.scrollTop };
      closePreview(true, true);
      moveHighlight(field);
      updateControls();
    });
    controls.push({ button, destination });
    $('check-actions').append(button);
  }
  function updateControls() {
    for (const { button, destination } of controls) {
      button.disabled = destination() < 0 || destination() >= count;
    }
  }
  add('初めへ', () => 0);
  if (count > 1) {
    add('前へ', () => current - 1);
    add('次へ', () => current + 1);
  }
  updateControls();
}
function moveHighlight(field) {
  const content = $(field.id + '-highlights').firstElementChild;
  if (content) content.style.transform = `translate(${-field.scrollLeft}px, ${-field.scrollTop}px)`;
}
function syncHighlights() {
  for (const field of [title, body]) {
    const layer = $(field.id + '-highlights');
    const ranges = mergeIssueRanges(field.value, highlightIssues.filter(issue=>issue.field===field.id));
    layer.replaceChildren(); layer.hidden = ranges.length === 0;
    if (!ranges.length) continue;
    const text = document.createElement('div'); text.className = 'highlight-text';
    const computed = getComputedStyle(field);
    for (const key of ['fontFamily','fontSize','fontWeight','fontStyle','fontSynthesis','fontStretch','fontKerning','fontFeatureSettings','letterSpacing','lineHeight','writingMode','textOrientation','direction','textTransform','paddingTop','paddingRight','paddingBottom','paddingLeft','tabSize','wordBreak','overflowWrap','whiteSpace']) text.style[key] = computed[key];
    for (const key of ['lineBreak','textIndent','fontVariant','fontVariationSettings','wordSpacing','textRendering','textSpacingTrim','textAutospace']) text.style[key] = computed[key];
    layer.style.left = field.clientLeft + 'px';
    layer.style.top = field.clientTop + 'px';
    layer.style.width = text.style.width = field.clientWidth + 'px';
    layer.style.height = text.style.height = field.clientHeight + 'px';
    let position = 0;
    for (const {start,end} of ranges) {
      text.append(document.createTextNode(field.value.slice(position,start)));
      const mark = document.createElement('mark'); mark.textContent = field.value.slice(start,end); text.append(mark); position = end;
    }
    text.append(document.createTextNode(field.value.slice(position)));
    if (field.value.endsWith('\n')) text.append(document.createTextNode('\u200b'));
    layer.append(text); moveHighlight(field);
  }
}
const highlightResize = new ResizeObserver(syncHighlights);
for (const field of [title, body]) {
  highlightResize.observe(field);
  field.addEventListener('scroll', () => moveHighlight(field), { passive: true });
  field.addEventListener('scrollend', () => moveHighlight(field));
}
document.fonts.ready.then(syncHighlights);
document.fonts.addEventListener('loadingdone', syncHighlights);
function setCheckBusy(busy) {
  assessmentBusy = busy;
  $('assessment-open').disabled = busy || publicationBusy;
  $('tag-open').disabled = busy || publicationBusy || recoveringDraft;
  $('tag-open').hidden = recoveringDraft;
  $('publish').disabled = busy || publicationBusy;
  if (busy) $('save-status').textContent = '';
  $('assessment-open').setAttribute('aria-busy', String(busy && !publicationBusy));
}
function invalidateAssessment() {
  approvedArticle = checkedArticle = null;
  delete $('assessment-open').dataset.checked;
  const hadResult = highlightIssues.length > 0 || Boolean($('check-message').textContent);
  assessmentVersion++;
  assessmentController?.abort();
  assessmentController = null;
  highlightIssues = [];
  syncHighlights();
  setCheckBusy(false);
  checkStatus(hadResult ? '未確認' : '');
}
function lockPublication(locked) {
  title.disabled = body.disabled = locked;
  for (const button of document.querySelectorAll('[data-format], #undo, #redo, #auth-logout')) button.disabled = locked || composing;
  if (!locked) updateHistoryButtons();
}
async function checkArticle(publish = false) {
  if (recoveringDraft || composing || assessmentBusy || publicationBusy) return;
  if (!$('tag-form').hidden) {
    $('tag-form').requestSubmit();
    if (!$('tag-form').hidden) return;
  }
  if (publish && !title.value.trim()) { checkStatus('先に題を記すべし。', 'error'); title.focus(); return; }
  if (!body.value.trim()) { checkStatus(assessmentErrors['empty-input'], 'error'); return; }
  if (!currentUser) {
    if (saveDraft()) openAuth('古きことばを確かむるには、先に入るべし。下書きはこの手もとに残れり。');
    return;
  }
  const reuseChecked = publish && checkedArticle?.id === activeDraftId &&
    checkedArticle.title === title.value && checkedArticle.body === body.value;
  const stored = draftStore.drafts.find(draft => draft.id === activeDraftId);
  const canSkipSave = editingRevision > 0 && stored?.cloudRevision === editingRevision &&
    !stored.localBackup && !hasUnsavedChanges && !pendingSaves.has(activeDraftId) && sameDraftText(stored,localSnapshot());
  publicationBusy = publish;
  lockPublication(publish);
  $('publish').disabled = publish;
  $('publish').setAttribute('aria-busy', String(publish));
  closePreview(false);
  lockPublication(publish);
  const article = { id: activeDraftId, title: title.value, body: body.value };
  const version = ++assessmentVersion;
  const controller = new AbortController();
  assessmentController = controller;
  highlightIssues = [];
  syncHighlights();
  checkStatus(publish ? '投稿中' : '確認中');
  setCheckBusy(true);
  let saved;
  try {
    saved = canSkipSave ? {revision:editingRevision} : await saveCloudDraft();
    if (version !== assessmentVersion || activeDraftId !== article.id) return;
    if (!saved) {
      checkStatus('下書きの留めを確かむべし。文は未確認なり。', 'error');
      return;
    }
    const response = await fetch(publish ? '/api/publish' : '/api/assessment', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ draftId: article.id, revision: saved.revision, cachedOnly: reuseChecked }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
    });
    if (version !== assessmentVersion || article.title !== title.value || article.body !== body.value) return;
    const result = await response.json();
    if (version !== assessmentVersion || activeDraftId !== article.id || article.title !== title.value || article.body !== body.value) return;
    if (!response.ok) {
      if (result.error === 'assessment-missing') {
        checkStatus('記録なし。再確認を', 'warning');
        $('assessment-open').removeAttribute('data-checked');
        return;
      }
      if (result.error === 'revision-required') {
        rememberAssessment(article, result);
        return showReview(assessmentHighlights(result.passages), publish);
      }
      if (result.error === 'invalid-syntax') return showReview(result.issues || [], publish, assessmentErrors[result.error]);
      checkStatus(assessmentErrors[result.error] || cloudErrors[result.error] || '古きことばを確かめ得ず。', 'error');
      return;
    }
    if (!Array.isArray(result.passages)) throw new Error('invalid-response');
    rememberAssessment(article, result);
    if (publish && result.post) {
      const current = draftStore.drafts.find(item => item.id === article.id);
      if (current) {
        current.publishedPostId = result.post.id;
        try { persistDraft(current); } catch { /* The server already published the saved version. */ }
        renderDraftDetails();
      }
      checkStatus('公開済', 'saved');
      notifyReader('文を掲げたり');
      const link = document.createElement('a'); link.href = '#read-' + result.post.id; link.textContent = '掲げし文を読む';
      $('check-actions').append(link);
      loadPublicPosts();
      return;
    }
    if (!isPublicationApproved(result)) return showReview(assessmentHighlights(result.passages), publish);
    if (publish) return checkStatus(assessmentErrors['invalid-response'], 'error');
    const verdict = result.exemption === 'poem-only-v1' ? '歌のみ・投稿可' : '投稿可';
    checkStatus(verdict, 'saved');
    notifyReader(verdict);
  } catch {
    if (version === assessmentVersion) checkStatus(saved ? assessmentErrors['connection-error']
      : '下書きを留め得ず。文は未確認なり。', 'error');
  } finally {
    if (assessmentController && assessmentController !== controller) return;
    publicationBusy = false;
    lockPublication(false);
    $('publish').disabled = false;
    renderDraftDetails();
    $('publish').setAttribute('aria-busy', 'false');
    if (activeDraftId && draftWasDeleted(activeDraftId)) discardDrafts([activeDraftId]);
    if (version === assessmentVersion) {
      assessmentController = null;
      setCheckBusy(false);
    }
  }
}
$('assessment-open').addEventListener('click', () => checkArticle());
$('publish').addEventListener('click', () => checkArticle(true));

const guideWindow = $('guide-window');
const guidePages = [
  ['文をひらく', '「書く」より「わが文」を開くべし。「新しく書く」は白紙より始む。下書きは「書きつづく」、掲げし文は「改む」より開くべし。'],
  ['文を探す', '題・文のことば・作者の名を記し、辞書の絵を押すべし。公開札を選べば、同じ札の文をたどれる。'],
  ['栞と共有', '文を読みつつ「栞」を押せば、この端末に印を残す。名を替へても印は残る。「共有」は文のありかを人に伝ふるものなり。'],
  ['公開札', '「公開札」にて札を読点で区切り、八枚まで付けられる。文を掲ぐれば人に見ゆ。「文の類」は己のみ見るものなり。'],
  ['文の類', '「わが文」より「文の類」を開き、「類を加ふ」にて名を付け、文を選びて留むべし。'],
  ['筆に集中す', '用紙の縁の「筆に集中す」にて用紙のみを広げ、「元に戻る」にて戻る。広き画面にては「並べて見る」にて書きつつ見返すべし。'],
  ['古文の確かめ', '「投稿可」なら題と文を改めぬ限り確かめ直さず。見直すところあらば「初めへ」「次へ」にて印をたどるべし。掲げし文は「掲げ直す」まで改まらず。'],
  ['文をたどる', '縦の文は右より左へ続く。本文のみ左右へたどるべし。この手引きは「次の頁へ」にてめくる。'],
  ['文の書きざま', '用紙の縁の「道具を開く」より出す。ことばを選びて道具を用ふべし。「道具を閉づ」よりしまふ。「見返す」にてさまを見る。'],
  ['今のことば', '今のことばは %%ことば%% と囲むべし。一囲み五十字まで。囲みを続けて置くべからず。'],
  ['歌を添ふ', '歌は //歌// と囲むべし。句ごとに行を改めば、段を付けて見ゆ。五つの句は、下の二つを一段上ぐ。'],
  ['文を書き留む', '書き改めてこの巻の別の画面へ移れば、この手もとに控へを留む。名に結びて留むるには「下書きを留む」を押し、「保存済」と出るを確かむべし。古文の確かめは一日五度まで。同じ文の確かめ直しは数へず。'],
];
$('guide-refresh').addEventListener('click', renderGuide);
let guidePage = 0;
function renderGuide() {
  $('guide-title').textContent = guidePages[guidePage][0];
  $('guide-text').textContent = currentUser?.jevUnlimited ? guidePages[guidePage][1].replace('古文の確かめは一日五度まで。', 'この名では古文の確かめに数の限りなし。') : guidePages[guidePage][1];
  $('guide-position').textContent = formatCount(guidePage + 1) + '／' + formatCount(guidePages.length);
  $('guide-previous').disabled = guidePage === 0;
  $('guide-next').disabled = guidePage === guidePages.length - 1;
  $('guide-page').scrollLeft = 0;
}
for (const button of document.querySelectorAll('.guide-open')) {
  button.addEventListener('click', () => {
    renderGuide();
    guideWindow.showModal();
    $('guide-page').focus();
  });
}
function closeGuide() { guideWindow.close(); $('header-tools').querySelector('summary').focus(); }
$('guide-close').addEventListener('click', closeGuide);
guideWindow.addEventListener('cancel', (event) => { event.preventDefault(); closeGuide(); });
for (const [id, direction] of [['guide-previous', -1], ['guide-next', 1]]) {
  $(id).addEventListener('click', () => {
    guidePage = Math.max(0, Math.min(guidePages.length - 1, guidePage + direction));
    renderGuide();
    $('guide-page').focus();
  });
}

function route(focus = true) {
  if (composing) { routePending = true; return; }
  const path = location.pathname.replace(/\/$/, '');
  const adminDraft = /^\/admin\/posts\/([a-zA-Z0-9-]+)$/.exec(path);
  const hash = location.hash || (adminDraft ? '#draft-' + adminDraft[1] :
    path === '/admin/posts' ? '#write' : path === '/admin/categories' ? '#categories' : '#list');
  if (deletion?.busy && hash !== renderedHash) { window.history.replaceState(null, '', renderedHash); return; }
  if (deletion && hash !== renderedHash) closeDeleteDialog();
  if (!accountPage.hidden && hash !== '#account') {
    if (!canLeaveAccount(() => { location.hash = hash; })) { window.history.replaceState(null, '', '/#account'); return; }
    hideAccount();
  }
  if (renderedHash === '#categories') {
    if (hash === '#categories' && (categoryChanged() || $('cat-form').getAttribute('aria-busy') === 'true')) {
      window.history.replaceState(null, '', '/admin/categories');
      return;
    }
    if (hash !== '#categories' && ($('cat-form').getAttribute('aria-busy') === 'true' ||
        (categoryChanged() && !allowDiscard(() => { location.hash = hash; })))) {
      window.history.replaceState(null, '', '/admin/categories');
      return;
    }
    categoryChanged = () => false;
  }
  if (hash === '#categories' && renderedHash !== hash) categoryReturn = renderedHash === '#account' ? '#account' : '#write';
  if (hash === '#account' && renderedHash && renderedHash !== hash) accountReturn = renderedHash === '#categories' ? '#write' : renderedHash;
  if (publicationBusy && hash !== renderedHash) { window.history.replaceState(null, '', renderedHash); return; }
  const match = /^#read-([a-f0-9-]{36})$/i.exec(hash);
  readingVersion++;
  const requestedId = /^#draft-([a-zA-Z0-9-]+)$/.exec(hash)?.[1];
  if (activeDraftId && draftWasDeleted(activeDraftId)) {
    if (hash !== renderedHash) window.history.replaceState(null, '', renderedHash);
    discardDrafts([activeDraftId]);
    return;
  }
  if (hash !== renderedHash) $('navigation-status').hidden = true;
  if (activeDraftId && requestedId !== activeDraftId) rememberEditor();
  if (activeDraftId && hasUnsavedChanges && requestedId !== activeDraftId) {
    if (!saveDraft()) {
      window.history.replaceState(null, '', renderedHash || '#draft-' + activeDraftId);
      return;
    }
    notifyReader('端末に控えたり');
  }
  if (requestedId && !currentUser && sessionRestored) {
    window.history.replaceState(null, '', '/admin/posts');
    route(false);
    openAuth('文を書くには、先に入るべし。');
    return;
  }
  const draft = requestedId && !draftWasDeleted(requestedId) ? draftStore.drafts.find((item) => item.id === requestedId) : null;
  const writing = Boolean(draft && currentUser);
  const account = hash === '#account';
  const categories = hash === '#categories';
  const author = /^#author-([a-f0-9-]{36})$/i.exec(hash)?.[1] || '';
  if (!match && authorAnchor !== author) {
    filters = {};
    $('find-word').value = $('find-tag').value = '';
    nextOffset = null;
    authorAnchor = author;
    publicPosts = [];
    postsLoaded = false;
    renderPosts();
    $('articles').scrollLeft = 0;
    $('list-heading').textContent = author ? '作者の文' : '文ども';
    loadPublicPosts();
  }
  const drafts = hash === '#write' || Boolean(requestedId && !draft);
  const enteringDraft = writing && activeDraftId !== draft.id;
  if (enteringDraft) loadDraft(draft);
  if (!writing) {
    if (activeDraftId) invalidateAssessment();
    activeDraftId = null;
    setFocusMode(false);
    setParallel(false);
    renderDrafts();
  }
  $('document-info').open = false;
  $('document-info').hidden = recoveringDraft;
  $('account-menu').open = false;
  if (requestedId && !draft && storageAvailable && sessionRestored) {
    pageStatus('drafts-status', draftWasDeleted(requestedId) ? 'この文は消されたり。' : 'この文は見つからず。文どもより選ぶべし。');
  }
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (!account && !categories && (link.dataset.nav === 'write') === (writing || drafts)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('drafts-back').hidden = !(writing || match || author || categories);
  $('drafts-back').textContent = writing || categories ? 'わが文へ' : match && authorAnchor ? '作者の文へ' : '文どもへ';
  $('drafts-back').href = writing || categories ? '#write' : match && authorAnchor ? '#author-' + authorAnchor : '#list';
  if (categories && categoryReturn === '#account') {
    $('drafts-back').textContent = '名の定めへ';
    $('drafts-back').href = '#account';
  }
  $('posts-refresh').hidden = writing || drafts || account || categories;
  $('cloud-refresh').hidden = !drafts;
  $('list-view').hidden = writing || drafts || account || categories || Boolean(match);
  $('drafts-view').hidden = !drafts;
  $('write-view').hidden = !writing;
  if (enteringDraft && editingPositions.has(draft.id)) {
    const saved = editingPositions.get(draft.id);
    lastFocusedField = saved.field;
    saved.field.setSelectionRange(saved.start, saved.end, saved.direction);
    saved.field.scrollLeft = saved.left;
    saved.field.scrollTop = saved.top;
    body.scrollLeft = saved.bodyLeft;
  }
  $('read-view').hidden = !match;
  if (requestedId && !sessionRestored) { pageStatus('drafts-status','名を確かめつつ…'); $('empty-drafts').hidden = true; }
  else if ($('drafts-status').textContent === '名を確かめつつ…') pageStatus('drafts-status','');
  if (match) {
    loadPost(match[1]);
    $('reading').scrollLeft = 0;
  }
  document.title = `${writing ? '書く' : drafts ? 'わが文' : match ? '文を読む' : '文ども'} — 古文録`;
  const admin = requestedId ? '/admin/posts/' + requestedId : drafts ? '/admin/posts' : categories ? '/admin/categories' : '';
  if (admin && (location.pathname !== admin || location.hash)) window.history.replaceState(null, '', admin + location.search);
  else if (!admin && path.startsWith('/admin/')) window.history.replaceState(null, '', '/' + location.search + hash);
  renderedHash = hash;
  $('categories-view').hidden = !categories;
  if (account && currentUser) openAccount();
  if (categories) showCategories();
  if ((account || categories) && !currentUser && sessionRestored && !authWindow.open) openAuth('先に入り口より入るべし。');
  if (categories || account) document.title = (categories ? '分類' : '名の定め') + ' — 古文録';
  if (focus && !account && !authWindow.open) $('main').focus();
}
window.addEventListener('popstate', () => route());
window.addEventListener('hashchange', () => {
  if (location.hash && location.hash !== renderedHash) route();
});
document.querySelector('.skip').addEventListener('click', (event) => {
  event.preventDefault();
  $('main').focus();
});
window.addEventListener('beforeunload', (event) => {
  if (hasUnsavedChanges || categoryChanged()) {
    event.preventDefault();
    event.returnValue = '';
  }
});
route(false);
restoreSession().then(() => { sessionRestored = true; route(false); return completePasswordLink(); });
loadPublicPosts();

// Let sticky navigation and anchor targets track the actual wrapped header.
const siteHeader = document.querySelector('.site-header');
function syncHeaderHeight() {
  document.documentElement.style.setProperty('--header-height', siteHeader.getBoundingClientRect().height + 'px');
  placeFormatPanel();
}
syncHeaderHeight();
new ResizeObserver(syncHeaderHeight).observe(siteHeader);

async function showCategories() {
  const panel = $('categories-view');
  const form = $('cat-form');
  const status = $('cat-status');
  const list = $('cat-list');
  const name = $('cat-name');
  const choices = $('cat-drafts');
  const add = $('cat-add');
  const reload = $('cat-reload');
  const owner = currentUser?.id;
  const version = panel.dataset.load = String(Number(panel.dataset.load || 0) + 1);
  const current = () => !panel.hidden && panel.dataset.load === version && currentUser?.id === owner;
  panel.hidden = false;
  panel.scrollLeft = 0;
  form.hidden = true;
  form.reset();
  for (const control of form.elements) control.disabled = false;
  add.hidden = false;
  choices.replaceChildren();
  list.replaceChildren();
  add.disabled = true;
  reload.disabled = false;
  reload.hidden = true;
  reload.onclick = showCategories;
  if (!owner) {
    status.textContent = sessionRestored ? '先に入るべし。' : '名を確かめつつ…';
    return;
  }
  status.textContent = '類を読みつつ…';
  let data;
  try {
    data = await cloudRequest('/api/categories');
  } catch (error) {
    if (current()) reload.hidden = false;
    if (current()) status.textContent = error.message === 'login-required' ? '入り直すべし。' : '類を読み得ず。読み直すべし。';
    return;
  }
  if (!current()) return;

  function render(message = '') {
    categoryChanged = () => false;
    form.hidden = true;
    list.hidden = add.hidden = false;
    add.disabled = reload.disabled = false;
    status.textContent = message || (data.categories.length ? '' : '類いまだなし。');
    list.replaceChildren();
    for (const category of data.categories) {
      const row = document.createElement('div');
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.textContent = '改む';
      edit.setAttribute('aria-label', category.name + 'を改む');
      edit.onclick = () => editCategory(category, edit);
      const quantity = document.createElement('small');
      quantity.textContent = '文　' + formatCount(category.draftIds.length);
      row.append(category.name, edit, quantity);
      for (const id of category.draftIds) {
        const draft = data.drafts.find(item => item.id === id);
        if (!draft) continue;
        const link = document.createElement('a');
        link.href = '#draft-' + draft.id;
        listingTitle(link, draft.title || '題なし');
        row.append(link);
      }
      list.append(row);
    }
  }

  function editCategory(category, trigger) {
    if (!current()) return;
    list.hidden = add.hidden = true;
    form.hidden = false;
    status.textContent = '';
    name.value = category.name;
    choices.replaceChildren(data.drafts.length ? 'この類に入るる文' : '文いまだなし。');
    const selected = new Set(category.draftIds);
    for (const draft of data.drafts) {
      const label = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.name = 'draft';
      check.value = draft.id;
      check.checked = selected.has(draft.id);
      const text = document.createElement('span');
      listingTitle(text, draft.title || '題なし');
      label.append(check, text);
      choices.append(label);
    }
    const fingerprint = () => JSON.stringify([name.value, new FormData(form).getAll('draft')]);
    const initial = fingerprint();
    categoryChanged = () => !form.hidden && initial !== fingerprint();
    $('cat-close').onclick = () => {
      if (categoryChanged() && !allowDiscard(() => $('cat-close').click())) return;
      categoryChanged = () => false;
      form.hidden = true;
      add.hidden = list.hidden = false;
      status.textContent = '';
      trigger.focus();
    };
    name.focus();
    form.onsubmit = async event => {
      event.preventDefault();
      if (!current() || reload.disabled) return;
      if (!name.value.trim() || [...name.value.trim()].length > 64) {
        status.textContent = '名は一字より六十四字までとす。';
        name.focus();
        return;
      }
      const body = JSON.stringify({ ...category, name: name.value, draftIds: new FormData(form).getAll('draft') });
      form.setAttribute('aria-busy', 'true');
      reload.disabled = true;
      for (const control of form.elements) control.disabled = true;
      status.textContent = '留めつつ…';
      try {
        const result = await cloudRequest('/api/categories', { method: 'POST', body });
        if (!current()) return;
        if (category.id) Object.assign(category, result.category);
        else data.categories.push(result.category);
        render('留めたり。');
        if (!panel.hidden) add.focus();
      } catch (error) {
        if (current()) status.textContent = ({
          'duplicate-category': '同じ名の類あり。',
          'revision-conflict': '類か文か、改まりたり。読み直すべし。',
          'login-required': '入り直すべし。',
        })[error.message] || '留め得ず。再び試むべし。';
      } finally {
        if (current()) {
          form.removeAttribute('aria-busy');
          reload.disabled = false;
          for (const control of form.elements) control.disabled = false;
        }
      }
    };
  }
  add.onclick = () => editCategory({ name: '', draftIds: [] }, add);
  render();
}

if (!reactNotice && 'serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch(() => {
    // Normal online reading and writing remain available without a worker.
    console.warn('古文録を端末に備へ得ず。');
  });
}
const installButton = $('install-app');
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installButton.hidden = false;
  installButton.onclick = async () => {
    installButton.hidden = true;
    await event.prompt();
    installButton.onclick = null;
  };
});
window.addEventListener('appinstalled', () => { installButton.hidden = true; });
function connectivity() {
  $('offline-notice').hidden = navigator.onLine;
}
window.addEventListener('offline', connectivity);
window.addEventListener('online', () => {
  connectivity();
  if (!currentUser && !activeDraftId && !authWindow.open) restoreSession().then(() => route(false));
  if (!$('list-view').hidden) loadPublicPosts();
});
connectivity();
