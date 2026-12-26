import { REACTIONS } from '../prototypes/vertical/reactions.js';
import { handleAccount } from './account.mjs';
import { validTags, parseContent } from '../prototypes/vertical/content.js';
import { handleCategories } from './categories.mjs';
import { passwordRequirements, displayNameInput, emailInput, isPublicationApproved, isPoemOnly } from '../prototypes/vertical/content.js';
import { articleHash, readAssessmentInput } from './assessment.mjs';

const cookieName = 'kobunlog_session';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json = (status, data, cookie) => Response.json(data, { status,
  headers: { 'Cache-Control': 'no-store', ...(cookie ? { 'Set-Cookie': cookie } : {}) } });

function readCookie(request) {
  try {
    const raw = request.headers.get('cookie')?.split(';').map((x) => x.trim()).find((x) => x.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    if (!raw || raw.length > 7000) return null;
    const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (typeof value.access_token !== 'string' || typeof value.refresh_token !== 'string'
      || !/^[\w.-]{1,6000}$/.test(value.access_token) || !/^[\w.-]{1,1000}$/.test(value.refresh_token)) return null;
    return value;
  } catch { return null; }
}
function sessionCookie(request, session) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  const value = session ? Buffer.from(JSON.stringify({ access_token: session.access_token, refresh_token: session.refresh_token })).toString('base64url') : '';
  return cookieName + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + (session ? 2592000 : 0) + secure;
}
function visibleText(node) {
  return node.children ? node.children.map(visibleText).join('') : node.text || '';
}

export function matchesPost(post, query, tag) {
  const fold = value => value.normalize('NFKC').toLowerCase();
  if (tag && !post.tags?.includes(tag)) return false;
  if (!query) return true;
  const term = fold(query);
  return [post.title, post.author_name, ...(post.tags || []),
    ...parseContent(post.body).blocks.map(visibleText)].some(value => fold(value || '').includes(term));
}

export function createBackendHandler({
  url = process.env.NEXT_PUBLIC_SUPABASE_URL,
  publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY,
  adminUserIds = process.env.KOBUNLOG_ADMIN_USER_IDS || '',
  fetcher = fetch,
} = {}) {
  const administrators = new Set(adminUserIds.split(',').map(value => value.trim()).filter(value => uuid.test(value)));
  let base = null;
  try {
    const candidate = new URL(url);
    // Fixed, trusted Supabase host only; never forward credentials to arbitrary
    // URLs from incoming requests, database rows, or redirects.
    if (candidate.protocol === 'https:' && /^[a-z0-9-]+\.supabase\.co$/.test(candidate.hostname)
      && !candidate.username && !candidate.password) base = candidate.origin;
  } catch {}
  const configured = Boolean(base && publishableKey);
  async function provider(path, { method = 'GET', token, body, admin = false } = {}) {
    const response = await fetcher(base + path, { method, redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { apikey: admin ? serviceKey : publishableKey, ...((admin || token) ? { Authorization: 'Bearer ' + (admin ? serviceKey : token) } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    let data;
    try { data = await response.json(); } catch { data = null; }
    return { ok: response.ok, status: response.status, data };
  }
  async function readWithTags(path, options) {
    const response = await provider(path, options);
    // Keep older installations readable while the tag migration rolls out.
    if (response.data?.code === '42703' && path.includes(',tags&')) {
      return provider(path.replace(',tags&', '&'), options);
    }
    return response;
  }
  async function metadata(path, body) {
    if (!serviceKey) return null;
    try { const response = await provider('/rest/v1/rpc/' + path, {method:'POST',admin:true,body}); return response.ok ? response.data : null; }
    catch { return null; } // Metadata failure must not erase or hide article text.
  }
  async function withProfile(user, token) {
    if (administrators.has(user.id)) user = { ...user, jevUnlimited: true };
    try {
      const response = await provider('/rest/v1/kobunlog_profiles?select=display_name,handle&id=eq.' + user.id + '&limit=1', { token });
      const row = response.ok && Array.isArray(response.data) ? response.data[0] : null;
      if (row && typeof row.display_name === 'string' && Array.from(row.display_name).length <= 30
        && typeof row.handle === 'string' && /^[a-z0-9_-]{3,40}$/.test(row.handle)) {
        return { ...user, displayName: row.display_name, handle: row.handle };
      }
    } catch {}
    // Existing accounts still sign in before the profile migration is applied.
    return user;
  }
  async function identity(request) {
    if (!configured) return { user: null, token: null, cookie: null };
    let session = readCookie(request);
    if (!session) return { user: null, token: null, cookie: null };
    let checked = await provider('/auth/v1/user', { token: session.access_token });
    let cookie = null;
    if (checked.status === 401 || checked.status === 403) {
      const refreshed = await provider('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token } });
      if (!refreshed.ok || typeof refreshed.data?.access_token !== 'string' || typeof refreshed.data?.refresh_token !== 'string') {
        return { user: null, token: null, cookie: sessionCookie(request, null) };
      }
      session = refreshed.data;
      checked = await provider('/auth/v1/user', { token: session.access_token });
      cookie = sessionCookie(request, session);
    }
    if (!checked.ok || !uuid.test(checked.data?.id || '')) return { user: null, token: null, cookie };
    return { user: { id: checked.data.id, ...(emailInput(checked.data.email) ? { email: emailInput(checked.data.email) } : {}) }, token: session.access_token, cookie };
  }
  async function handle(request, assess) {
    const pathname = new URL(request.url).pathname;
    if (!['/api/auth','/api/account','/api/posts','/api/drafts','/api/assessment','/api/publish','/api/reactions','/api/categories'].includes(pathname)) return json(404, { error: 'not-found' });
    const unsafe = !['GET', 'HEAD'].includes(request.method);
    if (unsafe && (request.headers.get('origin') !== new URL(request.url).origin || request.headers.get('sec-fetch-site') === 'cross-site')) return json(403, { error: 'origin-denied' });
    if (unsafe && request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return json(415, { error: 'invalid-input' });
    if (pathname === '/api/auth' && request.method === 'POST') {
      let input;
      try { input = await readAssessmentInput(request); } catch { return json(400, { error: 'invalid-input' }); }
      if (input?.action === 'logout') {
        if (configured) {
          const session = readCookie(request);
          if (session) {
            // Local sign-out must still clear the browser cookie during an outage.
            try { await provider('/auth/v1/logout?scope=local', { method: 'POST', token: session.access_token }); } catch {}
          }
        }
        return json(200, { user: null }, sessionCookie(request, null));
      }
      if (!configured) return json(503, { error: 'not-configured' });
      if (!['login', 'signup'].includes(input?.action) || !emailInput(input.email)
        || typeof input.password !== 'string' || input.password.length < 8 || input.password.length > 256
        || !/^[A-Za-z0-9]+$/.test(input.password)) return json(400, { error: 'invalid-credentials' });
      if (input.action === 'signup' && !Object.values(passwordRequirements(input.password)).every(Boolean)) return json(400, { error: 'weak-password' });
      const profile = input.action === 'signup' ? displayNameInput(input.displayName) : null;
      if (input.action === 'signup' && !profile) return json(400, { error: 'invalid-profile' });
      if (profile) {
        if (!serviceKey) return json(503, { error: 'profiles-unavailable' });
        const available = await provider('/rest/v1/rpc/kobunlog_signup_available', { method: 'POST', admin: true,
          body: { p_username: profile.displayName, p_email: emailInput(input.email) } });
        if (!available.ok || available.data?.namePolicy !== 'japanese-v1' || typeof available.data?.username !== 'boolean' || typeof available.data?.email !== 'boolean') return json(503, { error: 'profiles-unavailable' });
        if (!available.data.email) return json(409, { error: 'email-taken' });
        if (!available.data.username) return json(400, { error: 'invalid-profile' });
      }
      const response = await provider(input.action === 'signup' ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password',
        { method: 'POST', body: { email: emailInput(input.email), password: input.password, ...(profile ? { data: { display_name: profile.displayName } } : {}) } });
      if (!response.ok) return json(response.status === 429 ? 429 : 400, { error: response.status === 429 ? 'auth-limit' : ['user_already_exists','email_exists'].includes(response.data?.error_code) ? 'email-taken' : 'auth-failed' });
      if (input.action === 'signup' && Array.isArray(response.data?.user?.identities) && !response.data.user.identities.length) return json(409, { error: 'email-taken' });
      if (input.action === 'signup' && !response.data?.access_token) return json(200, { confirmationRequired: true });
      if (typeof response.data?.access_token !== 'string' || typeof response.data?.refresh_token !== 'string'
        || !uuid.test(response.data?.user?.id || '')) return json(502, { error: 'invalid-response' });
      return json(200, { user: await withProfile({ id: response.data.user.id }, response.data.access_token) }, sessionCookie(request, response.data));
    }
    if (pathname === '/api/posts' && request.method === 'GET') {
      if (!configured) return json(503, { error: 'not-configured' });
      const id = new URL(request.url).searchParams.get('id');
      if (id && !uuid.test(id)) return json(400, { error: 'invalid-input' });
      const author = new URL(request.url).searchParams.get('authorOf');
      if (author && (id || !uuid.test(author))) return json(400, { error: 'invalid-input' });
      const params = new URL(request.url).searchParams;
      const query = (params.get('q') || '').trim();
      const tag = params.get('tag') || '';
      const ids = params.get('ids')?.split(',');
      let offset = Number(params.get('offset') || 0);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2147483647 ||
          query.length > 160 || (tag && !validTags([tag])) ||
          (ids && (ids.length > 40 || ids.some(value => !uuid.test(value)))) ||
          ((id || author) && (query || tag || ids || offset))) return json(400,{error:'invalid-input'});
      const fields = 'id,title,body,author_name,author_handle,published_at,updated_at,tags';
      let next = null;
      let response = author
        ? { ok: true, data: await metadata('kobunlog_author_posts', { p_article: author }) }
        : await readWithTags('/rest/v1/kobunlog_posts?select=' + fields +
          '&order=published_at.desc,id.asc&limit=100&offset=' + offset +
          (id ? '&id=eq.' + id : ids ? '&id=in.(' + ids.join(',') + ')' : ''));
      // Bound work per request. Continue from the first unexamined public row.
      if (!author && !id && !ids) {
        const matches = [];
        for (let batch = 0; batch < 5; batch++) {
          if (batch) response = await readWithTags('/rest/v1/kobunlog_posts?select=' + fields +
            '&order=published_at.desc,id.asc&limit=100&offset=' + offset);
          if (!response.ok || !Array.isArray(response.data)) return json(503, {error:'publication-unavailable'});
          for (const post of response.data) {
            offset++;
            if (matchesPost(post, query, tag)) matches.push(post);
            if (matches.length === 100) break;
          }
          next = response.data.length === 100 || matches.length === 100 ? offset : null;
          if (!next || matches.length === 100) break;
        }
        response = { ok:true, data:matches };
      }
      if (!response.ok || !Array.isArray(response.data)) return json(503, { error: 'publication-unavailable' });
      if (id && !response.data.length) {
        const deleted = await metadata('kobunlog_post_was_deleted', { p_id: id });
        if (deleted === null) return json(503, { error: 'publication-unavailable' });
        return json(deleted === true ? 410 : 404, { error: deleted === true ? 'post-deleted' : 'post-not-found' });
      }
      const counts = response.data.length
        ? await metadata('kobunlog_post_reaction_counts', { p_posts: response.data.map(post => post.id) })
        : null;
      const posts = response.data.map(post => {
        const byKind = counts?.[post.id];
        const valid = byKind && typeof byKind === 'object' && !Array.isArray(byKind)
          && Object.values(byKind).every(count => Number.isSafeInteger(count) && count >= 0);
        const total = valid ? Object.values(byKind).reduce((sum, count) => sum + count, 0) : null;
        return { ...post, reaction_counts: valid ? byKind : null,
          reaction_total: Number.isSafeInteger(total) ? total : null };
      });
      return json(200, {posts, ...(next ? { next } : {})});
    }
    if (pathname === '/api/assessment' && request.method === 'GET') {
      const response = await assess(request);
      const data = await response.json();
      return json(response.status, { ...data, publicationAvailable: Boolean(serviceKey), dailyLimit: 5, monthlyLimit: pathname === '/api/assessment' ? 150 : null });
    }
    const auth = await identity(request);
    if (pathname === '/api/reactions' && request.method === 'GET') {
      if (!configured || !serviceKey) return json(503, { error: 'reactions-unavailable' });
      const postId = new URL(request.url).searchParams.get('postId');
      if (!uuid.test(postId || '')) return json(400, { error: 'invalid-input' });
      const response = await provider('/rest/v1/rpc/kobunlog_read_reactions', { method: 'POST', admin: true,
        body: { p_post: postId, p_owner: auth.user?.id || null } });
      return json(response.ok ? 200 : 503, response.ok ? response.data : { error: 'reactions-unavailable' }, auth.cookie);
    }
    if (pathname === '/api/auth' && request.method === 'GET') return json(200, { configured, supportsProfiles: true, supportsUsername: true, supportsJapaneseNames: true, user: auth.user ? await withProfile(auth.user, auth.token) : null }, auth.cookie);
    if (!configured) return json(503, { error: 'not-configured' });
    if (!auth.user && !(pathname === '/api/account' && request.method === 'POST')) return json(401, { error: 'login-required' }, auth.cookie);
    const respond = (status, data) => json(status, data, auth.cookie);
    if (pathname === '/api/categories') return handleCategories({ request, auth, provider, respond, uuid });
    if (pathname === '/api/account') return handleAccount({request,auth,provider,withProfile,respond,serviceKey,sessionCookie,json});
    if (pathname === '/api/reactions' && request.method === 'POST') {
      let input;
      try { input = await readAssessmentInput(request); } catch { return respond(400, { error: 'invalid-input' }); }
      if (!uuid.test(input?.postId || '') || !REACTIONS.some(item => item.id === input.reactionId) || typeof input.active !== 'boolean') return respond(400, { error: 'invalid-input' });
      if (!serviceKey) return respond(503, { error: 'reactions-unavailable' });
      const response = await provider('/rest/v1/rpc/kobunlog_set_reaction', { method: 'POST', admin: true,
        body: { p_post: input.postId, p_owner: auth.user.id, p_reaction: input.reactionId, p_active: input.active } });
      return respond(response.ok ? 200 : 503, response.ok ? response.data : { error: 'reactions-unavailable' });
    }
    async function reserve(kind) {
      if (kind === 'jev' && administrators.has(auth.user.id)) return { allowed: true, unlimited: true };
      if (!serviceKey) return { allowed: false, status: 503, error: 'usage-unavailable' };
      const response = await provider('/rest/v1/rpc/kobunlog_reserve_usage', { method: 'POST', admin: true,
        body: { p_owner: auth.user.id, p_kind: kind } });
      return response.ok && typeof response.data?.allowed === 'boolean' ? response.data : { allowed: false, status: 503, error: 'usage-unavailable' };
    }
    if (pathname === '/api/drafts' && request.method === 'GET') {
      const id = new URL(request.url).searchParams.get('id');
      if (id !== null) {
        if (!uuid.test(id)) return respond(400, { error: 'invalid-input' });
        const preview = await provider('/rest/v1/rpc/kobunlog_delete_preview', {
          method: 'POST', token: auth.token, body: { p_id: id },
        });
        const snapshot = preview.data;
        if (!preview.ok || !['missing','deleted','private','published'].includes(snapshot?.scope)) {
          return respond(503, { error: 'deletion-unavailable' });
        }
        if (['private','published'].includes(snapshot.scope)
          && (typeof snapshot.title !== 'string' || !Number.isSafeInteger(snapshot.revision) || snapshot.revision <= 0
            || typeof snapshot.excerpt !== 'string' || !(snapshot.createdAt === null || typeof snapshot.createdAt === 'string'))) {
          return respond(502, { error: 'invalid-response' });
        }
        return respond(200, snapshot);
      }

      const response = await readWithTags('/rest/v1/kobunlog_drafts?select=id,title,body,revision,updated_at,tags&owner_id=eq.' + auth.user.id + '&order=updated_at.desc&limit=200', { token: auth.token });
      if (!response.ok) return respond(503, { error: 'storage-unavailable' });
      if (!Array.isArray(response.data)) return respond(502, { error: 'invalid-response' });
      const details = response.data.length ? await metadata('kobunlog_draft_details', {p_owner:auth.user.id,p_drafts:response.data.map(draft=>draft.id)}) : [];
      const drafts = response.data.map(draft=>({ ...draft, ...(Array.isArray(details) ? details.find(row=>row.id===draft.id) || {} : {}) }));
      const deleted = await provider('/rest/v1/rpc/kobunlog_deleted_draft_ids', {
        method: 'POST', token: auth.token, body: {},
      });
      const deletedDrafts = deleted.ok && Array.isArray(deleted.data) ? deleted.data.filter(id => uuid.test(id)) : [];
      return respond(200, { drafts, deletedDrafts });

    }
    if (pathname === '/api/drafts' && request.method === 'DELETE') {
      let input;
      try { input = await readAssessmentInput(request); } catch { return respond(400, { error: 'invalid-input' }); }
      if (!uuid.test(input?.id || '') || !['local','private','published'].includes(input.scope)
        || !Number.isSafeInteger(input.revision) || (input.scope === 'local' ? input.revision !== 0 : input.revision <= 0)) {
        return respond(400, { error: 'invalid-input' });
      }
      const result = await provider('/rest/v1/rpc/kobunlog_delete_draft', {
        method: 'POST', token: auth.token, body: { p_id: input.id, p_scope: input.scope, p_revision: input.revision },
      });
      if (result.data?.code === 'P0412') return respond(409, { error: 'deletion-revision-changed' });
      if (result.data?.code === 'P0409') return respond(409, { error: 'deletion-scope-changed' });
      if (!result.ok) return respond(503, { error: 'deletion-unavailable' });
      if (result.data === null) return respond(404, { error: 'draft-not-found' });
      if (result.data?.id !== input.id || !(result.data.postId === null || uuid.test(result.data.postId))) {
        return respond(502, { error: 'invalid-response' });
      }
      return respond(200, result.data);
    }
    if (pathname === '/api/drafts' && request.method === 'POST') {
      let input;
      try { input = await readAssessmentInput(request); } catch { return respond(400, { error: 'invalid-input' }); }
      if (!uuid.test(input?.id || '') || typeof input.title !== 'string' || typeof input.body !== 'string'
        || Array.from(input.title).length > 160 || Array.from(input.body).length > 20000
        || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) return respond(400, { error: 'invalid-input' });
      // Ownership comes exclusively from the authenticated JWT, not the body.
      if (input.tags !== undefined && !validTags(input.tags)) return respond(400,{error:'invalid-input'});
      const params = { p_id: input.id, p_title: input.title, p_body: input.body, p_expected_revision: input.expectedRevision };
      const save = (tags) => provider(tags ? '/rest/v1/rpc/kobunlog_save_tagged_draft' : '/rest/v1/rpc/kobunlog_save_draft', {
        method: 'POST', token: auth.token, body: tags ? {...params, p_tags:tags} : params,
      });
      let response = await save(input.tags);
      if (response.data?.code === 'PGRST202' && input.tags?.length === 0) response = await save();
      if (response.data?.code === 'P0410') return respond(410, { error: 'draft-deleted' });
      if (!response.ok) return respond(response.status === 409 || ['40001', '23505'].includes(response.data?.code) ? 409 : 503,
        { error: response.status === 409 || ['40001', '23505'].includes(response.data?.code) ? 'revision-conflict' : 'storage-unavailable' });
      const saved = Array.isArray(response.data) ? response.data[0] : response.data;
      if (!saved || saved.id !== input.id || !Number.isSafeInteger(saved.revision)) return respond(502, { error: 'invalid-response' });
      return respond(200, { draft: saved });
    }
    if (['/api/assessment', '/api/publish','/api/reactions'].includes(pathname) && request.method === 'POST') {
      let input;
      try { input = await readAssessmentInput(request); } catch { return respond(400, { error: 'invalid-input' }); }
      if (!uuid.test(input?.draftId || '') || !Number.isSafeInteger(input.revision)) return respond(400, { error: 'invalid-input' });
      const stored = await provider('/rest/v1/kobunlog_drafts?select=id,title,body,revision&owner_id=eq.' + auth.user.id + '&id=eq.' + input.draftId + '&limit=1', { token: auth.token });
      if (!stored.ok) return respond(503, { error: 'storage-unavailable' });
      const draft = Array.isArray(stored.data) ? stored.data[0] : null;
      if (!draft) return respond(404, { error: 'draft-not-found' });
      if (draft.revision !== input.revision) return respond(409, { error: 'revision-conflict' });
      if (pathname === '/api/publish' && !draft.title.trim()) return respond(400, { error: 'empty-title' });
      if (!serviceKey) return respond(503, { error: 'usage-unavailable' });
      const hash = articleHash(draft.title, draft.body);
      const cached = await provider('/rest/v1/kobunlog_assessments?select=result&owner_id=eq.' + auth.user.id + '&content_hash=eq.' + hash + '&limit=1', { admin: true });
      if (!cached.ok || !Array.isArray(cached.data)) return respond(503, { error: 'usage-unavailable' });
      let result = cached.data[0]?.result;
      const reused = Boolean(result);
      if (!result && input.cachedOnly === true) return respond(409, { error:'assessment-missing' });
      if (!result) {
        // Only server-read, owned, exact-version content is classified.
        const response = await assess(new Request(request.url, { method: 'POST',
          headers: { origin: new URL(request.url).origin, 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: draft.title, body: draft.body }) }), { beforeProvider: () => reserve('jev') });
        result = await response.json();
        if (!response.ok) return respond(response.status, result);
        if (result.revision !== hash || (result.exemption ? !(result.exemption === 'poem-only-v1' && isPoemOnly(draft.body) && isPublicationApproved(result)) : !['classical', 'other', 'uncertain'].includes(result.overall?.choice))) return respond(502, { error: 'invalid-response' });
        const recorded = await provider('/rest/v1/rpc/kobunlog_cache_assessment', { method: 'POST', admin: true,
          body: { p_owner: auth.user.id, p_hash: hash, p_title: draft.title, p_body: draft.body, p_result: result } });
        if (!recorded.ok) return respond(503, { error: 'storage-unavailable' });
      }
      if (result.exemption && (!isPoemOnly(draft.body) || !isPublicationApproved(result))) return respond(502, {error:'invalid-response'});
      if (pathname === '/api/assessment') return respond(200, { ...result, cached: reused, publicationAvailable: true });
      if (!isPublicationApproved(result)) return respond(422, { ...result, error: 'revision-required', cached: reused });
      const published = await provider('/rest/v1/rpc/kobunlog_publish', { method: 'POST', admin: true,
        body: { p_owner: auth.user.id, p_draft: draft.id, p_revision: draft.revision, p_hash: hash } });
      if (!published.ok) return respond(published.data?.code === '40001' ? 409 : 503,
        { error: published.data?.code === '40001' ? 'revision-conflict' : 'publication-unavailable' });
      return respond(200, { ...result, cached: reused, publicationAvailable: true, post: published.data });
    }
    return respond(405, { error: 'method-not-allowed' });
  }
  return async (request, assess) => {
    try { return await handle(request, assess); }
    catch { return json(502, { error: 'connection-error' }); }
  };
}
