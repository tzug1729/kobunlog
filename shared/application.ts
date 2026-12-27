import { REACTIONS, topReactions } from './reactions.ts';
import {
  validTags,
  parseContent,
  excerptContent,
  assessmentHighlights,
  isPublicationApproved,
  applyFormat,
  readDraftStore,
  migrateLegacyDraft,
  upsertDraft,
  passwordRequirements,
  mergeIssueRanges,
  displayNameInput,
  emailInput,
  createSaveFeedback,
  formatJapaneseDate,
  formatCount,
} from './content.ts';

import type { View } from '../app/application';
import type {
  Draft,
  DraftStore,
  AssessmentResult,
  ContentNode,
  FormatCommand,
  SaveState,
} from './content.ts';
type Commands = Parameters<View['commands']>[0];
type User = { id: string; displayName?: string; email?: string; jevUnlimited?: boolean };
type Post = Pick<Draft, 'id' | 'title' | 'body' | 'tags'> & {
  coverImageKey?: string;
  author_name: string;
  published_at: string;
  updated_at: string;
  reaction_counts: Record<string, number>;
};
type RemoteDraft = Pick<Draft, 'id' | 'title' | 'body' | 'tags'> & {
  revision: number;
  updated_at: string;
  created_at?: string;
  reaction_total?: number;
  post_id?: string;
};
type Filters = { q?: string; tag?: string; saved?: boolean };
type ReactionState = { counts: Record<string, number>; selected: string[] };
type DeleteSnapshot = {
  scope: 'private' | 'published' | 'missing' | 'deleted' | 'local';
  title: string;
  excerpt: string;
  revision: number;
  createdAt?: string | null;
};
type Deletion = {
  id: string;
  owner: string;
  key: string;
  draft: Draft;
  button: HTMLElement;
  snapshot: DeleteSnapshot | null;
  busy: boolean;
  device?: Draft;
};
type Events = WindowEventMap &
  DocumentEventMap &
  HTMLElementEventMap & {
    beforeinstallprompt: Event & { prompt: () => Promise<void> };
    appinstalled: Event;
    loadingdone: Event;
  };
function errorCode(error: unknown) {
  return error instanceof Error ? error.message : '';
}

export function mountApplication(view: View | null = null) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  function listen<K extends keyof Events>(
    target: EventTarget,
    type: K,
    action: (event: Events[K]) => void,
    options?: AddEventListenerOptions,
  ) {
    target.addEventListener(type, action as EventListener, { ...options, signal });
  }
  // The two renderers share form controls and native dialog IDs.
  type ControlIds = {
    a: 'drafts-back' | 'read-back' | 'read-author' | 'public-version' | 'write-back';
    button:
      | 'auth-open'
      | 'auth-logout'
      | 'posts-refresh'
      | 'cloud-refresh'
      | 'install-app'
      | 'bookmarks'
      | 'find-submit'
      | 'clear-filter'
      | 'bookmark'
      | 'share'
      | 'reaction-refresh'
      | 'new-draft'
      | 'copy-deleted'
      | 'close-deleted'
      | 'preview-open'
      | 'preview-close'
      | 'assessment-open'
      | 'cover-open'
      | 'cover-clear'
      | 'tag-open'
      | 'edit-delete'
      | 'publish'
      | 'save'
      | 'focus-mode'
      | 'parallel-mode'
      | 'undo'
      | 'redo'
      | 'tag-add'
      | 'tag-close'
      | 'cat-add'
      | 'cat-reload'
      | 'cat-close'
      | 'stay'
      | 'discard-edit'
      | 'delete-cancel'
      | 'delete-confirm'
      | 'auth-close'
      | 'auth-refresh'
      | 'password-toggle'
      | 'auth-submit'
      | 'auth-back'
      | 'auth-mode-login'
      | 'auth-forgot'
      | 'auth-mode-signup'
      | 'account-close'
      | 'account-refresh'
      | 'account-rename'
      | 'account-email-save'
      | 'account-password-action'
      | 'account-password-toggle'
      | 'account-cancel'
      | 'guide-close'
      | 'guide-refresh'
      | 'guide-previous'
      | 'guide-next'
      | 'notice-close';
    details: 'account-menu' | 'header-tools';
    form: 'find-form' | 'tag-form' | 'cat-form' | 'auth-form';
    input:
      | 'find-word'
      | 'find-tag'
      | 'cat-name'
      | 'auth-name'
      | 'auth-email'
      | 'auth-password'
      | 'password-length'
      | 'password-letter'
      | 'password-number'
      | 'password-characters'
      | 'account-name'
      | 'account-email'
      | 'account-password'
      | 'share-link';
    fieldset: 'format-toolbar';
    dialog:
      | 'tag-window'
      | 'leave-window'
      | 'delete-window'
      | 'auth-window'
      | 'guide-window'
      | 'share-window';
    textarea: 'tag-input' | 'title' | 'body';
  };
  type ElementMap = {
    [Tag in keyof ControlIds as ControlIds[Tag]]: HTMLElementTagNameMap[Tag];
  };
  function $<Id extends string>(
    id: Id,
  ): Id extends keyof ElementMap ? ElementMap[Id] : HTMLElement {
    const node = document.getElementById(id);
    if (!node) throw new Error('Missing application element: ' + id);
    return node as Id extends keyof ElementMap ? ElementMap[Id] : HTMLElement;
  }

  const commands: Commands = {};
  function command(id: keyof Commands, type: 'click' | 'submit', action: (event: Event) => void) {
    if (view) commands[id] = (event) => action(event.nativeEvent);
    else listen($(id), type, action);
  }
  const legacyStorageKey = 'kobunlog.vertical-prototype.draft.v1';
  const guestStorageKey = 'kobunlog.vertical-prototype.drafts.v2';
  let storageKey = guestStorageKey;
  let currentUser: User | null = null;
  let draftStore: DraftStore = { version: 2, drafts: [] };
  let activeDraftId: string | null = null;
  let editingRevision = 0;
  const pendingSaves = new Map<string, Promise<RemoteDraft | null>>();
  let storageAvailable = true;
  const deletedOnDevice = new Set<string>();
  let routePending = false;
  let renderedHash = '';
  let publicPosts: Post[] = [];
  let readingVersion = 0;
  function dateMetadata(post: Post) {
    return (
      '掲げし日　' +
      formatJapaneseDate(post.published_at) +
      '\n改めし日　' +
      formatJapaneseDate(post.updated_at)
    );
  }

  const title = $('title');
  const body = $('body');
  let composing = false;
  let previewPending = false;
  let savePending: false | 'cloud' | 'device' = false;
  let hasUnsavedChanges = false;
  let recoveringDraft = false;
  let lastFocusedField = body;
  type EditorPosition = {
    field: HTMLTextAreaElement;
    start: number;
    end: number;
    direction: HTMLTextAreaElement['selectionDirection'];
    left: number;
    top: number;
  };
  let selection: EditorPosition = {
    field: body,
    start: 0,
    end: 0,
    direction: 'none',
    left: 0,
    top: 0,
  };

  let publicationBusy = false;
  const saveFeedback = createSaveFeedback(({ state, message }) => {
    if (signal.aborted) return;
    $('save').textContent = '下書きを留む';
    $('save').dataset.state = state;
    if (state === 'error') setFocusMode(false);

    const quiet = !state && (message === '未保存' || message === '文、まだ留めず。');
    $('save').classList.toggle('unsaved', quiet);
    $('save').setAttribute('aria-label', $('save').textContent + (quiet ? '、未保存' : ''));
    if (message && !quiet && (state === 'error' || (!publicationBusy && !assessmentBusy)))
      report('save', message);
    $('save-status').dataset.state = state;
  });
  function status(message = '', state: SaveState = '') {
    saveFeedback(message, state);
  }

  function renderContent(container: HTMLElement, source: string, limit?: number) {
    if (view && container.id === 'preview-body') {
      view.preview(source);
      return parseContent(source);
    }
    const parsed = limit ? excerptContent(source, limit) : parseContent(source);
    const previewBlocks = container.id === 'preview-body' ? new Set(parsed.blocks) : null;
    container.replaceChildren();
    function render(node: ContentNode): HTMLElement {
      const tags = {
        paragraph: 'p',
        quote: 'blockquote',
        item: 'li',
        strong: 'strong',
        em: 'em',
        code: 'code',
        pre: 'pre',
        blank: 'br',
        poem: 'div',
        verse: 'p',
        modern: 'span',
        text: 'span',
      };
      const element = document.createElement(
        node.kind === 'heading' ? `h${(node.level ?? 1) + 1}` : tags[node.kind],
      );
      if (previewBlocks?.has(node)) {
        element.dataset.sourceStart = String(node.start);
        element.dataset.sourceEnd = String(node.end);
      }
      if (node.kind === 'poem') element.className = 'poem';
      if (node.kind === 'verse') {
        element.className = 'verse';
        element.style.setProperty('--verse-indent', String(node.indent ?? 0));
      }
      if (node.kind === 'modern') element.setAttribute('aria-label', `今のことば：${node.text}`);
      if (node.kind === 'poem') {
        const lines = document.createElement('div');
        lines.className = 'poem-lines';
        for (const child of node.children) lines.append(render(child));
        element.append(lines);
      } else if ('children' in node)
        for (const child of node.children) element.append(render(child));
      else if ('text' in node) element.textContent = node.text;
      return element;
    }
    let list = null;
    for (const block of parsed.blocks) {
      if (block.kind === 'item') {
        if (!list) {
          list = document.createElement('ul');
          container.append(list);
        }
        list.append(render(block));
      } else {
        list = null;
        container.append(render(block));
      }
    }
    return parsed;
  }

  function listingTitle(heading: HTMLElement, text: string) {
    const letters = Array.from(text);
    heading.textContent = letters.length > 20 ? letters.slice(0, 19).join('') + '…' : text;
    if (letters.length > 20) {
      heading.title = text;
      heading.setAttribute('aria-label', text);
    }
  }

  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  let loadingNotice: string | null = null;
  let noticeSource = '';
  function report(source: string, message: string) {
    if (message) {
      notifyReader(message);
      noticeSource = source;
    } else if (noticeSource === source) {
      noticeSource = '';
      if (view) view.notice(null);
      else $('scroll-notice').hidden = true;
    }
  }
  function notifyReader(message: string) {
    noticeSource = '';
    loadingNotice = null;
    const dialog =
      document.activeElement?.closest('dialog[open]') ??
      Array.from(document.querySelectorAll('dialog[open]')).at(-1) ??
      null;
    if (view) {
      view.notice({ message, dialog });
      return;
    }
    (dialog || document.body).append($('scroll-notice'));
    clearTimeout(noticeTimer);
    $('notice-text').textContent = message;
    $('notice-text').scrollLeft = 0;
    $('scroll-notice').toggleAttribute('data-long', message.length > 21);
    $('scroll-notice').hidden = false;
    noticeTimer = setTimeout(
      () => {
        $('scroll-notice').hidden = true;
      },
      Math.max(3600, message.length * 200),
    );
  }
  // The standalone renderer moves the same scroll into the active modal.
  if (!view) {
    const dismiss = () => {
      clearTimeout(noticeTimer);
      $('scroll-notice').hidden = true;
    };
    $('notice-close').onclick = dismiss;
    listen(
      document,
      'close',
      (event) => {
        if (event.target instanceof Node && event.target.contains($('scroll-notice'))) dismiss();
      },
      { capture: true },
    );
  }
  for (const button of document.querySelectorAll<HTMLElement>('[data-dismiss]')) {
    button.onclick = () => button.closest('dialog')?.close();
  }
  const bookmarkKey = 'kobunlog.bookmarks.v1';
  function bookmarks(): string[] {
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(bookmarkKey) || '[]');
      if (!Array.isArray(ids)) return [];
      return ids.filter(
        (id): id is string => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id),
      );
    } catch {
      return [];
    }
  }
  function updateBookmark(id: string | null) {
    $('share').disabled = $('bookmark').disabled = !id;
    const saved = id !== null && bookmarks().includes(id);
    $('bookmark').setAttribute('aria-pressed', String(saved));
    $('bookmark').setAttribute('aria-label', saved ? '栞を外す' : 'この端末に栞を挟む');
  }
  command('bookmark', 'click', () => {
    if (!displayedPostId) return;
    const ids = bookmarks();
    const remove = ids.includes(displayedPostId);
    try {
      localStorage.setItem(
        bookmarkKey,
        JSON.stringify(
          remove ? ids.filter((id) => id !== displayedPostId) : [displayedPostId, ...ids],
        ),
      );
      updateBookmark(displayedPostId);
      if (filters.saved) loadPublicPosts();
    } catch {
      notifyReader('栞を留め得ず。');
    }
  });
  command('share', 'click', async () => {
    if (!displayedPostId) return;
    const url = location.origin + '/#read-' + displayedPostId;
    if (navigator.share) {
      try {
        await navigator.share({ title: $('read-heading').textContent, url });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      notifyReader('道しるべを写したり。');
    } catch {
      $('share-link').value = url;
      $('share-window').showModal();
      $('share-link').select();
    }
  });
  let filters: Filters = {};
  let shelfChoices: string[] = [];
  let nextOffset: number | null = null;
  function findPosts(options: Filters) {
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
  command('bookmarks', 'click', () => findPosts(filters.saved ? {} : { saved: true }));
  command('clear-filter', 'click', () => {
    findPosts({});
    $('find-word').focus();
  });
  $('find-form').oninput = () => {
    $('find-error').hidden = true;
    $('clear-filter').disabled = false;
  };
  $('find-form').onkeydown = (event) => {
    if (event.key === 'Enter' && (event.isComposing || event.keyCode === 229))
      event.preventDefault();
  };
  command('find-form', 'submit', (event) => {
    event.preventDefault();
    const q = $('find-word').value.trim();
    const tag = $('find-tag')
      .value.trim()
      .replace(/^[＃#]/, '');
    if (tag && !validTags([tag])) {
      notifyReader($('find-error').textContent!.trim());
      $('find-tag').focus();
      $('find-tag').select();
      return;
    }
    findPosts({ q, tag });
  });
  function renderTags(container: HTMLElement, tags?: string[]) {
    container.replaceChildren();
    container.hidden = !tags?.length;
    for (const tag of tags || []) {
      const button = document.createElement('button');
      button.textContent = tag;
      button.setAttribute('aria-label', tag + 'の文を探す');
      button.onclick = () => findPosts({ tag });
      container.append(button);
    }
  }
  let draftTags: string[] = [];
  function setTags(tags?: string[]) {
    draftTags = tags || [];
    $('tag-open').textContent =
      '公開札' + (draftTags.length ? '　' + formatCount(draftTags.length) : '');
    $('preview-tags').textContent = draftTags.join('　');
    $('preview-tags').hidden = !draftTags.length;
  }
  function clearTagError() {
    report('tag', '');
    $('tag-input').removeAttribute('aria-invalid');
  }
  $('tag-input').oninput = clearTagError;
  command('tag-open', 'click', () => {
    if (publicationBusy || assessmentBusy || recoveringDraft) return;
    renderTagItems();
    clearTagError();
    $('tag-window').showModal();
    $('tag-input').focus();
  });
  function closeTagForm() {
    $('tag-window').close();
    $('tag-open').focus();
  }
  function renderTagItems() {
    if (view) {
      view.tags({
        values: draftTags,
        remove: (tag) => changeTags(draftTags.filter((item) => item !== tag)),
      });
      return;
    }
    $('tag-items').replaceChildren(
      ...draftTags.map((tag) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = tag + ' ×';
        button.title = tag + 'を外す';
        button.setAttribute('aria-label', tag + 'を外す');
        button.onclick = () => changeTags(draftTags.filter((item) => item !== tag));
        return button;
      }),
    );
  }
  function changeTags(tags: string[]) {
    setTags(tags);
    hasUnsavedChanges = true;
    status('未保存');
    renderTagItems();
    clearTagError();
    $('tag-input').focus();
  }
  function addTag() {
    const input = $('tag-input');
    const tag = input.value.trim().replace(/^[＃#]/, '');
    const error = !validTags([tag])
      ? '字の間をあけず、読点を交へず、二十字を限りとして記すべし。'
      : draftTags.includes(tag)
        ? 'この札はすでに添へたり。'
        : draftTags.length >= 8
          ? '札は八枚を限りとす。'
          : '';
    if (error) {
      report('tag', error);
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return false;
    }
    input.value = '';
    changeTags([...draftTags, tag]);
    $('tag-items').scrollLeft = -$('tag-items').scrollWidth;
    return true;
  }
  function finishTags() {
    if (!$('tag-window').open) return true;
    if ($('tag-input').value.trim() && !addTag()) return false;
    closeTagForm();
    return true;
  }
  command('tag-close', 'click', closeTagForm);
  $('tag-form').onkeydown = (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeTagForm();
    }
    if (event.key === 'Enter' && event.target === $('tag-input')) {
      event.preventDefault();
      addTag();
    }
  };
  command('tag-form', 'submit', (event) => {
    event.preventDefault();
    addTag();
  });

  function listReactions(post: Post) {
    return topReactions(post.reaction_counts, REACTIONS, 5).map((item) => ({
      ...item,
      count: formatCount(post.reaction_counts?.[item.id]),
    }));
  }

  function renderPosts() {
    const tags = [...new Set([...shelfChoices, ...publicPosts.flatMap((post) => post.tags || [])])];
    if (filters.tag && !tags.includes(filters.tag)) tags.unshift(filters.tag);
    const select = (tag: string) => {
      $('find-tag').value = tag;
      $('find-form').requestSubmit();
    };
    if (view) {
      view.catalogue({
        posts: publicPosts.map((post) => ({
          id: post.id,
          title: post.title,
          author: post.author_name,
          date: formatJapaneseDate(post.published_at).split('年').pop() || '',
          tags: post.tags || [],
          reactions: listReactions(post),
        })),
        tags,
        active: filters.tag || '',
        select,
        more: nextOffset === null ? null : () => loadPublicPosts(true),
      });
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
      const counts = document.createElement('div');
      counts.className = 'reaction-counts';
      for (const item of listReactions(sample)) {
        const line = document.createElement('span'),
          image = document.createElement('img');
        image.src = item.image;
        image.alt = item.label;
        line.append(image, item.count);
        counts.append(line);
      }
      if (counts.children.length) heading.before(counts);
      link.append(titleGroup, excerpt, more);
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
  let displayedPostId: string | null = null;
  const loadingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  function pageStatus(id: string, message: string, error = false) {
    if (loadingNotice === id) {
      loadingNotice = null;
      if (view) view.notice(null);
      else $('scroll-notice').hidden = true;
    }
    clearTimeout(loadingTimers.get(id));
    loadingTimers.delete(id);
    const el = $(id);
    if (
      !error &&
      [
        '分類を読みつつ…',
        '文を読みつつ…',
        '文どもを読みつつ…',
        '読み直しつつ…',
        '下書きを読み直しつつ…',
      ].includes(message)
    ) {
      const progress = message;
      loadingTimers.set(
        id,
        setTimeout(() => {
          if (
            !signal.aborted &&
            !el.closest('[hidden]') &&
            $('account-window').hidden &&
            !document.querySelector('dialog[open]')
          ) {
            notifyReader(progress);
            loadingNotice = id;
          }
        }, 300),
      );
      message = '';
    }
    if (
      message &&
      (id === 'navigation-status' ||
        (!el.closest('[hidden]') &&
          $('account-window').hidden &&
          !document.querySelector('dialog[open]')))
    ) {
      report(id, message);
    }
    el.dataset.pending = message === '名を確かめつつ…' ? 'true' : 'false';
    el.dataset.state = error ? 'error' : '';
  }
  let authorAnchor = '';
  async function loadPublicPosts(append = false, refresh = false) {
    const offset = append === true ? (nextOffset ?? 0) : 0;
    const active = filters.q || filters.tag || filters.saved;
    $('clear-filter').disabled =
      !active && !authorAnchor && !$('find-word').value && !$('find-tag').value;
    $('bookmarks').setAttribute('aria-pressed', String(!!filters.saved));
    const version = ++postsVersion;

    $('articles').setAttribute('aria-busy', 'true');
    if (!postsLoaded) $('empty-posts').hidden = true;
    pageStatus('posts-status', refresh ? '読み直しつつ…' : '文どもを読みつつ…');
    try {
      const ids = bookmarks();
      const params = new URLSearchParams();
      if (authorAnchor) params.set('authorOf', authorAnchor);
      else if (filters.saved) params.set('ids', ids.slice(offset, offset + 40).join(','));
      else {
        if (filters.q) params.set('q', filters.q);
        if (filters.tag) params.set('tag', filters.tag);
        if (offset) params.set('offset', String(offset));
      }
      const result: { posts: Post[]; next?: number | null } =
        filters.saved && !ids.length
          ? { posts: [] }
          : await cloudRequest<{ posts: Post[]; next?: number | null }>(
              '/api/posts' + (params.size ? '?' + params : ''),
            );
      if (version !== postsVersion) return;
      $('list-heading').textContent = authorAnchor
        ? (result.posts[0]?.author_name || '作者') + 'の文'
        : '文ども';
      if (active)
        $('list-heading').textContent = filters.saved
          ? '栞の文'
          : [filters.q, filters.tag].filter(Boolean).join('・');
      nextOffset = filters.saved
        ? ids.length > offset + 40
          ? offset + 40
          : null
        : (result.next ?? null);
      const oldLeft = $('articles').scrollLeft;
      publicPosts = offset
        ? [...new Map([...publicPosts, ...result.posts].map((post) => [post.id, post])).values()]
        : result.posts;
      postsLoaded = true;
      if (!active && !authorAnchor)
        shelfChoices = [...new Set(publicPosts.flatMap((post) => post.tags || []))];
      renderPosts();
      $('articles').scrollLeft = oldLeft;
      $('empty-posts').textContent = filters.saved
        ? '栞を挟みし文なし。「解除」にて戻るべし。'
        : active || authorAnchor
          ? '求むる文なし。「解除」にて戻るべし。'
          : '掲げし文、いまだなし。「書く」より始むべし。';
      $('empty-posts').hidden = publicPosts.length > 0 || nextOffset !== null;
      if (offset && !result.posts.length && nextOffset === null) notifyReader('ここまで');
      pageStatus('posts-status', refresh ? '読み直したり。' : '');
    } catch {
      if (version === postsVersion)
        pageStatus(
          'posts-status',
          postsLoaded
            ? '読み直し得ず。先のままなり。今一度読み直すべし。'
            : '文どもを読み開き得ず。読み直すべし。',
          true,
        );
    } finally {
      if (version === postsVersion) $('articles').setAttribute('aria-busy', 'false');
    }
  }
  command('posts-refresh', 'click', async () => {
    if ($('posts-refresh').disabled) return;
    $('posts-refresh').disabled = true;
    $('posts-refresh').setAttribute('aria-busy', 'true');
    try {
      const id = /^#read-([a-f0-9-]{36})$/i.exec(location.hash)?.[1];
      await (id ? loadPost(id, true) : loadPublicPosts(false, true));
    } finally {
      $('posts-refresh').disabled = false;
      $('posts-refresh').setAttribute('aria-busy', 'false');
    }
  });
  async function loadPost(id: string, refresh = false) {
    const version = ++readingVersion;
    const reopening = displayedPostId === id;
    const previousScroll = reopening ? $('reading').scrollLeft : 0;
    const shell = $('reading').parentElement;
    if (!shell) return;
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
      const result = await cloudRequest<{ posts: Post[] }>(
        '/api/posts?id=' + encodeURIComponent(id),
      );
      if (version !== readingVersion || location.hash !== '#read-' + id) return;
      const post = result.posts[0];
      if (!post) throw new Error('post-not-found');
      displayedPostId = id;
      updateBookmark(id);
      if (view) {
        view.article({ post, dates: dateMetadata(post), select: (tag) => findPosts({ tag }) });
      } else {
        renderTags($('read-tags'), post.tags);
        $('read-heading').textContent = post.title;
        $('read-author').href = '#author-' + id;
        $('read-author').textContent = post.author_name || '名なし';
        $('read-dates').textContent = dateMetadata(post);
        renderContent($('read-body'), post.body);
      }
      shell.hidden = false;
      $('reading').scrollLeft = previousScroll;
      document.title = post.title + ' — 古文録';
      if ((await loadReactions(id)) && version === readingVersion)
        pageStatus('read-status', refresh || reopening ? '読み直したり。' : '');
    } catch (error) {
      if (version !== readingVersion || location.hash !== '#read-' + id) return;
      const deleted = errorCode(error) === 'post-deleted';
      const missing = errorCode(error) === 'post-not-found';
      if (deleted || missing) {
        shell.hidden = true;
        displayedPostId = null;
        renderReactions();
        updateBookmark(null);
        removePublicPost(id);
        pageStatus('read-status', deleted ? 'この文は消されたり。' : 'この文は見つからず。', true);
      } else {
        pageStatus(
          'read-status',
          reopening ? '読み直し得ず。先の文は残れり。' : '文を読み開き得ず。読み直すべし。',
          true,
        );
      }
    }
  }
  function removePublicPost(id?: string | null) {
    if (!id) return;
    postsVersion++;
    publicPosts = publicPosts.filter((post) => post.id !== id);
    renderPosts();
    $('empty-posts').hidden = !postsLoaded || publicPosts.length > 0;
    loadPublicPosts();
  }

  let reactionPostId: string | null = null;
  let reactionVersion = 0;
  let reactionBusy = false;
  let reactionState: ReactionState = { counts: {}, selected: [] };
  let reactionLoaded = false;
  function reactionMessage(message: string) {
    pageStatus('read-status', message, Boolean(message));
  }
  // Preserve focus and button order when counts change.
  function reactionButton(item: (typeof REACTIONS)[number]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.reactionId = item.id;
    button.title = item.label;
    if (item.image) {
      const image = document.createElement('img');
      image.src = item.image;
      image.alt = '';
      image.addEventListener('error', () => {
        const fallback = document.createElement('span');
        fallback.textContent = item.label;
        image.replaceWith(fallback);
      });
      button.append(image);
    }
    button.append(document.createElement('span'));
    button.addEventListener('click', () => setReaction(item.id));
    return button;
  }
  function renderReactions() {
    $('reaction-refresh').disabled = reactionBusy;
    $('reaction-buttons').hidden = !displayedPostId;
    $('reaction-refresh').hidden = !displayedPostId || reactionLoaded || reactionBusy;
    if (view) {
      view.reactions({
        items: REACTIONS.map((item) => ({
          ...item,
          selected: reactionLoaded && reactionState.selected.includes(item.id),
          count: formatCount(reactionLoaded ? reactionState.counts[item.id] || 0 : null),
        })),
        busy: reactionBusy,
        loaded: reactionLoaded,
        toggle: setReaction,
      });
      return;
    }
    const container = $('reaction-buttons'),
      items = REACTIONS;
    if (
      container.children.length !== items.length ||
      items.some((item, i) => container.children[i].getAttribute('data-reaction-id') !== item.id)
    ) {
      container.replaceChildren(...items.map(reactionButton));
    }
    items.forEach((item, i) => {
      const button = container.children[i];
      const selected = reactionLoaded && reactionState.selected.includes(item.id);
      const count = formatCount(reactionLoaded ? reactionState.counts[item.id] || 0 : null);
      button.toggleAttribute('data-long-count', count.length > 2);
      button.setAttribute('aria-pressed', String(selected));
      button.setAttribute(
        'aria-label',
        item.label + ' ' + (reactionLoaded ? count : '数を読み取り得ず'),
      );
      button.setAttribute('aria-disabled', String(reactionBusy || !reactionLoaded));
      button.setAttribute('aria-busy', String(reactionBusy));
      if (button.lastElementChild) button.lastElementChild.textContent = count;
    });
  }
  command('reaction-refresh', 'click', async () => {
    if (!reactionBusy && reactionPostId && (await loadReactions(reactionPostId))) {
      $('reaction-buttons').querySelector('button')?.focus();
    }
  });
  function validReactions(data: unknown): data is ReactionState {
    return (
      typeof data === 'object' &&
      data !== null &&
      'counts' in data &&
      'selected' in data &&
      data.counts !== null &&
      typeof data.counts === 'object' &&
      !Array.isArray(data.counts) &&
      Object.values(data.counts).every(
        (count) => typeof count === 'number' && Number.isSafeInteger(count) && count >= 0,
      ) &&
      Array.isArray(data.selected) &&
      data.selected.every((id) => typeof id === 'string')
    );
  }
  async function loadReactions(id: string) {
    const version = ++reactionVersion;
    reactionPostId = id;
    reactionBusy = true;
    reactionLoaded = false;
    renderReactions();
    reactionMessage('');
    try {
      const data = await cloudRequest<unknown>('/api/reactions?postId=' + encodeURIComponent(id));
      if (version !== reactionVersion || location.hash !== '#read-' + id) return;
      if (!validReactions(data)) throw new Error('invalid-response');
      reactionState = data;
      reactionLoaded = true;
      reactionMessage('');
      return true;
    } catch {
      if (version === reactionVersion && location.hash === '#read-' + id)
        reactionMessage('心を読み取り得ず。読み直すべし。');
    } finally {
      if (version === reactionVersion) {
        reactionBusy = false;
        renderReactions();
      }
    }
  }
  async function setReaction(reactionId: string) {
    if (reactionBusy || !reactionPostId || !reactionLoaded) return;
    if (!currentUser) {
      openAuth('心を寄するには、先に入るべし。');
      return;
    }
    const id = reactionPostId,
      owner = currentUser.id,
      version = ++reactionVersion;
    const active = !reactionState.selected.includes(reactionId);
    reactionBusy = true;
    renderReactions();
    reactionMessage('');
    try {
      const data = await cloudRequest<unknown>('/api/reactions', {
        method: 'POST',
        body: JSON.stringify({ postId: id, reactionId, active }),
      });
      if (currentUser?.id !== owner || version !== reactionVersion) return;
      if (!validReactions(data)) throw new Error('invalid-response');
      const post = publicPosts.find((item) => item.id === id);
      if (post) {
        postsVersion++; // An earlier list response may contain the old count.
        $('articles').setAttribute('aria-busy', 'false');
        post.reaction_counts = data.counts;
        renderPosts();
        if ($('posts-status').dataset.state !== 'error') pageStatus('posts-status', '');
      }
      if (location.hash !== '#read-' + id) return;
      reactionState = data;
      reactionLoaded = true;
      reactionMessage('');
      const count = Object.values(data.counts).reduce((sum, value) => sum + value, 0);
      for (const draft of [...draftStore.drafts])
        if (draft.publishedPostId === id)
          persistDraft({ ...draft, reactionTotal: count }, 'reactionTotal');
      renderDrafts();
      renderDraftDetails();
    } catch {
      if (version === reactionVersion && location.hash === '#read-' + id) {
        reactionLoaded = false;
        reactionMessage('心の変はりを確かめ得ず。読み直すべし。');
      }
    } finally {
      if (version === reactionVersion) {
        reactionBusy = false;
        renderReactions();
      }
    }
  }

  // Keep the old single-draft entry intact; migrate only into the new collection.
  try {
    const raw = localStorage.getItem(storageKey);
    const legacy = raw === null ? localStorage.getItem(legacyStorageKey) : null;
    const restored =
      raw !== null
        ? readDraftStore(raw)
        : legacy !== null
          ? migrateLegacyDraft(legacy, crypto.randomUUID(), new Date().toISOString())
          : draftStore;
    if (!restored) throw new Error('invalid-storage');
    if (legacy !== null) localStorage.setItem(storageKey, JSON.stringify(restored));
    draftStore = restored;
  } catch {
    storageAvailable = false;
    report('drafts-status', '留めし文を開き得ず。元の記録は改めず。器の備へを確かむべし。');
    $('drafts-status').dataset.state = 'error';
    $('new-draft').disabled = true;
  }

  // Keep the selected text and scroll position only for this tab and user.
  const editingPositions = new Map<string, EditorPosition & { bodyLeft: number }>();
  function rememberEditor() {
    if (!activeDraftId || recoveringDraft) return;
    const field = lastFocusedField;
    const position = $('editor-fields').hidden
      ? selection
      : {
          field,
          start: field.selectionStart,
          end: field.selectionEnd,
          direction: field.selectionDirection,
          left: field.scrollLeft,
          top: field.scrollTop,
        };
    editingPositions.set(activeDraftId, {
      ...position,
      bodyLeft: $('editor-fields').hidden && field === body ? position.left : body.scrollLeft,
    });
  }

  function renderDrafts() {
    draftStore = excludeDeletedDrafts(draftStore);
    if (!view) $('drafts').replaceChildren();
    $('empty-drafts').hidden = draftStore.drafts.length > 0 || !storageAvailable;
    const drafts = [...draftStore.drafts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (view) {
      view.drafts(
        drafts.map((draft) => ({
          id: draft.id,
          title: draft.title.trim() || '名なき文',
          body: draft.body,
          details: draftDetails(draft),
          published: Boolean(draft.publishedPostId),
          local: Boolean(draft.localBackup),
          identity:
            draft.title.trim() ||
            Array.from(draft.body.trim()).slice(0, 20).join('') ||
            describeBlankDraft(draft.createdAt),
          remove: currentUser ? (button) => openDeleteDialog(draft, button) : null,
        })),
      );
      return;
    }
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
      author.textContent = draft.publishedPostId
        ? '掲げし文'
        : draft.localBackup
          ? '手もとの控へ'
          : '下書き';
      author.classList.add('draft-state');
      if (draft.publishedPostId) author.classList.add('published');
      const details = document.createElement('p');
      details.className = 'article-dates vertical';
      details.textContent = draftDetails(draft);
      titleGroup.append(heading, author, details);
      link.append(titleGroup, excerpt, resume);
      row.append(link);
      if (currentUser) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'draft-delete';
        remove.dataset.draftId = draft.id;
        remove.textContent = '消す';
        const identity =
          draft.title.trim() ||
          Array.from(draft.body.trim()).slice(0, 20).join('') ||
          describeBlankDraft(draft.createdAt);
        remove.setAttribute('aria-label', '「' + identity + '」を消す');
        remove.addEventListener('click', () => openDeleteDialog(draft, remove));
        row.append(remove);
      }
      $('drafts').append(row);
    }
  }
  renderDrafts();

  function deletionKey(id: string, key = storageKey) {
    return key + '.deleted.' + id;
  }
  function draftWasDeleted(id: string, key = storageKey) {
    const marker = deletionKey(id, key);
    if (deletedOnDevice.has(marker)) return true;
    try {
      return localStorage.getItem(marker) === '1';
    } catch {
      return false;
    }
  }
  function excludeDeletedDrafts(store: DraftStore, key = storageKey) {
    return { ...store, drafts: store.drafts.filter((draft) => !draftWasDeleted(draft.id, key)) };
  }
  function discardDrafts(ids: readonly string[], key = storageKey) {
    for (const id of ids) {
      const marker = deletionKey(id, key);
      deletedOnDevice.add(marker);
      editingPositions.delete(id);
      try {
        localStorage.setItem(marker, '1');
      } catch {}
    }
    try {
      const latest = readDraftStore(localStorage.getItem(key));
      if (latest) localStorage.setItem(key, JSON.stringify(excludeDeletedDrafts(latest, key)));
    } catch {}
    if (key !== storageKey) return;
    const cached = draftStore.drafts.find((draft) => draft.id === activeDraftId);
    draftStore = excludeDeletedDrafts(draftStore);
    if (activeDraftId && draftWasDeleted(activeDraftId)) {
      if (cached?.localBackup || pendingSaves.has(activeDraftId)) hasUnsavedChanges = true;
      if (composing || publicationBusy) return; // Keep the live textarea through composition or a pending request.
      if (!recoveringDraft && hasUnsavedChanges) {
        recoveringDraft = true;
        hasUnsavedChanges = true;
        invalidateAssessment();
        closePreview(false);

        $('format-band').hidden = $('editor-options').hidden = true;
        $('document-info').hidden = true;
        $('deleted-editor').hidden = false;
        title.readOnly = body.readOnly = true;
        $('auth-logout').disabled = true;
        report(
          'deleted-editor-status',
          '別の画面でこの文は消されたり。書きかけはここにあり。写し取りてから閉づべし。',
        );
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

  command('copy-deleted', 'click', async () => {
    if (!recoveringDraft) return;
    try {
      await navigator.clipboard.writeText(
        title.value ? title.value + '\n\n' + body.value : body.value,
      );
      if (recoveringDraft) report('deleted-editor-status', '書きかけを写したり。');
    } catch {
      if (!recoveringDraft) return;
      body.focus({ preventScroll: true });
      body.select();
      report('deleted-editor-status', '自ら写すべし。題と本文とをおのおの選び取るべし。');
    }
  });
  command('close-deleted', 'click', () => {
    if (recoveringDraft) {
      leaveDeletedEditor();
      $('new-draft').focus();
    }
  });

  listen(window, 'storage', (event) => {
    const prefix = storageKey + '.deleted.';
    if (event.key?.startsWith(prefix) && event.newValue === '1')
      discardDrafts([event.key.slice(prefix.length)]);
  });

  let deletion: Deletion | null = null;
  function closeDeleteDialog() {
    if (deletion?.busy) return;
    const origin = deletion?.button;
    const id = deletion?.id;
    deletion = null;
    $('delete-window').close();
    const current = origin?.isConnected
      ? origin
      : [...document.querySelectorAll<HTMLButtonElement>('.draft-delete')].find(
          (button) => button.dataset.draftId === id,
        );
    (current || $('new-draft')).focus();
  }
  function deviceDraft(pending: Deletion) {
    return (
      readDraftStore(localStorage.getItem(pending.key))?.drafts.find(
        (item) => item.id === pending.id,
      ) || pending.draft
    );
  }
  type DraftContent = Pick<Draft, 'title' | 'body' | 'tags'>;
  function sameDraftText(a: DraftContent, b: DraftContent) {
    return (
      a.title === b.title &&
      a.body === b.body &&
      JSON.stringify(a.tags || []) === JSON.stringify(b.tags || [])
    );
  }
  function describeBlankDraft(value?: string | null) {
    if (!value || !Number.isFinite(Date.parse(value))) return '白紙。書き始めし刻の記録なし。';
    const time = new Intl.DateTimeFormat('ja-JP', {
      timeZone: 'Asia/Tokyo',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(new Date(value));
    const number = (type: string) =>
      formatCount(Number(time.find((part) => part.type === type)?.value));
    return (
      '白紙。書き始めし刻　' +
      formatJapaneseDate(value) +
      '　' +
      number('hour') +
      '時' +
      number('minute') +
      '分' +
      number('second') +
      '秒'
    );
  }
  async function openDeleteDialog(draft: Draft, button: HTMLElement) {
    if (!currentUser) return;
    const pending: Deletion = {
      id: draft.id,
      owner: currentUser.id,
      key: storageKey,
      draft,
      button,
      snapshot: null,
      busy: false,
    };
    deletion = pending;
    $('delete-cancel').disabled = false;
    $('delete-window').showModal();
    $('delete-cancel').focus();
    await refreshDeleteConfirmation(pending);
  }
  async function refreshDeleteConfirmation(pending: Deletion, notice = '') {
    pending.snapshot = null;
    $('delete-confirm').disabled = true;
    $('delete-title').textContent =
      $('delete-identity').textContent =
      $('delete-scope').textContent =
        '';
    report('delete-status', '消ゆるものを確かめつつ…');
    try {
      let snapshot = await cloudRequest<DeleteSnapshot>(
        '/api/drafts?id=' + encodeURIComponent(pending.id),
      );
      if (deletion !== pending || currentUser?.id !== pending.owner) return;
      const local = deviceDraft(pending);
      if (snapshot.scope === 'missing' && !local.cloudRevision) {
        snapshot = {
          scope: 'local',
          title: local.title,
          revision: 0,
          excerpt: Array.from(local.body.trim()).slice(0, 40).join(''),
          createdAt: local.createdAt,
        };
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
      if (snapshot.scope === 'missing' || !descriptions[snapshot.scope])
        throw new Error('draft-not-found');
      pending.snapshot = snapshot;
      pending.device = local;
      $('delete-title').textContent = snapshot.title.trim() || '名なき文';
      $('delete-identity').textContent = snapshot.title.trim()
        ? ''
        : snapshot.excerpt.trim()
          ? '文のはじめ　' + snapshot.excerpt
          : describeBlankDraft(snapshot.createdAt || local.createdAt);
      if (local.localBackup && snapshot.scope !== 'local') {
        $('delete-identity').textContent +=
          '\n手もとの控へ　' +
          (local.title.trim() || Array.from(local.body.trim()).slice(0, 24).join('') || '白紙');
      }
      $('delete-scope').textContent = descriptions[snapshot.scope];
      report('delete-status', notice);
      $('delete-confirm').disabled = false;
    } catch {
      if (deletion === pending)
        report('delete-status', '消ゆるものを確かめ得ず。窓を閉ぢ、読み直すべし。');
    }
  }
  listen($('delete-window'), 'cancel', (event) => {
    event.preventDefault();
    closeDeleteDialog();
  });
  command('delete-cancel', 'click', closeDeleteDialog);
  command('delete-confirm', 'click', async () => {
    const pending = deletion;
    if (!pending?.snapshot || pending.busy || currentUser?.id !== pending.owner) return;
    const { scope, revision } = pending.snapshot;
    pending.busy = true;
    $('delete-cancel').disabled = $('delete-confirm').disabled = true;
    report('delete-status', '消しつつ…');
    try {
      if (!pending.device || !sameDraftText(pending.device, deviceDraft(pending))) {
        throw new Error('deletion-revision-changed');
      }
      const result = await cloudRequest<{ id: string; postId?: string | null }>('/api/drafts', {
        method: 'DELETE',
        body: JSON.stringify({ id: pending.id, scope, revision }),
      });
      if (result.id !== pending.id) throw new Error('invalid-response');
      pending.busy = false;
      if (pending.key === storageKey && activeDraftId === result.id) leaveDeletedEditor();
      discardDrafts([result.id], pending.key);
      if (result.postId) removePublicPost(result.postId);
      closeDeleteDialog();
      if (currentUser?.id === pending.owner) {
        pageStatus('drafts-status', '文を消したり。');
        $('new-draft').focus();
      }
    } catch (error) {
      if (
        ['deletion-revision-changed', 'deletion-scope-changed', 'draft-not-found'].includes(
          errorCode(error),
        )
      ) {
        pending.busy = false;
        $('delete-cancel').disabled = false;
        $('delete-cancel').focus();
        await refreshDeleteConfirmation(pending, '文が改められたり。今の文を確かむべし。');
      } else {
        report('delete-status', '消えたるか確かめ得ず。もう一度試むべし。');
      }
    } finally {
      if (deletion === pending) {
        pending.busy = false;
        $('delete-cancel').disabled = false;
        $('delete-confirm').disabled = !pending.snapshot;
      }
    }
  });

  function persistDraft(draft: Draft, metadata?: 'reactionTotal' | 'publishedPostId') {
    if (draftWasDeleted(draft.id)) throw new Error('draft-deleted');
    if (!storageAvailable) throw new Error('storage-unavailable');
    // Merge the latest collection so editing another article in a second tab
    // does not overwrite drafts that were added since this tab was opened.
    const raw = localStorage.getItem(storageKey);
    const latest = raw === null ? draftStore : readDraftStore(raw);
    if (!latest) throw new Error('invalid-storage');
    let base = excludeDeletedDrafts(latest);
    const device = base.drafts.find((item) => item.id === draft.id);
    const known = draftStore.drafts.find((item) => item.id === draft.id);
    if (device && metadata) {
      draft = { ...device, [metadata]: draft[metadata] };
    } else if (
      device &&
      !sameDraftText(device, draft) &&
      (!known || !sameDraftText(device, known))
    ) {
      if (device.localBackup || !device.cloudRevision) {
        base = upsertDraft(base, {
          ...device,
          id: crypto.randomUUID(),
          cloudRevision: 0,
          localBackup: true,
          publishedPostId: null,
          reactionTotal: null,
        });
        pageStatus('drafts-status', '別の窓の控へを、別の文に残せり。');
      }
    }
    const next = upsertDraft(base, draft);
    localStorage.setItem(storageKey, JSON.stringify(next));
    const savedIds = new Set(next.drafts.map((item) => item.id));
    draftStore = {
      ...next,
      drafts: [
        ...next.drafts,
        ...draftStore.drafts.filter((item) => !savedIds.has(item.id) && !draftWasDeleted(item.id)),
      ],
    };
  }

  function draftDetails(draft: Draft) {
    return (
      '書き始めし日　' +
      (draft.createdAt ? formatJapaneseDate(draft.createdAt) : '記録なし') +
      '\n改めし日　' +
      formatJapaneseDate(draft.updatedAt) +
      '\n寄せられし心　' +
      formatCount(draft.reactionTotal)
    );
  }
  function renderDraftDetails() {
    const draft = draftStore.drafts.find((item) => item.id === activeDraftId);
    const published = draft?.publishedPostId;
    $('public-version').hidden = !published;
    if (published) $('public-version').href = '#read-' + published;
    $('publish').textContent = published ? '掲げ直す' : '文を掲ぐ';
  }
  command('edit-delete', 'click', () => {
    if (
      !currentUser ||
      recoveringDraft ||
      composing ||
      publicationBusy ||
      !activeDraftId ||
      pendingSaves.has(activeDraftId) ||
      assessmentBusy
    ) {
      status('しばし待ちて、改めて試むべし。');
      return;
    }
    if (hasUnsavedChanges && !saveDraft()) return;
    const draft = draftStore.drafts.find((item) => item.id === activeDraftId);
    if (draft) openDeleteDialog(draft, $('edit-delete'));
  });

  const coverFile = document.querySelector<HTMLInputElement>('#cover-file');
  function clearCover() {
    if (!coverFile) return;
    coverFile.value = '';
    $('cover-clear').hidden = true;
    $('cover-open').textContent = '絵を添ふ';
  }
  if (coverFile) {
    listen($('draft-info'), 'click', () => {
      const draft = draftStore.drafts.find((item) => item.id === activeDraftId);
      if (draft) notifyReader(draftDetails(draft));
    });
    listen($('cover-open'), 'click', () => coverFile.click());
    listen($('cover-clear'), 'click', clearCover);
    listen(coverFile, 'change', () => {
      const file = coverFile.files?.[0];
      if (!file) return clearCover();
      if (file.size > 2000000 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        clearCover();
        return notifyReader('絵は二百万バイトまで。JPEG・PNG・WebPより選ぶべし。');
      }
      $('cover-clear').hidden = false;
      $('cover-open').textContent = '絵を選び直す';
      notifyReader('絵は掲ぐる時に添ふ。下書きには残らず。');
    });
  }
  function loadDraft(draft: Draft) {
    clearCover();
    $('tag-input').value = '';
    setParallel(false);

    invalidateAssessment();
    checkStatus('');
    closePreview(false);
    activeDraftId = draft.id;
    editingRevision = draft.cloudRevision || 0;
    $('tag-window').close();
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
    syncFormatTarget();
    selection = { field: body, start: 0, end: 0, direction: 'none', left: 0, top: 0 };
    status();
    renderDraftDetails();
    if (editingRevision && !draft.localBackup) restoreAssessment(draft);
  }

  function dirty() {
    refreshParallel();
    invalidateAssessment();
    hasUnsavedChanges = true;
    status('文、まだ留めず。');
  }
  const history: ReturnType<typeof snapshot>[] = [];
  let historyIndex = -1;
  function snapshot() {
    return {
      source: body.value,
      start: body.selectionStart,
      end: body.selectionEnd,
      direction: body.selectionDirection,
      left: body.scrollLeft,
      top: body.scrollTop,
    };
  }
  function updateHistoryButtons() {
    const unavailable =
      composing || lastFocusedField !== body || body.disabled || Boolean($('editor-fields').hidden);
    $('undo').disabled = unavailable || historyIndex < 1;
    $('redo').disabled = unavailable || historyIndex >= history.length - 1;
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
  listen(body, 'input', recordHistory);
  function moveHistory(direction: number) {
    if (lastFocusedField !== body || body.disabled || $('editor-fields').hidden) return;
    if (
      recoveringDraft ||
      composing ||
      historyIndex + direction < 0 ||
      historyIndex + direction >= history.length
    )
      return;
    history[historyIndex] = snapshot();
    historyIndex += direction;
    const value = history[historyIndex];
    body.value = value.source;
    body.focus({ preventScroll: true });
    body.setSelectionRange(value.start, value.end, value.direction);
    body.scrollLeft = value.left;
    body.scrollTop = value.top;
    dirty();
    updateHistoryButtons();
  }
  command('undo', 'click', () => moveHistory(-1));
  command('redo', 'click', () => moveHistory(1));
  function formatSelection(command?: string) {
    if (
      command !== 'strong' &&
      command !== 'emphasis' &&
      command !== 'code' &&
      command !== 'modern' &&
      command !== 'poem' &&
      command !== 'heading' &&
      command !== 'quote' &&
      command !== 'list'
    )
      return;
    if (lastFocusedField !== body) return;
    if (recoveringDraft || composing || body.disabled || $('editor-fields').hidden) return;
    history[historyIndex] = snapshot();
    let result;
    try {
      result = applyFormat(body.value, body.selectionStart, body.selectionEnd, command);
    } catch (error) {
      report('format-note', errorCode(error));

      return;
    }
    body.value = result.source;
    body.focus({ preventScroll: true });
    body.setSelectionRange(result.start, result.end);
    revealSelection(body);
    dirty();
    recordHistory();
    return true;
  }
  listen(body, 'keydown', (event) => {
    if (
      composing ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      !(event.ctrlKey || event.metaKey)
    )
      return;
    const key = event.key.toLowerCase();
    if (key === 'z' || key === 'y') {
      event.preventDefault();
      moveHistory(key === 'y' || event.shiftKey ? 1 : -1);
      return;
    }
    const shortcuts: Partial<Record<string, FormatCommand>> = {
      b: 'strong',
      i: 'emphasis',
      '`': 'code',
    };
    const command = !event.shiftKey && shortcuts[key];
    if (command) {
      event.preventDefault();
      formatSelection(command);
    }
  });
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-format]')) {
    const shortcuts: Record<string, string> = { strong: 'B', emphasis: 'I', code: '`' };
    const shortcut = shortcuts[button.dataset.format || ''];
    if (shortcut) {
      button.setAttribute('aria-label', button.textContent);
      button.title = 'Ctrl / ⌘ + ' + shortcut;
      button.setAttribute('aria-keyshortcuts', 'Control+' + shortcut + ' Meta+' + shortcut);
    }
    if (!view) listen(button, 'click', () => formatSelection(button.dataset.format));
  }
  if (view)
    commands.format = (event) =>
      formatSelection(event.currentTarget.getAttribute('data-format') ?? undefined);
  function syncFormatTarget() {
    $('format-toolbar').disabled = lastFocusedField !== body || composing || body.disabled;
    updateHistoryButtons();
    report('format-note', '');
  }
  listen(title, 'input', dirty);
  listen(body, 'input', dirty);
  for (const field of [title, body]) {
    listen(field, 'focus', () => {
      lastFocusedField = field;
      syncFormatTarget();
    });
    listen(field, 'compositionstart', () => {
      composing = true;
      syncFormatTarget();
      for (const button of document.querySelectorAll<HTMLButtonElement>('[data-format]'))
        button.disabled = true;
      updateHistoryButtons();
    });
    listen(field, 'compositionend', () => {
      composing = false;
      syncFormatTarget();
      // Let the native input event commit the text, even if the tab stops painting.
      setTimeout(() => {
        if (signal.aborted || composing) return;
        for (const button of document.querySelectorAll<HTMLButtonElement>('[data-format]'))
          button.disabled = false;
        if (activeDraftId && draftWasDeleted(activeDraftId)) {
          savePending = previewPending = routePending = false;
          discardDrafts([activeDraftId]);
          return;
        }
        recordHistory();
        if (savePending) {
          const cloud = savePending === 'cloud';
          savePending = false;
          if (cloud) saveCloudDraft();
          else saveDraft();
        }
        if (previewPending) {
          previewPending = false;
          openPreview();
        }
        if (routePending) {
          routePending = false;
          route();
        }
      });
    });
  }

  function saveDraft() {
    if (composing) {
      savePending ||= 'device';
      return false;
    }
    if (!activeDraftId) return false;
    try {
      status('下書きを留めつつあり。', 'saving');
      persistDraft({ ...localSnapshot(), localBackup: true });
      hasUnsavedChanges = false;
      status('この手もとに下書きの控へを留めたり。', 'saved');
      return true;
    } catch {
      status('書き留め得ず。文はここに残れり。写し取りて守るべし。', 'error');
      return false;
    }
  }
  command('save', 'click', () => {
    if (!finishTags()) return;
    return currentUser ? saveCloudDraft() : saveDraft();
  });

  // Native setSelectionRange does not reliably reveal a selection in a vertical
  // textarea. Measure a temporary, invisible copy; never overlay or rewrite input.
  function revealSelection(field: HTMLTextAreaElement) {
    const mirror = document.createElement('div');
    const style = getComputedStyle(field);
    for (const property of [
      'fontFamily',
      'fontSize',
      'fontWeight',
      'fontStyle',
      'fontFeatureSettings',
      'letterSpacing',
      'lineHeight',
      'writingMode',
      'textOrientation',
      'textIndent',
      'tabSize',
      'wordBreak',
      'overflowWrap',
      'whiteSpace',
      'paddingTop',
      'paddingRight',
      'paddingBottom',
      'paddingLeft',
    ] as const) {
      mirror.style[property] = style[property];
    }
    Object.assign(mirror.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      visibility: 'hidden',
      pointerEvents: 'none',
      boxSizing: 'border-box',
      overflow: 'hidden',
      width: `${field.clientWidth}px`,
      height: `${field.clientHeight}px`,
    });
    const marker = document.createElement('span');
    marker.textContent = field.value.slice(field.selectionStart, field.selectionEnd) || '\u200b';
    mirror.append(
      document.createTextNode(field.value.slice(0, field.selectionStart)),
      marker,
      document.createTextNode(field.value.slice(field.selectionEnd)),
    );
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

  const surface = document.querySelector('.writing-surface');
  if (!surface) throw new Error('Missing writing surface');
  const sheet = surface;
  const wideSheet = matchMedia('(min-width: 1000px)');
  let previewFrame = 0;
  function setFocusMode(active: boolean) {
    document.body.classList.toggle('only-paper', active);
    $('focus-mode').setAttribute('aria-pressed', String(active));
    $('focus-mode').textContent = active ? '元に戻る' : '筆に集中す';
  }
  command('focus-mode', 'click', () =>
    setFocusMode(!document.body.classList.contains('only-paper')),
  );
  listen(document, 'keydown', (event) => {
    if (
      event.key === 'Escape' &&
      !event.isComposing &&
      !event.defaultPrevented &&
      !document.querySelector('dialog[open]')
    )
      setFocusMode(false);
  });

  function sourcePosition() {
    return Math.min(
      1,
      Math.abs(body.scrollLeft) / Math.max(1, body.scrollWidth - body.clientWidth),
    );
  }
  function followSource(position: number) {
    const target = $('preview-reading');
    const max = target.scrollWidth - target.clientWidth;
    if (max <= 0 || position === 0 || position === 1) {
      target.scrollLeft = -position * max;
      return;
    }
    // Use parsed paragraph boundaries so omitted Markdown markers do not accumulate drift.
    const offset = position * body.value.length;
    const block = [...$('preview-body').querySelectorAll<HTMLElement>('[data-source-end]')].find(
      (node) => Number(node.dataset.sourceEnd) >= offset,
    );
    if (!block) {
      target.scrollLeft = -position * max;
      return;
    }
    const start = Number(block.dataset.sourceStart);
    const within = (offset - start) / Math.max(1, Number(block.dataset.sourceEnd) - start);
    const box = block.getBoundingClientRect();
    target.scrollLeft +=
      box.right -
      target.getBoundingClientRect().right -
      within * box.width +
      position * target.clientWidth;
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
  function setParallel(active: boolean) {
    sheet.classList.toggle('parallel', active);
    $('parallel-mode').setAttribute('aria-pressed', String(active));
    $('parallel-mode').textContent = active ? '一面に戻す' : '並べて見る';
    if (!$('editor-fields').hidden) $('preview-panel').hidden = !active;
    if (active) {
      if (view) view.issues([]);
      else $('issues').replaceChildren();
      $('empty-preview').hidden = true;
      refreshParallel();
    }
  }
  command('parallel-mode', 'click', () => setParallel(!sheet.classList.contains('parallel')));
  listen(wideSheet, 'change', () => {
    if (!wideSheet.matches) setParallel(false);
  });
  listen(body, 'scroll', () => {
    if (sheet.classList.contains('parallel')) followSource(sourcePosition());
  });
  listen(body, 'compositionend', refreshParallel);

  if (view) renderPosts();

  function closePreview(focus = true, locateIssue = false) {
    $('preview-panel').hidden = !sheet.classList.contains('parallel');
    $('editor-fields').hidden = false;
    $('format-band').hidden = recoveringDraft;
    $('format-strip').hidden = false;
    $('preview-open').hidden = false;
    $('preview-close').hidden = true;
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-format]'))
      button.disabled = composing || body.disabled;
    syncFormatTarget();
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
    if (composing) {
      previewPending = true;
      return;
    }
    const position = sourcePosition();
    const field = lastFocusedField;
    selection = {
      field,
      start: field.selectionStart,
      end: field.selectionEnd,
      direction: field.selectionDirection,
      left: field.scrollLeft,
      top: field.scrollTop,
    };
    setParallel(false);
    $('preview-title').textContent = title.value || '（名なき文）';
    const { issues } = renderContent($('preview-body'), body.value);
    $('empty-preview').hidden = body.value.length !== 0;
    const corrections = issues.map((issue, index) => {
      const excerpt = Array.from(
        body.value.slice(issue.start, Math.min(issue.end, issue.start + 32)),
      );
      return {
        reason:
          formatCount(index + 1) +
          '　「' +
          excerpt.slice(0, 12).join('') +
          (excerpt.length > 12 ? '…' : '') +
          '」　' +
          issue.message,
        fix() {
          selection = {
            field: body,
            start: issue.start,
            end: issue.end,
            direction: 'forward',
            left: body.scrollLeft,
            top: body.scrollTop,
          };
          closePreview(true, true);
        },
      };
    });
    if (view) view.issues(corrections);
    else $('issues').replaceChildren();
    if (!view)
      for (const [index, correction] of corrections.entries()) {
        const row = document.createElement('div');
        row.className = 'issue';
        const reason = document.createElement('p');
        reason.id = 'preview-issue-' + index;
        reason.textContent = correction.reason;
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'このところを直す';
        button.addEventListener('click', correction.fix);
        button.setAttribute('aria-describedby', reason.id);
        row.append(reason, button);
        $('issues').append(row);
      }
    $('editor-fields').hidden = true;
    $('format-strip').hidden = true;
    $('preview-open').hidden = true;
    $('preview-panel').hidden = false;
    $('preview-close').hidden = false;
    for (const button of document.querySelectorAll<HTMLButtonElement>(
      '[data-format], #undo, #redo',
    ))
      button.disabled = true;
    followSource(position);
    $('preview-close').focus();
  }
  command('preview-open', 'click', openPreview);
  command('preview-close', 'click', () => closePreview());

  command('new-draft', 'click', async () => {
    if (!currentUser) {
      openAuth('文を書くには、先に入るべし。');
      return;
    }
    if (composing || !storageAvailable) return;
    try {
      const now = new Date().toISOString();
      const draft = {
        id: crypto.randomUUID(),
        title: '',
        body: '',
        createdAt: now,
        updatedAt: now,
        reactionTotal: 0,
      };
      persistDraft(draft);
      location.hash = '#draft-' + draft.id;
      route(false);
      await saveCloudDraft();
    } catch {
      report('drafts-status', '新しき文を留め得ず。先の文は残れり。器の空きを確かむべし。');
      $('drafts-status').dataset.state = 'error';
    }
  });

  const cloudErrors: Record<string, string> = {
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
    'invalid-link':
      'この便りを確かめ得ず。同じブラウザーにて最新の便りを開くか、便りを送り直すべし。',
    'invalid-code': '数が違ふか、期限過ぎたり。便りを確かむべし。',
    'code-send-failed': '確かめの便りを送り得ず。時を置きて試むべし。',
    'same-password': '今の合ひことばと同じなり。便りを送り直し、異なるものを選ぶべし。',
    'password-policy':
      '合ひことばの定めに合はず。便りを送り直し、大文字・小文字・数字を交へて長めに記すべし。',
    'password-rate-limit': '試み多し。しばし待ちて便りを送り直すべし。',
    'password-change-failed': '合ひことばを改め得ず。便りを送り直し、改めて確かむべし。',
    'email-change-failed': '宛てを改め得ず。確かめの便りと宛てを見返すべし。',
    'profiles-unavailable': '名を留むる仕組み、いまだ整はず。預かる者に告ぐべし。',
    'weak-password': '八つ以上とし、半角の英字と数字を交ふべし。',
    'auth-failed': '入り得ず。宛てと合ひことば、便りの確かめを見返すべし。',
    'invalid-credentials': '宛てと八字以上の合ひことばを記すべし。',
    'auth-limit': '入り口、今は混み合へり。しばし待つべし。',
    'revision-conflict': '別の留めし文あり。書き改め得ず。今の文はこの手もとに残れり。',
    'storage-unavailable': '名に結びて留め得ず。この手もとの控へは残れり。',
    'cover-invalid': 'この絵は使ひ得ず。小さき絵を選び直すべし。',
    'cover-unavailable': '絵を留め得ず。時を置きて試むべし。',
    'invalid-input': '文の名と本文、札の記し方を見直すべし。',
    'connection-error': '控への置きどころにつながらず。この手もとの控へは残れり。',
  };
  async function cloudRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch(path, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
    });
    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error('connection-error');
    }
    if (!response.ok) throw new Error(data.error || 'connection-error');
    return data;
  }
  function cloudMessage(error: unknown) {
    return cloudErrors[errorCode(error)] || cloudErrors['connection-error'];
  }
  function localSnapshot(): Draft {
    if (!activeDraftId) throw new Error('draft-not-found');
    const cached = draftStore.drafts.find((item) => item.id === activeDraftId);
    const same =
      cached && sameDraftText(cached, { title: title.value, body: body.value, tags: draftTags });
    return {
      ...cached,
      id: activeDraftId,
      title: title.value,
      body: body.value,
      tags: draftTags,
      updatedAt: same ? cached.updatedAt : new Date().toISOString(),
      cloudRevision: editingRevision,
    };
  }
  async function fetchCloudDrafts() {
    const requestedUser = currentUser?.id;
    const requestedStorage = storageKey;
    type Batch = { drafts: RemoteDraft[]; deletedDrafts?: string[]; nextOffset?: number };
    const result = await cloudRequest<Batch>('/api/drafts');
    while (result.nextOffset && currentUser?.id === requestedUser) {
      const batch = await cloudRequest<Batch>('/api/drafts?offset=' + result.nextOffset);
      result.drafts.push(...batch.drafts);
      result.nextOffset = batch.nextOffset;
    }
    // An old response must never enter another account's local cache.
    if (!requestedUser || currentUser?.id !== requestedUser || storageKey !== requestedStorage)
      return false;
    if (result.deletedDrafts?.length) discardDrafts(result.deletedDrafts, requestedStorage);
    let merged = excludeDeletedDrafts(
      readDraftStore(localStorage.getItem(requestedStorage)) || draftStore,
    );
    for (const remote of result.drafts) {
      // An open editor keeps the revision it actually read, even if a list refresh finishes late.
      if (draftWasDeleted(remote.id) || remote.id === activeDraftId || pendingSaves.has(remote.id))
        continue;
      const cached = merged.drafts.find((item) => item.id === remote.id);
      if ((cached?.cloudRevision ?? 0) > remote.revision) continue;
      const same = cached && sameDraftText(cached, remote);
      // Retain a different local backup rather than silently replacing prose.
      const advanced = cached && remote.revision > (cached.cloudRevision || 0);
      if (advanced && !same && (cached.localBackup || !cached.cloudRevision)) {
        // Preserve a diverged local copy without rebasing it onto another device's revision.
        merged = upsertDraft(merged, {
          id: crypto.randomUUID(),
          title: cached.title,
          body: cached.body,
          tags: cached.tags,
          updatedAt: cached.updatedAt,
          createdAt: cached.createdAt || cached.updatedAt,
          localBackup: true,
          cloudRevision: 0,
        });
        pageStatus('drafts-status', '別の所にて改まりたり。手もとの控へは別の文に残せり。');
      }
      if (!cached || same || advanced)
        merged = upsertDraft(merged, {
          id: remote.id,
          title: remote.title,
          body: remote.body,
          tags: remote.tags,
          updatedAt: remote.updated_at,
          cloudRevision: remote.revision,
          createdAt: remote.created_at || cached?.createdAt || null,
          reactionTotal: remote.reaction_total ?? null,
          publishedPostId: remote.post_id || null,
        });
      else
        merged = upsertDraft(merged, {
          ...cached,
          reactionTotal: remote.reaction_total ?? null,
          publishedPostId: remote.post_id || null,
          createdAt: remote.created_at || cached.createdAt || null,
        });
    }
    try {
      localStorage.setItem(requestedStorage, JSON.stringify(merged));
    } catch {
      pageStatus('drafts-status', '手もとに空きなし。文は読み得れど、控へを留め得ず。');
    }
    draftStore = merged;
    renderDrafts();
    renderDraftDetails();
    return true;
  }
  async function changeUser(user: User | null, navigate = true, loadDrafts = true) {
    if ((currentUser?.id || null) === (user?.id || null)) {
      currentUser = user;
      renderDrafts();
      if (user && loadDrafts) await fetchCloudDrafts();
      return;
    }
    if (pendingSaves.size) await Promise.all(pendingSaves.values());
    if (activeDraftId && !draftWasDeleted(activeDraftId) && hasUnsavedChanges)
      persistDraft({ ...localSnapshot(), localBackup: true });
    const nextStorageKey = guestStorageKey + (user ? '.user.' + user.id : '');
    const raw = localStorage.getItem(nextStorageKey);
    const restored: DraftStore | null =
      raw === null ? { version: 2, drafts: [] } : readDraftStore(raw);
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
    $('tag-window').close();
    $('tag-input').value = '';
    if (view) view.tags(null);
    else $('tag-items').replaceChildren();
    $('account-menu').hidden = !user;
    if (!user) {
      hideAccount();
      if (view) {
        view.categories(null);
        view.choices(null);
      } else {
        $('cat-list').replaceChildren();
        $('cat-drafts').replaceChildren();
      }
      $('cat-form').reset();
      categoryChanged = () => false;
    }
    $('cloud-refresh').hidden = renderedHash !== '#write';
    $('cloud-state').textContent = '';
    renderDrafts();
    if (navigate) location.hash = '#write';
    if (user && loadDrafts) await fetchCloudDrafts();
  }
  const authWindow = $('auth-window');
  let sessionRestored = false;
  type AuthMode = 'login' | 'signup' | 'forgot';
  type SessionInfo = {
    covers?: boolean;
    user: User | null;
    configured: boolean;
    supportsJapaneseNames?: boolean;
  };
  let authMode: AuthMode = 'login';
  let authBusy = false;
  let confirmationSent = false;
  command('auth-back', 'click', () => setAuthMode('login'));
  function authStatus(message: string, state = '') {
    $('auth-status').hidden = true;
    $('auth-status').dataset.state = state;
    report('auth-status', message);
  }
  function updatePasswordChecks() {
    const checks = passwordRequirements($('auth-password').value);
    for (const key of ['length', 'letter', 'number', 'characters'] as const)
      $(`password-${key}`).checked = checks[key];
  }
  function setAuthMode(mode: AuthMode) {
    if (authBusy) return;
    authMode = mode;
    const forgot = mode === 'forgot';
    $('auth-forgot').hidden = mode !== 'login';
    $('auth-password').closest<HTMLElement>('.credential-column')!.hidden = forgot;
    if (forgot) $('auth-password').value = '';
    confirmationSent = false;
    $('auth-window').querySelector<HTMLElement>('.auth-modes')!.hidden = false;
    $('auth-mode-login').hidden = mode === 'login';
    $('auth-mode-signup').hidden = mode !== 'login';
    $('password-rules').hidden = mode !== 'signup';
    $('auth-name-column').hidden = mode !== 'signup';
    $('username-help').hidden = mode !== 'signup';
    $('auth-name').disabled = mode !== 'signup';
    $('auth-form').querySelector<HTMLElement>('.account-columns')!.hidden = false;
    $('auth-help').hidden = false;
    $('auth-submit').hidden = false;
    $('auth-back').hidden = true;
    $('auth-heading').textContent = forgot
      ? '合ひことばを改む'
      : mode === 'signup'
        ? '名を記す'
        : '入り口';
    $('auth-password').autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    $('auth-submit').textContent = forgot ? '便りを送る' : mode === 'signup' ? '名を記す' : '入る';
    authStatus('');
    updatePasswordChecks();
  }
  command('auth-forgot', 'click', () => {
    setAuthMode('forgot');
    $('auth-email').focus();
  });
  command('auth-mode-login', 'click', () => setAuthMode('login'));
  command('auth-mode-signup', 'click', () => setAuthMode('signup'));
  listen($('auth-password'), 'input', updatePasswordChecks);
  listen($('auth-email'), 'input', () => $('auth-email').setCustomValidity(''));

  command('password-toggle', 'click', () => {
    const showing = $('auth-password').type === 'password';
    $('auth-password').type = showing ? 'text' : 'password';
    $('password-toggle').textContent = showing ? '隠す' : '見る';
    $('password-toggle').setAttribute('aria-pressed', String(showing));
  });
  function openAuth(message = '') {
    setAuthMode('login');
    authWindow.showModal();
    authStatus(message);
    $('auth-email').focus();
  }
  command('auth-refresh', 'click', async () => {
    if (authBusy) return;
    authBusy = true;
    $('auth-refresh').disabled = true;
    $('auth-refresh').setAttribute('aria-busy', 'true');
    authStatus('');
    notifyReader('読み直しつつ…');
    try {
      const result = await cloudRequest<SessionInfo>('/api/auth');
      if (coverFile) $('cover-open').hidden = !result.covers;
      if (result.user) {
        await changeUser(result.user, false);
        authBusy = false;
        closeAuth();
      }
      notifyReader('入り口を読み直したり。');
    } catch (error) {
      if (view) view.notice(null);
      else $('scroll-notice').hidden = true;
      authStatus(cloudMessage(error), 'error');
    } finally {
      authBusy = false;
      $('auth-refresh').disabled = false;
      $('auth-refresh').setAttribute('aria-busy', 'false');
    }
  });
  command('auth-open', 'click', () => openAuth());
  function closeAuth() {
    if (authBusy) return;
    $('auth-password').value = '';
    $('auth-password').type = 'password';
    $('password-toggle').textContent = '見る';
    $('password-toggle').setAttribute('aria-pressed', 'false');
    updatePasswordChecks();
    authWindow.close();
    if (!currentUser && ['#account', '#categories'].includes(renderedHash))
      location.replace('/#list');
  }
  command('auth-close', 'click', closeAuth);
  listen(authWindow, 'cancel', (event) => {
    event.preventDefault();
    closeAuth();
  });
  async function authenticate() {
    if (authBusy || confirmationSent) return;
    const email = emailInput($('auth-email').value);
    if (!email) {
      authStatus('宛てには半角の英字・数字と @ . + などのしるしを記すべし。', 'error');
      $('auth-email').focus();
      return;
    }
    if (authMode === 'forgot') {
      authBusy = true;
      const controls = [
        ...$('auth-form').querySelectorAll<
          HTMLButtonElement | HTMLInputElement | HTMLTextAreaElement
        >('button:not(:disabled),input:not(:disabled)'),
      ];
      controls.forEach((control) => {
        control.disabled = true;
      });
      try {
        await cloudRequest<{ linkSent: boolean }>('/api/account', {
          method: 'POST',
          body: JSON.stringify({ action: 'password-forgot', email }),
        });
        authStatus(
          'すでに名を記したる人には、便りの届くべし。十分のうちに、同じブラウザーにて最新の便りの道しるべを開き給へ。',
          'saved',
        );
      } catch (error) {
        authStatus(cloudMessage(error), 'error');
      } finally {
        authBusy = false;
        controls.forEach((control) => {
          control.disabled = false;
        });
      }
      return;
    }
    if (!/^[A-Za-z0-9]{8,256}$/.test($('auth-password').value)) {
      authStatus('合ひことばは半角の英字・数字のみ。八つより二百五十六までとす。', 'error');
      $('auth-password').focus();
      return;
    }
    const profile = authMode === 'signup' ? displayNameInput($('auth-name').value) : null;
    if (authMode === 'signup' && !profile) {
      authStatus('名は漢字・ひらがな・かたかなにて、一つより三十までとす。同じ名もよし。', 'error');
      return;
    }
    if (
      authMode === 'signup' &&
      !Object.values(passwordRequirements($('auth-password').value)).every(Boolean)
    ) {
      authStatus('合ひことばの定めを、すべて満たすべし。', 'error');
      $('auth-password').focus();
      return;
    }
    authBusy = true;
    const action = authMode;
    for (const id of [
      'auth-submit',
      'auth-forgot',
      'auth-mode-login',
      'auth-mode-signup',
      'auth-close',
      'auth-refresh',
      'auth-email',
      'auth-password',
      'auth-name',
      'auth-back',
      'password-toggle',
    ] as const)
      $(id).disabled = true;
    $('auth-form').setAttribute('aria-busy', 'true');

    authStatus(
      action === 'signup'
        ? '名と宛てを確かめ、確かめの便りを送る。'
        : '宛てと合ひことばを確かめつつあり。',
    );
    try {
      if (action === 'signup') {
        const capability = await cloudRequest<SessionInfo>('/api/auth');
        if (!capability.supportsJapaneseNames) throw new Error('profiles-unavailable');
      }
      const result = await cloudRequest<
        { confirmationRequired: true } | { confirmationRequired?: false; user: User }
      >('/api/auth', {
        method: 'POST',
        body: JSON.stringify({
          action,
          email,
          password: $('auth-password').value,
          ...(profile ? { displayName: profile.displayName } : {}),
        }),
      });
      if (result.confirmationRequired) {
        $('auth-password').value = '';
        updatePasswordChecks();
        confirmationSent = true;
        $('auth-window').querySelector<HTMLElement>('.auth-modes')!.hidden = true;
        $('auth-form').querySelector<HTMLElement>('.account-columns')!.hidden = true;
        $('password-rules').hidden = $('auth-help').hidden = $('auth-submit').hidden = true;
        $('auth-back').hidden = false;
        $('auth-heading').textContent = '便りの確認';
        authStatus(
          '確かめの便りを送りたり。届きし便りの道しるべを開き、ここに戻りて「入る」を選ぶべし。届かぬ折は、迷惑便りも確かむべし。',
          'saved',
        );
        return;
      }
      await changeUser(result.user);
      authBusy = false;
      closeAuth();
      report('drafts-status', '');
      notifyReader(action === 'signup' ? '名を記して入りたり。' : '入りたり。');
    } catch (error) {
      authStatus(cloudMessage(error), 'error');
    } finally {
      authBusy = false;
      for (const id of [
        'auth-submit',
        'auth-forgot',
        'auth-mode-login',
        'auth-mode-signup',
        'auth-close',
        'auth-refresh',
        'auth-email',
        'auth-password',
        'auth-name',
        'auth-back',
        'password-toggle',
      ] as const)
        $(id).disabled = false;
      $('auth-name').disabled = authMode !== 'signup';
      $('auth-form').setAttribute('aria-busy', 'false');
      $('auth-submit').textContent = authMode === 'signup' ? '名を記す' : '入る';
    }
  }
  command('auth-form', 'submit', (event) => {
    event.preventDefault();
    authenticate();
  });
  command('auth-logout', 'click', async () => {
    if (composing || $('auth-logout').disabled) return;
    if (!accountPage.hidden && !canLeaveAccount(() => $('auth-logout').click())) return;
    if ($('cat-form').getAttribute('aria-busy') === 'true') return;
    if (categoryChanged() && !allowDiscard(() => $('auth-logout').click())) return;
    $('auth-logout').disabled = true;
    report('logout', '出でつつ…');
    try {
      if (pendingSaves.size) await Promise.all(pendingSaves.values());
      if (activeDraftId && !draftWasDeleted(activeDraftId) && hasUnsavedChanges)
        persistDraft({ ...localSnapshot(), localBackup: true });
      await cloudRequest<{ user: null }>('/api/auth', {
        method: 'POST',
        body: JSON.stringify({ action: 'logout' }),
      });
      await changeUser(null);
      notifyReader('出でたり。');
    } catch (error) {
      if (!accountPage.hidden) accountStatus(cloudMessage(error), 'error');
      else {
        pageStatus('navigation-status', cloudMessage(error), true);
      }
    } finally {
      $('auth-logout').disabled = false;
      report('logout', '');
    }
  });
  for (const id of [
    'auth-name',
    'auth-email',
    'auth-password',
    'account-name',
    'account-email',
    'account-password',
  ]) {
    listen($(id), 'paste', (event) => {
      if (/[\n]/u.test(event.clipboardData?.getData('text') || '')) {
        event.preventDefault();
        if (id.startsWith('auth-')) authStatus('改行を交ふべからず。');
        else accountStatus('改行を交ふべからず。');
      }
    });
  }
  let accountReadVersion = 0;
  let accountBusy = false;
  type PasswordPhase = 'start' | 'new' | 'waiting';
  let passwordPhase: PasswordPhase = 'start';
  function accountStatus(message: string, state = '') {
    $('account-status').hidden = true;
    $('account-status').dataset.state = state;
    report('account-status', message);
  }
  function syncPasswordAvailability() {
    $('account-password').disabled = accountBusy || passwordPhase !== 'new';
    $('account-password').tabIndex = passwordPhase === 'new' ? 0 : -1;
  }
  function passwordStage(phase: PasswordPhase) {
    passwordPhase = phase;
    $('account-password').readOnly = phase !== 'new';
    $('account-password').parentElement!.hidden = phase !== 'new';
    $('account-instructions').hidden = phase === 'new';
    syncPasswordAvailability();
    $('account-password').placeholder = phase === 'new' ? '' : '••••••••';
    $('account-password').value = '';
    $('account-password').type = 'password';
    $('account-password-toggle').hidden = phase !== 'new';
    $('account-password-toggle').textContent = '見る';
    $('account-password-toggle').setAttribute('aria-pressed', 'false');
    $('account-password').setAttribute('aria-invalid', 'false');
    $('account-password-label').textContent = '合ひことば';
    $('account-password-action').textContent =
      phase === 'new' ? '改む' : phase === 'waiting' ? '送り直す' : '便りを送る';
  }
  type AccountResponses = {
    rename: { user: User };
    email: { confirmationRequired: boolean };
    'password-link': { linkSent: boolean };
    password: { changed: boolean };
  };
  async function accountAction<A extends keyof AccountResponses>(
    action: A,
    values: Record<string, string> = {},
  ) {
    if (accountBusy) return null;
    accountBusy = true;
    for (const node of $('account-window').querySelectorAll<
      HTMLButtonElement | HTMLInputElement | HTMLTextAreaElement
    >('button,textarea,input'))
      node.disabled = true;
    $('account-window').setAttribute('aria-busy', 'true');
    accountStatus('確かめつつ…');
    try {
      return await cloudRequest<AccountResponses[A]>('/api/account', {
        method: 'POST',
        body: JSON.stringify({ action, ...values }),
      });
    } catch (error) {
      if (
        [
          'code-required',
          'password-change-failed',
          'same-password',
          'password-policy',
          'password-rate-limit',
        ].includes(errorCode(error))
      )
        passwordStage('start');
      accountStatus(cloudMessage(error), 'error');
      return null;
    } finally {
      accountBusy = false;
      for (const node of $('account-window').querySelectorAll<
        HTMLButtonElement | HTMLInputElement | HTMLTextAreaElement
      >('button,textarea,input'))
        node.disabled = false;
      syncPasswordAvailability();
      $('account-window').setAttribute('aria-busy', 'false');
      if (action === 'password' && passwordPhase === 'start' && !accountPage.hidden)
        $('account-password-action').focus();
    }
  }
  let accountReturn = '#list';
  type AccountField = 'name' | 'email' | 'password';
  let accountField: AccountField | '' = '';
  let accountOriginal = '';
  const accountPage = $('account-window');

  function showAccountField(field: AccountField | '' = '') {
    const previous = accountField;
    $('account-close').hidden = Boolean(field);
    accountField = field;
    passwordStage('start');
    accountStatus('');
    $('account-options').hidden = Boolean(field);
    $('account-editor').hidden = !field;
    for (const column of accountPage.querySelectorAll<HTMLElement>('[data-field]')) {
      column.hidden = column.dataset.field !== field;
    }
    $('account-name').value = field === 'name' ? currentUser?.displayName || '' : '';
    $('account-email').value = field === 'email' ? currentUser?.email || '' : '';
    if (field) {
      const input = $(`account-${field}`);
      accountOriginal = input.value;
      (field === 'password' ? $('account-password-action') : input).focus();
    } else {
      accountOriginal = '';
      const email = currentUser?.email || '';
      $('account-current-name').textContent = currentUser?.displayName || '';
      $('account-current-email').textContent = email
        ? email.slice(0, 1) + '•••@' + email.split('@').pop()
        : '';
      if (previous)
        accountPage.querySelector<HTMLElement>('[data-setting="' + previous + '"]')?.focus();
    }
  }
  function accountChanged() {
    return accountField && $(`account-${accountField}`).value !== accountOriginal;
  }
  let discardAction: (() => void) | undefined;
  let categoryReturn = '#write';
  let categoryChanged: () => boolean = () => false;
  function allowDiscard(action: () => void) {
    if ($('leave-window').open) return false;
    discardAction = action;
    $('leave-window').showModal();
    return false;
  }
  command('stay', 'click', () => $('leave-window').close());
  command('discard-edit', 'click', () => {
    $('leave-window').close();
    categoryChanged = () => false;
    if (!accountPage.hidden) showAccountField();
    discardAction?.();
  });
  function canLeaveAccount(retry: () => void) {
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
      const result = await cloudRequest<{ user: User }>('/api/account');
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
  listen(window, 'beforeunload', (event) => {
    if (accountChanged()) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  for (const button of accountPage.querySelectorAll<HTMLElement>('[data-setting]')) {
    const field = button.dataset.setting;
    if (field === 'name' || field === 'email' || field === 'password')
      listen(button, 'click', () => showAccountField(field));
  }
  command('account-cancel', 'click', () => {
    if (canLeaveAccount(() => showAccountField())) showAccountField();
  });
  command('account-close', 'click', closeAccount);
  command('account-refresh', 'click', async () => {
    await refreshAccount();
    if (!accountPage.hidden && !$('account-options').hidden) notifyReader('読み直したり。');
  });
  for (const menu of [$('account-menu'), $('header-tools')]) {
    listen(document, 'click', (event) => {
      if (
        !(event.target instanceof Element) ||
        !menu.contains(event.target) ||
        event.target.closest('a,button')
      )
        menu.open = false;
    });
    listen(menu, 'keydown', (event) => {
      if (event.key === 'Escape') {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      }
    });
  }
  command('account-rename', 'click', async () => {
    const displayName = $('account-name').value;
    if (!displayNameInput(displayName)) {
      accountStatus(
        '名は漢字・ひらがな・かたかなにて、一つより三十までとす。同じ名もよし。',
        'error',
      );
      return;
    }
    const result = await accountAction('rename', { displayName });
    if (result) {
      accountReadVersion++;
      currentUser = result.user;
      showAccountField();
      renderDrafts();
      loadPublicPosts();
      accountStatus('名を改めたり。', 'saved');
    }
  });
  command('account-email-save', 'click', async () => {
    const email = emailInput($('account-email').value);
    if (!email) {
      accountStatus('宛てには半角の英字・数字と @ . + などのしるしを記すべし。', 'error');
      return;
    }
    const result = await accountAction('email', { email });
    if (result) {
      showAccountField();
      accountStatus(
        '確かめの便りを送りたり。届きし便りより確かむべし。確かめ終ふるまでは、元の宛てを用ゐる。',
        'saved',
      );
    }
  });
  for (const [input, button] of [
    ['account-name', 'account-rename'],
    ['account-email', 'account-email-save'],
    ['account-password', 'account-password-action'],
  ] as const) {
    listen($(input), 'keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (!event.repeat) $(button).click();
    });
  }
  command('account-password-action', 'click', async () => {
    if (accountField !== 'password' || accountBusy) return;
    if (passwordPhase !== 'new') {
      const result = await accountAction('password-link');
      if (result?.linkSent === true) {
        passwordStage('waiting');
        accountStatus(
          '確かめの便りを送りたり。同じブラウザーにて最新の便りの道しるべを開くべし。',
          'saved',
        );
      } else if (result) accountStatus(cloudErrors['code-send-failed'], 'error');
      return;
    }
    const password = $('account-password').value;
    $('account-password').setAttribute('aria-invalid', 'false');
    if (!Object.values(passwordRequirements(password)).every(Boolean)) {
      $('account-password').setAttribute('aria-invalid', 'true');
      $('account-password').focus();
      accountStatus(
        '合ひことばは半角の英字・数字のみ。八つ以上とし、よその国の字と数を交ふべし。',
        'error',
      );
      return;
    }
    const result = await accountAction('password', { password });
    if (result?.changed === true) {
      showAccountField();
      accountStatus('合ひことばを改めたり。', 'saved');
    } else if (result) {
      passwordStage('start');
      accountStatus(cloudErrors['password-change-failed'], 'error');
    }
  });
  async function completePasswordLink() {
    const url = new URL(location.href);
    if (url.searchParams.get('recovery') !== '1') return;
    const code = url.searchParams.get('code');
    // Remove one-time codes before any subsequent navigation or message.
    window.history.replaceState(null, '', url.pathname + '#list');
    try {
      if (!code) throw new Error('invalid-link');
      const verification = await cloudRequest<{ verified: boolean }>('/api/account', {
        method: 'POST',
        body: JSON.stringify({ action: 'password-verify', code }),
      });
      if (verification.verified !== true) throw new Error('invalid-link');
      // Read the identity from the newly issued session before enabling a change.
      const { user } = await cloudRequest<{ user: User }>('/api/account');
      if (!user?.id) throw new Error('invalid-link');
      await changeUser(user, false, false);
      sessionRestored = true;
    } catch (error) {
      if (signal.aborted) return;
      await restoreSession();
      sessionRestored = true;
      route(false);
      if (currentUser) notifyReader(cloudMessage(error));
      else openAuth(cloudMessage(error));
      return;
    }
    accountReturn = '#write';
    window.history.replaceState(null, '', '/#account');
    accountPage.hidden = false;
    route(false);
    if (accountPage.hidden) return;
    void fetchCloudDrafts().catch((error) =>
      pageStatus('drafts-status', cloudMessage(error), true),
    );
    $('account-refresh').hidden = true;
    showAccountField('password');
    passwordStage('new');
    accountStatus('五分以内に、英字と数字を交へ八字以上。', 'saved');
    $('account-password').focus();
  }
  command('account-password-toggle', 'click', () => {
    const show = $('account-password').type === 'password';
    $('account-password').type = show ? 'text' : 'password';
    $('account-password-toggle').setAttribute('aria-pressed', String(show));
    $('account-password-toggle').textContent = show ? '隠す' : '見る';
  });

  command('cloud-refresh', 'click', async () => {
    const requestedUser = currentUser?.id;
    $('cloud-refresh').disabled = true;
    $('cloud-refresh').setAttribute('aria-busy', 'true');
    report('drafts-status', '');
    pageStatus('drafts-status', '下書きを読み直しつつ…');
    try {
      if (currentUser) {
        if ((await fetchCloudDrafts()) && noticeSource !== 'drafts-status') {
          pageStatus('drafts-status', '下書きを読み直したり。');
        }
      } else {
        const restored = readDraftStore(
          localStorage.getItem(storageKey) || JSON.stringify(draftStore),
        );
        if (!restored) throw new Error('storage-unavailable');
        draftStore = restored;
        renderDrafts();
        pageStatus('drafts-status', '下書きを読み直したり。');
      }
    } catch (error) {
      if (currentUser?.id === requestedUser) pageStatus('drafts-status', cloudMessage(error), true);
    } finally {
      $('cloud-refresh').disabled = false;
      $('cloud-refresh').setAttribute('aria-busy', 'false');
    }
  });
  function syncSaveButton() {
    const saving = activeDraftId !== null && pendingSaves.has(activeDraftId);
    $('save').disabled = saving;
    $('save').setAttribute('aria-busy', String(saving));
  }
  function lengthProblem() {
    const field = [...title.value].length > 160 ? title : body;
    const over = [...field.value].length - (field === title ? 160 : 20000);
    if (over <= 0) return false;
    field.focus();
    status(
      (field === title ? '文の名は百六十字' : '文は二万字') +
        'まで。あと' +
        formatCount(over) +
        '字、減らすべし。',
      'error',
    );
    return true;
  }
  async function saveCloudDraft(): Promise<RemoteDraft | null> {
    if (recoveringDraft) return null;
    if (!currentUser) {
      status(cloudErrors['login-required'], 'error');
      return null;
    }
    if (!activeDraftId) {
      status('先に文を開くべし。', 'error');
      return null;
    }
    if (draftWasDeleted(activeDraftId)) {
      discardDrafts([activeDraftId]);
      return null;
    }
    if (composing) {
      savePending = 'cloud';
      status('仮名の改めを終へてより、名に結びて留む。');
      return null;
    }
    if (lengthProblem()) return null;
    if (pendingSaves.has(activeDraftId)) {
      const pending = localSnapshot();
      const saved = await pendingSaves.get(pending.id);
      if (activeDraftId !== pending.id || !sameDraftText(pending, localSnapshot())) return null;
      if (saved?.id === pending.id && sameDraftText(saved, pending)) return saved;
      return saveCloudDraft();
    }
    const snapshot = localSnapshot();
    try {
      persistDraft({ ...snapshot, localBackup: true });
    } catch (error) {
      if (errorCode(error) === 'draft-deleted') discardDrafts([snapshot.id]);
      else status('手もとに書き留め得ず。文はここに残れり。', 'error');
      return null;
    }
    status('下書きを留めつつあり。', 'saving');
    const task = (async () => {
      try {
        const result = await cloudRequest<{ draft: RemoteDraft }>('/api/drafts', {
          method: 'POST',
          body: JSON.stringify({
            id: snapshot.id,
            title: snapshot.title,
            body: snapshot.body,
            tags: snapshot.tags,
            expectedRevision: snapshot.cloudRevision,
          }),
        });
        const inEditor = activeDraftId === snapshot.id;
        // Always advance the base revision; preserve text typed during the save.
        const current = draftStore.drafts.find((item) => item.id === snapshot.id) || snapshot;
        if (inEditor) editingRevision = result.draft.revision;
        const latest = inEditor ? localSnapshot() : current;
        const unchanged = sameDraftText(latest, snapshot);
        persistDraft({
          ...latest,
          localBackup: !unchanged,
          cloudRevision: result.draft.revision,
          createdAt: result.draft.created_at || latest.createdAt || null,
          ...(unchanged ? { updatedAt: result.draft.updated_at || latest.updatedAt } : {}),
        });
        renderDraftDetails();
        if (unchanged && inEditor) {
          hasUnsavedChanges = false;
          status('名に結びて下書きを留めたり。', 'saved');
        } else if (activeDraftId === snapshot.id)
          status('先の文は留めたり。今の書き直しは、改めて留むべし。');
        return unchanged ? result.draft : null;
      } catch (error) {
        if (errorCode(error) === 'draft-deleted') discardDrafts([snapshot.id]);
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
      const result = await cloudRequest<SessionInfo>('/api/auth');
      if (coverFile) $('cover-open').hidden = !result.covers;
      if (result.user) await changeUser(result.user, false);
      else if (!result.configured) pageStatus('drafts-status', cloudErrors['not-configured'], true);
    } catch (error) {
      pageStatus('drafts-status', cloudMessage(error), true);
    }
  }

  // The current text is checked only after explicit action and an owned save.
  let assessmentController: AbortController | null = null;
  let assessmentVersion = 0;
  let assessmentBusy = false;
  let highlightIssues: { field: string; start: number; end: number }[] = [];
  type CheckedArticle = { id: string | null; title: string; body: string };
  let approvedArticle: CheckedArticle | null = null;
  let checkedArticle: CheckedArticle | null = null;
  function rememberAssessment(article: CheckedArticle, result: AssessmentResult) {
    checkedArticle = article;
    approvedArticle = isPublicationApproved(result) ? article : null;
    $('assessment-open').dataset.checked = approvedArticle ? 'yes' : 'review';
  }
  async function restoreAssessment(draft: Draft) {
    const version = assessmentVersion;
    try {
      const result = await cloudRequest<AssessmentResult>('/api/assessment', {
        method: 'POST',
        body: JSON.stringify({
          draftId: draft.id,
          revision: draft.cloudRevision,
          cachedOnly: true,
        }),
      });
      if (
        version !== assessmentVersion ||
        activeDraftId !== draft.id ||
        assessmentBusy ||
        draft.title !== title.value ||
        draft.body !== body.value
      )
        return;
      rememberAssessment(draft, result);
      if (!approvedArticle) showReview(assessmentHighlights(result.passages), false);
      else
        checkStatus(
          result.exemption ? '歌のみなり。掲ぐるに障りなし。' : '掲ぐるに障りなし。',
          'saved',
        );
    } catch {
      // A lookup cannot start a paid assessment or block local editing.
    }
  }
  const assessmentErrors: Record<string, string> = {
    'not-configured': '古きことばを確かむる鍵が未備へなり。',
    'empty-input': '先に本文を書くべし。',
    'input-too-long': '題は百六十字、本文は二万字を限りとす。',
    'too-many-passages': '区切り多し。文を分けて確かむべし。',
    'invalid-syntax': '囲みの書きざまを見返すべし。',
    'no-target': '確かむべき古きことばなし。',
    'provider-auth': '古きことばを確かむる所に通はず。鍵を確かむべし。',
    quota: '古きことばの確かめ、使へる数を超えたり。',
    busy: 'しばし待ちて、改めて確かむべし。',
    'daily-limit': '今日の確かめは五度まで。日を改めて試むべし。',
    'monthly-limit': 'この月の確かめは尽きたり。月を改めて試むべし。',
    'invalid-response': '結果を正しく受け取れず。',
    'connection-error': '確かめ得ず。下書きは留めたり。改めて試むべし。',
  };
  function checkStatus(message: string, state = '') {
    $('check-status').hidden = true;
    $('check-actions').replaceChildren();
    $('check-message').hidden = true;
    $('check-status').dataset.result = message ? 'true' : 'false';
    if (state !== 'saved') report('check', message === '未確認' ? '' : message);
    $('check-status').dataset.state = state;
    if (state === 'error' || state === 'warning') setFocusMode(false);
    $('check-status').scrollLeft = 0;
  }
  function showReview(issues: typeof highlightIssues, publish: boolean, syntax = '') {
    highlightIssues = [title, body].flatMap((field) =>
      mergeIssueRanges(
        field.value,
        issues.filter((issue) => issue.field === field.id),
      ).map((range) => ({ ...range, field: field.id })),
    );
    syncHighlights();
    const count = highlightIssues.length;
    const prefix = (publish ? '文を掲げず。' : '') + syntax;
    const summary = syntax
      ? '囲みを見直す'
      : count
        ? '見直すべきところ、' + formatCount(count) + 'か所あり。'
        : '文全体を見直すべし。';
    checkStatus((publish ? '文を掲げず。' : '') + summary, 'warning');
    if (!count) return;
    $('check-status').hidden = false;
    let current = -1;
    const controls: { button: HTMLButtonElement; destination: () => number }[] = [];
    function add(label: string, destination: () => number) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => {
        if (composing || assessmentBusy || publicationBusy) return;
        const index = destination();
        const issue = highlightIssues[index];
        if (!issue) return;
        current = index;
        report(
          'check',
          prefix + '見直すところ　' + formatCount(index + 1) + '／' + formatCount(count),
        );
        const field = $(issue.field === 'title' ? 'title' : 'body');
        selection = {
          ...issue,
          field,
          direction: 'forward',
          left: field.scrollLeft,
          top: field.scrollTop,
        };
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
  function moveHighlight(field: HTMLTextAreaElement) {
    const content = $(field.id + '-highlights').firstElementChild as HTMLElement | null;
    if (content)
      content.style.transform = `translate(${-field.scrollLeft}px, ${-field.scrollTop}px)`;
  }
  function syncHighlights() {
    for (const field of [title, body]) {
      const layer = $(field.id + '-highlights');
      const ranges = mergeIssueRanges(
        field.value,
        highlightIssues.filter((issue) => issue.field === field.id),
      );
      layer.replaceChildren();
      layer.hidden = ranges.length === 0;
      if (!ranges.length) continue;
      const text = document.createElement('div');
      text.className = 'highlight-text';
      const computed = getComputedStyle(field);
      for (const key of [
        'fontFamily',
        'fontSize',
        'fontWeight',
        'fontStyle',
        'fontSynthesis',
        'fontStretch',
        'fontKerning',
        'fontFeatureSettings',
        'letterSpacing',
        'lineHeight',
        'writingMode',
        'textOrientation',
        'direction',
        'textTransform',
        'paddingTop',
        'paddingRight',
        'paddingBottom',
        'paddingLeft',
        'tabSize',
        'wordBreak',
        'overflowWrap',
        'whiteSpace',
      ] as const)
        text.style[key] = computed[key];
      for (const key of [
        'lineBreak',
        'textIndent',
        'fontVariant',
        'fontVariationSettings',
        'wordSpacing',
        'textRendering',
      ] as const)
        text.style[key] = computed[key];
      for (const key of ['text-spacing-trim', 'text-autospace'])
        text.style.setProperty(key, computed.getPropertyValue(key));
      layer.style.left = field.clientLeft + 'px';
      layer.style.top = field.clientTop + 'px';
      layer.style.width = text.style.width = field.clientWidth + 'px';
      layer.style.height = text.style.height = field.clientHeight + 'px';
      let position = 0;
      for (const { start, end } of ranges) {
        text.append(document.createTextNode(field.value.slice(position, start)));
        const mark = document.createElement('mark');
        mark.textContent = field.value.slice(start, end);
        text.append(mark);
        position = end;
      }
      text.append(document.createTextNode(field.value.slice(position)));
      if (field.value.endsWith('\n')) text.append(document.createTextNode('\u200b'));
      layer.append(text);
      moveHighlight(field);
    }
  }
  const highlightResize = new ResizeObserver(syncHighlights);
  for (const field of [title, body]) {
    highlightResize.observe(field);
    listen(field, 'scroll', () => moveHighlight(field), { passive: true });
    listen(field, 'scrollend', () => moveHighlight(field));
  }
  document.fonts.ready.then(() => {
    if (!signal.aborted) syncHighlights();
  });
  listen(document.fonts, 'loadingdone', syncHighlights);
  function setCheckBusy(busy: boolean) {
    assessmentBusy = busy;
    $('assessment-open').disabled = busy || publicationBusy;
    if (coverFile) {
      $('cover-open').disabled = $('cover-clear').disabled =
        busy || publicationBusy || recoveringDraft;
    }
    $('tag-open').disabled = busy || publicationBusy || recoveringDraft;
    $('tag-open').hidden = recoveringDraft;
    $('publish').disabled = busy || publicationBusy;

    $('assessment-open').setAttribute('aria-busy', String(busy && !publicationBusy));
  }
  function invalidateAssessment() {
    approvedArticle = checkedArticle = null;
    delete $('assessment-open').dataset.checked;
    const hadResult = highlightIssues.length > 0 || $('check-status').dataset.result === 'true';
    assessmentVersion++;
    assessmentController?.abort();
    assessmentController = null;
    highlightIssues = [];
    syncHighlights();
    setCheckBusy(false);
    checkStatus(hadResult ? '未確認' : '');
  }
  function lockPublication(locked: boolean) {
    title.disabled = body.disabled = locked;
    for (const button of document.querySelectorAll<HTMLButtonElement>(
      '[data-format], #undo, #redo, #auth-logout',
    ))
      button.disabled = locked || composing;
    if (!locked) updateHistoryButtons();
  }
  async function checkArticle(publish = false) {
    if (recoveringDraft || composing || assessmentBusy || publicationBusy) return;
    if (!finishTags()) return;
    if (publish && !title.value.trim()) {
      checkStatus('先に題を記すべし。', 'error');
      title.focus();
      return;
    }
    if (!body.value.trim()) {
      checkStatus(assessmentErrors['empty-input'], 'error');
      return;
    }
    if (!currentUser) {
      if (saveDraft())
        openAuth('古きことばを確かむるには、先に入るべし。下書きはこの手もとに残れり。');
      return;
    }
    if (lengthProblem()) return;
    const reuseChecked =
      publish &&
      checkedArticle?.id === activeDraftId &&
      checkedArticle.title === title.value &&
      checkedArticle.body === body.value;
    const stored = draftStore.drafts.find((draft) => draft.id === activeDraftId);
    const canSkipSave =
      activeDraftId !== null &&
      editingRevision > 0 &&
      stored?.cloudRevision === editingRevision &&
      !stored.localBackup &&
      !hasUnsavedChanges &&
      !pendingSaves.has(activeDraftId) &&
      sameDraftText(stored, localSnapshot());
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
    checkStatus(publish ? '文を掲げつつあり。' : '確かめつつあり。');
    setCheckBusy(true);
    let saved;
    try {
      saved = canSkipSave ? { revision: editingRevision } : await saveCloudDraft();
      if (version !== assessmentVersion || activeDraftId !== article.id) return;
      if (!saved) {
        checkStatus('下書きの留めを確かむべし。文はいまだ確かめず。', 'error');
        return;
      }
      const picture = publish && coverFile?.files?.[0];
      const cover = picture
        ? await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1]);
            reader.onerror = reject;
            reader.readAsDataURL(picture);
          })
        : undefined;
      if (version !== assessmentVersion || activeDraftId !== article.id) return;
      const response = await fetch(publish ? '/api/publish' : '/api/assessment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draftId: article.id,
          revision: saved.revision,
          cachedOnly: reuseChecked,
          cover,
        }),
        signal: AbortSignal.any([signal, controller.signal, AbortSignal.timeout(60000)]),
      });
      if (
        version !== assessmentVersion ||
        article.title !== title.value ||
        article.body !== body.value
      )
        return;
      const result = await response.json();
      if (
        version !== assessmentVersion ||
        activeDraftId !== article.id ||
        article.title !== title.value ||
        article.body !== body.value
      )
        return;
      if (!response.ok) {
        if (result.error === 'assessment-missing') {
          checkStatus('しるしなし。今一度確かむべし。', 'warning');
          $('assessment-open').removeAttribute('data-checked');
          return;
        }
        if (result.error === 'revision-required') {
          rememberAssessment(article, result);
          return showReview(assessmentHighlights(result.passages), publish);
        }
        if (result.error === 'invalid-syntax')
          return showReview(result.issues || [], publish, assessmentErrors[result.error]);
        checkStatus(
          assessmentErrors[result.error] || cloudErrors[result.error] || '古きことばを確かめ得ず。',
          'error',
        );
        return;
      }
      if (!Array.isArray(result.passages)) throw new Error('invalid-response');
      rememberAssessment(article, result);
      if (publish && result.post) {
        clearCover();
        const current = draftStore.drafts.find((item) => item.id === article.id);
        if (current) {
          current.publishedPostId = result.post.id;
          try {
            persistDraft(current, 'publishedPostId');
          } catch {
            /* The server already published the saved version. */
          }
          renderDraftDetails();
        }
        checkStatus('文を掲げたり', 'saved');
        notifyReader('文を掲げたり');
        const link = document.createElement('a');
        link.href = '#read-' + result.post.id;
        link.textContent = '掲げし文を読む';
        $('check-actions').append(link);
        loadPublicPosts();
        return;
      }
      if (!isPublicationApproved(result))
        return showReview(assessmentHighlights(result.passages), publish);
      if (publish) return checkStatus(assessmentErrors['invalid-response'], 'error');
      const verdict =
        result.exemption === 'poem-only-v1'
          ? '歌のみなり。掲ぐるに障りなし。'
          : '掲ぐるに障りなし。';
      checkStatus(verdict, 'saved');
      notifyReader(verdict);
    } catch {
      if (version === assessmentVersion)
        checkStatus(
          saved ? assessmentErrors['connection-error'] : '下書きを留め得ず。文はいまだ確かめず。',
          'error',
        );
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
  command('assessment-open', 'click', () => checkArticle());
  command('publish', 'click', () => checkArticle(true));

  const guidePages = [
    [
      '文をひらく',
      '「書く」を開くべし。「新しく書く」は白紙より始む。下書きは「書きつづく」、掲げし文は「改む」より開くべし。',
    ],
    [
      '文を探す',
      '題・文のことば・作者の名を記し、辞書の絵を押すべし。公開札を選べば、同じ札の文をたどれる。',
    ],
    [
      '栞と共有',
      '文を読みつつ「栞」を押せば、この端末に印を残す。名を替へても印は残る。「共有」は文のありかを人に伝ふるものなり。',
    ],
    [
      '公開札',
      '「公開札」にて「札を添ふ」を押し、八枚まで添ふべし。文を掲ぐれば人に見ゆ。「下書きの分類」は己のみ見るものなり。',
    ],
    [
      '下書きの分類',
      '「書く」より「下書きの分類」を開き、「分類を設く」にて名を付け、文を選びて留むべし。',
    ],
    [
      '筆に集中す',
      '用紙の縁の「筆に集中す」にて用紙のみを広げ、「元に戻る」にて戻る。広き画面にては「並べて見る」にて書きつつ見返すべし。',
    ],
    [
      '古文の確かめ',
      '「掲ぐるに障りなし」とあらば題と文を改めぬ限り確かめ直さず。見直すところあらば「初めへ」「次へ」にて印をたどるべし。掲げし文は「掲げ直す」まで改まらず。',
    ],
    [
      '文をたどる',
      '縦の文は右より左へ続く。本文のみ左右へたどるべし。この手引きは「次の頁へ」にてめくる。',
    ],
    [
      '今のことば',
      '今のことばは %%ことば%% と囲むべし。一囲み五十字まで。囲みを続けて置くべからず。',
    ],
    [
      '歌を添ふ',
      '歌は //歌// と囲むべし。句ごとに行を改めば、段を付けて見ゆ。五つの句は、下の二つを一段上ぐ。',
    ],
    [
      '文を書き留む',
      '書き改めてこの巻の別の画面へ移れば、この手もとに控へを留む。名に結びて留むるには「下書きを留む」を押し、「名に結びて下書きを留めたり。」と出るを確かむべし。古文の確かめは一日五度まで。同じ文の確かめ直しは数へず。',
    ],
  ];
  if (view) {
    for (const button of document.querySelectorAll('.guide-open')) {
      listen(button, 'click', () =>
        view.guide({ pages: guidePages, unlimited: Boolean(currentUser?.jevUnlimited) }),
      );
    }
  } else {
    const guideWindow = $('guide-window');
    listen($('guide-refresh'), 'click', renderGuide);
    let guidePage = 0;
    function renderGuide() {
      $('guide-title').textContent = guidePages[guidePage][0];
      $('guide-text').textContent = currentUser?.jevUnlimited
        ? guidePages[guidePage][1].replace(
            '古文の確かめは一日五度まで。',
            'この名では古文の確かめに数の限りなし。',
          )
        : guidePages[guidePage][1];
      $('guide-position').textContent =
        formatCount(guidePage + 1) + '／' + formatCount(guidePages.length);
      $('guide-previous').disabled = guidePage === 0;
      $('guide-next').disabled = guidePage === guidePages.length - 1;
      $('guide-page').scrollLeft = 0;
    }
    for (const button of document.querySelectorAll('.guide-open')) {
      listen(button, 'click', () => {
        renderGuide();
        guideWindow.showModal();
        $('guide-page').focus();
      });
    }
    function closeGuide() {
      guideWindow.close();
      $('header-tools').querySelector('summary')?.focus();
    }
    listen($('guide-close'), 'click', closeGuide);
    listen(guideWindow, 'cancel', (event) => {
      event.preventDefault();
      closeGuide();
    });
    for (const [id, direction] of [
      ['guide-previous', -1],
      ['guide-next', 1],
    ] as const) {
      listen($(id), 'click', () => {
        guidePage = Math.max(0, Math.min(guidePages.length - 1, guidePage + direction));
        renderGuide();
        $('guide-page').focus();
      });
    }
  }

  function route(focus = true) {
    if (composing) {
      routePending = true;
      return;
    }
    const path = location.pathname.replace(/\/$/, '');
    const adminDraft = /^\/admin\/posts\/([a-zA-Z0-9-]+)$/.exec(path);
    const hash =
      location.hash ||
      (adminDraft
        ? '#draft-' + adminDraft[1]
        : path === '/admin/posts'
          ? '#write'
          : path === '/admin/categories'
            ? '#categories'
            : '#list');
    if (deletion?.busy && hash !== renderedHash) {
      window.history.replaceState(null, '', renderedHash);
      return;
    }
    if ($('tag-window').open && hash !== renderedHash) $('tag-window').close();
    if (deletion && hash !== renderedHash) closeDeleteDialog();
    if (!accountPage.hidden && hash !== '#account') {
      if (
        !canLeaveAccount(() => {
          location.hash = hash;
        })
      ) {
        window.history.replaceState(null, '', '/#account');
        return;
      }
      hideAccount();
    }
    if (renderedHash === '#categories') {
      if (
        hash === '#categories' &&
        (categoryChanged() || $('cat-form').getAttribute('aria-busy') === 'true')
      ) {
        window.history.replaceState(null, '', '/admin/categories');
        return;
      }
      if (
        hash !== '#categories' &&
        ($('cat-form').getAttribute('aria-busy') === 'true' ||
          (categoryChanged() &&
            !allowDiscard(() => {
              location.hash = hash;
            })))
      ) {
        window.history.replaceState(null, '', '/admin/categories');
        return;
      }
      categoryChanged = () => false;
    }
    if (hash === '#categories' && renderedHash !== hash)
      categoryReturn = renderedHash === '#account' ? '#account' : '#write';
    if (
      hash === '#account' &&
      renderedHash &&
      renderedHash !== hash &&
      renderedHash !== '#categories'
    )
      accountReturn = renderedHash;
    if (publicationBusy && hash !== renderedHash) {
      window.history.replaceState(null, '', renderedHash);
      return;
    }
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
      notifyReader('手もとに控へたり');
    }
    if (requestedId && !currentUser && sessionRestored) {
      window.history.replaceState(null, '', '/admin/posts');
      route(false);
      openAuth('文を書くには、先に入るべし。');
      return;
    }
    const draft =
      requestedId && !draftWasDeleted(requestedId)
        ? draftStore.drafts.find((item) => item.id === requestedId)
        : null;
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
    const enteringDraft = draft && writing && activeDraftId !== draft.id;
    if (enteringDraft) loadDraft(draft);
    if (!writing) {
      if (activeDraftId) invalidateAssessment();
      activeDraftId = null;
      setFocusMode(false);
      setParallel(false);
      renderDrafts();
    }
    $('document-info').hidden = recoveringDraft;
    $('account-menu').open = false;
    if (requestedId && !draft && storageAvailable && sessionRestored) {
      pageStatus(
        'drafts-status',
        draftWasDeleted(requestedId)
          ? 'この文は消されたり。'
          : 'この文は見つからず。文どもより選ぶべし。',
      );
    }
    for (const link of document.querySelectorAll<HTMLElement>('[data-nav]')) {
      if (!account && !categories && (link.dataset.nav === 'write') === (writing || drafts))
        link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    $('drafts-back').hidden = !(author || categories);
    $('drafts-back').textContent = writing || categories ? '文の管理へ' : '文どもへ';
    $('drafts-back').href = writing || categories ? '#write' : '#list';
    $('read-back').textContent = match && authorAnchor ? '作者の文へ' : '文どもへ';
    $('read-back').href = match && authorAnchor ? '#author-' + authorAnchor : '#list';
    if (categories && categoryReturn === '#account') {
      $('drafts-back').textContent = '名の定めへ';
      $('drafts-back').href = '#account';
    }
    $('posts-refresh').hidden = writing || drafts || account || categories;
    $('cloud-refresh').hidden = !drafts;
    const screen = writing
      ? 'write'
      : drafts
        ? 'drafts'
        : account
          ? 'account'
          : categories
            ? 'categories'
            : match
              ? 'read'
              : 'list';
    if (view) view.screen(screen);
    else
      for (const id of ['list', 'drafts', 'write', 'read', 'categories'])
        $(id + '-view').hidden = screen !== id;
    if (enteringDraft && editingPositions.has(draft.id)) {
      const saved = editingPositions.get(draft.id)!;
      lastFocusedField = saved.field;
      syncFormatTarget();
      saved.field.setSelectionRange(saved.start, saved.end, saved.direction);
      saved.field.scrollLeft = saved.left;
      saved.field.scrollTop = saved.top;
      body.scrollLeft = saved.bodyLeft;
    }
    if (requestedId && !sessionRestored) {
      pageStatus('drafts-status', '名を確かめつつ…');
      $('empty-drafts').hidden = true;
    } else if ($('drafts-status').dataset.pending === 'true') pageStatus('drafts-status', '');
    if (match) {
      loadPost(match[1]);
      $('reading').scrollLeft = 0;
    }
    document.title = `${writing ? draft?.title || '書く' : drafts ? '文の管理' : match ? '文を読む' : '文ども'} — 古文録`;
    if (!categories && path === '/admin/categories' && location.search.includes('edit='))
      window.history.replaceState(null, '', path + location.hash);
    const admin = requestedId
      ? '/admin/posts/' + requestedId
      : drafts
        ? '/admin/posts'
        : categories
          ? '/admin/categories'
          : '';
    if (admin && (location.pathname !== admin || location.hash))
      window.history.replaceState(null, '', admin + location.search);
    else if (!admin && path.startsWith('/admin/'))
      window.history.replaceState(null, '', '/' + location.search + hash);
    const fromCategories = renderedHash === '#categories';
    renderedHash = hash;
    if (account && currentUser) {
      void openAccount().then(() => {
        if (
          focus &&
          fromCategories &&
          !accountPage.hidden &&
          document.activeElement === $('account-heading')
        ) {
          if (!$('account-refresh').hidden) $('account-refresh').focus();
          else
            $('account-options').querySelector<HTMLAnchorElement>('a[href="#categories"]')?.focus();
        }
      });
    }
    if (categories) showCategories();
    if ((account || categories) && !currentUser && sessionRestored && !authWindow.open)
      openAuth('先に入り口より入るべし。');
    if (categories || account) document.title = (categories ? '分類' : '名の定め') + ' — 古文録';
    if (focus && !account && !authWindow.open) {
      const origin =
        fromCategories && drafts
          ? $('drafts-view').querySelector<HTMLAnchorElement>('a[href="#categories"]')
          : null;
      (origin ?? (categories ? $('cat-heading') : $('main'))).focus();
    }
  }
  // Drafts are laid out right to left. Keep arrow navigation on the reading links.
  listen($('drafts'), 'keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing)
      return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (!(event.target instanceof Element) || !event.target.matches('.draft-link')) return;
    const row = event.target.closest('.draft-row');
    const next = event.key === 'ArrowLeft' ? row?.nextElementSibling : row?.previousElementSibling;
    const link = next?.querySelector<HTMLAnchorElement>('.draft-link');
    if (!link) return;
    event.preventDefault();
    link.focus({ preventScroll: true });
    next?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  listen(window, 'popstate', () => route());
  listen(window, 'hashchange', () => {
    if (location.hash && location.hash !== renderedHash) route();
  });
  listen(document.querySelector('.skip')!, 'click', (event) => {
    event.preventDefault();
    $('main').focus();
  });
  listen(window, 'beforeunload', (event) => {
    if (hasUnsavedChanges || categoryChanged()) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  route(false);
  if (new URL(location.href).searchParams.get('recovery') === '1') {
    // Do not refresh an old session while exchanging a one-time code.
    queueMicrotask(() => {
      if (!signal.aborted) void completePasswordLink();
    });
  } else {
    restoreSession().then(() => {
      if (signal.aborted) return;
      sessionRestored = true;
      route(false);
    });
  }
  loadPublicPosts();

  // Let sticky navigation and anchor targets track the actual wrapped header.
  const siteHeader = document.querySelector('.site-header')!;
  function syncHeaderHeight() {
    document.documentElement.style.setProperty(
      '--header-height',
      siteHeader.getBoundingClientRect().height + 'px',
    );
  }
  syncHeaderHeight();
  const headerResize = new ResizeObserver(syncHeaderHeight);
  headerResize.observe(siteHeader);

  async function showCategories(refresh = false) {
    const panel = $('categories-view');
    const form = $('cat-form');
    const status = $('cat-status');
    status.textContent = '';
    const list = $('cat-list');
    const name = $('cat-name');
    const choices = $('cat-drafts');
    const add = $('cat-add');
    const reload = $('cat-reload');
    const owner = currentUser?.id;
    const version = (panel.dataset.load = String(Number(panel.dataset.load || 0) + 1));
    const current = () =>
      !panel.hidden && panel.dataset.load === version && currentUser?.id === owner;
    if (!view) panel.hidden = false;
    panel.scrollLeft = 0;
    form.hidden = true;
    form.reset();
    for (const control of form.elements)
      if (control instanceof HTMLElement && 'disabled' in control) control.disabled = false;
    add.hidden = false;
    if (view) {
      view.categories(null);
      view.choices(null);
    } else {
      choices.replaceChildren();
      list.replaceChildren();
    }
    add.disabled = true;
    reload.disabled = false;
    reload.hidden = true;
    reload.onclick = () => showCategories(true);
    if (!owner) {
      report('categories', sessionRestored ? '先に入るべし。' : '名を確かめつつ…');
      return;
    }
    report('categories', '');
    pageStatus('cat-status', refresh ? '読み直しつつ…' : '分類を読みつつ…');
    type Category = { id: string; name: string; draftIds: string[]; revision?: number };
    type CategoryData = { categories: Category[]; drafts: { id: string; title: string }[] };
    let data: CategoryData;
    try {
      data = await cloudRequest<CategoryData>('/api/categories');
    } catch (error) {
      if (current()) {
        reload.hidden = false;
        pageStatus('cat-status', '');
      }
      if (current())
        report(
          'categories',
          errorCode(error) === 'login-required'
            ? '入り直すべし。'
            : '分類を読み得ず。読み直すべし。',
        );
      return;
    }
    if (!current()) return;
    // Preserve full titles in the editor. Only disambiguate labels in this list.
    const counts = new Map<string, number>();
    const keyOf = (name: string) =>
      Array.from(name.trim() || '名なき文')
        .slice(0, 19)
        .join('');
    for (const item of data.drafts) {
      const key = keyOf(item.title);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const originals = new Map(draftStore.drafts.map((item) => [item.id, item]));
    const numbers = new Map<string, number>();
    data.drafts = data.drafts.map((item) => {
      const key = keyOf(item.title);
      if ((counts.get(key) || 0) < 2 && item.title.trim()) return item;
      const n = (numbers.get(key) || 0) + 1;
      numbers.set(key, n);
      const saved = originals.get(item.id);
      const sample =
        saved?.body.slice(0, 32).trim().replace(/\s+/g, ' ') ||
        (saved?.createdAt ? formatJapaneseDate(saved.createdAt) : '');
      const label = Array.from(key).slice(0, 8).join('');
      return { ...item, title: formatCount(n) + '　' + label + (sample ? '　' + sample : '') };
    });
    pageStatus('cat-status', refresh ? '読み直したり。' : '');

    function render(message = '') {
      categoryChanged = () => false;
      form.hidden = true;
      list.hidden = add.hidden = false;
      add.disabled = reload.disabled = false;
      status.textContent = data.categories.length ? '' : '分類いまだなし。';
      report('categories', message);
      if (view) {
        view.choices(null);
        const byId = new Map(data.drafts.map((draft) => [draft.id, draft]));
        view.categories({
          rows: data.categories.map((category) => ({
            id: category.id,
            name: category.name,
            count: formatCount(category.draftIds.length),
            drafts: category.draftIds
              .map((id) => byId.get(id))
              .filter((draft) => draft !== undefined),
          })),
        });
        return;
      }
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
          const draft = data.drafts.find((item) => item.id === id);
          if (!draft) continue;
          const link = document.createElement('a');
          link.href = '#draft-' + draft.id;
          listingTitle(link, draft.title.trim() || '名なき文');
          row.append(link);
        }
        list.append(row);
      }
    }

    function editCategory(category: Omit<Category, 'id'> & { id?: string }, trigger: HTMLElement) {
      if (!current()) return;
      list.hidden = add.hidden = true;
      form.hidden = false;
      status.textContent = '';
      name.value = category.name;
      if (view) view.choices({ drafts: data.drafts, selected: new Set(category.draftIds) });
      else choices.replaceChildren(data.drafts.length ? '分かつべき下書き' : '文いまだなし。');
      const selected = new Set(category.draftIds);
      if (!view)
        for (const draft of data.drafts) {
          const label = document.createElement('label');
          const check = document.createElement('input');
          check.type = 'checkbox';
          check.name = 'draft';
          check.value = draft.id;
          check.checked = selected.has(draft.id);
          const text = document.createElement('span');
          listingTitle(text, draft.title.trim() || '名なき文');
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
        if (view) view.choices(null);
        add.hidden = list.hidden = false;
        status.textContent = '';
        if (category.id && view) {
          window.history.replaceState(null, '', '/admin/categories');
          document.title = '分類 — 古文録';
          (list.querySelector<HTMLElement>('a[href$="' + category.id + '"]') ?? add).focus();
        } else trigger.focus();
      };
      name.focus();
      form.onsubmit = async (event) => {
        event.preventDefault();
        if (!current() || reload.disabled) return;
        if (!name.value.trim() || [...name.value.trim()].length > 64) {
          report('categories', '名は一字より六十四字までとす。');
          name.focus();
          return;
        }
        const body = JSON.stringify({
          ...category,
          name: name.value,
          draftIds: new FormData(form).getAll('draft'),
        });
        const focusAfterFailure = document.activeElement;
        form.setAttribute('aria-busy', 'true');
        reload.disabled = true;
        for (const control of form.elements)
          if (control instanceof HTMLElement && 'disabled' in control) control.disabled = true;
        report('categories', '留めつつ…');
        try {
          const result = await cloudRequest<{ category: Category }>('/api/categories', {
            method: 'POST',
            body,
          });
          if (!current()) return;
          if (category.id) Object.assign(category, result.category);
          else data.categories.push(result.category);
          if (view && category.id) {
            window.history.replaceState(null, '', '/admin/categories');
            document.title = '分類 — 古文録';
          }
          render('留めたり。');
          if (!panel.hidden) add.focus();
        } catch (error) {
          if (current())
            report(
              'categories',
              (
                {
                  'duplicate-category': '同じ名の分類あり。',
                  'revision-conflict': '分類か文か、改まりたり。読み直すべし。',
                  'login-required': '入り直すべし。',
                } as Record<string, string>
              )[errorCode(error)] || '留め得ず。再び試むべし。',
            );
        } finally {
          if (current()) {
            form.removeAttribute('aria-busy');
            reload.disabled = false;
            for (const control of form.elements)
              if (control instanceof HTMLElement && 'disabled' in control) control.disabled = false;
            if (!form.hidden)
              (focusAfterFailure instanceof HTMLElement && form.contains(focusAfterFailure)
                ? focusAfterFailure
                : name
              ).focus();
          }
        }
      };
    }
    add.onclick = () => editCategory({ name: '', draftIds: [] }, add);
    render();
    const target = new URLSearchParams(location.search).get('edit');
    if (target && view) {
      const match = data.categories.find((row) => row.id === target);
      if (match) {
        editCategory(match, add);
        document.title = match.name + 'を改む — 古文録';
      } else report('categories', 'その分類は見当たらず。');
    }
  }

  if (!view && 'serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Normal online reading and writing remain available without a worker.
      console.warn('古文録を端末に備へ得ず。');
    });
  }
  const installButton = $('install-app');
  listen(window, 'beforeinstallprompt', (event) => {
    event.preventDefault();
    installButton.hidden = false;
    installButton.onclick = async () => {
      installButton.hidden = true;
      await event.prompt();
      installButton.onclick = null;
    };
  });
  listen(window, 'appinstalled', () => {
    installButton.hidden = true;
  });
  function connectivity() {
    report('offline', navigator.onLine ? '' : $('offline-notice').textContent!.trim());
  }
  listen(window, 'offline', connectivity);
  listen(window, 'online', () => {
    connectivity();
    if (!currentUser && !activeDraftId && !authWindow.open)
      restoreSession().then(() => route(false));
    if (!$('list-view').hidden) loadPublicPosts();
  });
  connectivity();

  if (view) view.commands(commands);
  return () => {
    lifetime.abort();
    for (const timer of loadingTimers.values()) clearTimeout(timer);
    postsVersion++;
    readingVersion++;
    reactionVersion++;
    accountReadVersion++;
    assessmentVersion++;
    cancelAnimationFrame(previewFrame);
    clearTimeout(noticeTimer);
    highlightResize.disconnect();
    headerResize.disconnect();
    assessmentController?.abort();
    document.body.classList.remove('only-paper');
    document.documentElement.style.removeProperty('--header-height');
  };
}
