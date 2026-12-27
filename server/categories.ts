import type { Context } from './backend.ts';
import { readAssessmentInput } from './assessment.ts';

export async function handleCategories({
  request,
  auth,
  provider,
  respond,
  uuid,
}: Context & { uuid: RegExp }) {
  if (!auth.user) return respond(401, { error: 'login-required' });
  const token = auth.token;
  const rpc = (name: string, body: unknown) =>
    provider('/rest/v1/rpc/kobunlog_' + name, {
      method: 'POST',
      token,
      body,
    });
  const unavailable = () => respond(503, { error: 'categories-unavailable' });
  if (request.method === 'GET') {
    const { ok, data } = await rpc('categories_list', {});
    if (!ok || !Array.isArray(data?.categories) || !Array.isArray(data.drafts))
      return unavailable();
    return respond(200, { categories: data.categories, drafts: data.drafts });
  }
  if (request.method !== 'POST' && request.method !== 'DELETE')
    return respond(405, { error: 'method-not-allowed' });
  const invalid = () => respond(400, { error: 'invalid-input' });
  let input;
  try {
    input = await readAssessmentInput(request);
  } catch {
    return invalid();
  }
  const { id = null, revision = 0, name, draftIds } = input ?? {};
  const validId = (value: unknown): value is string =>
    typeof value === 'string' && uuid.test(value);
  if (
    id === null
      ? revision !== 0
      : !validId(id) ||
        typeof revision !== 'number' ||
        !Number.isSafeInteger(revision) ||
        revision < 1
  )
    return invalid();
  if (request.method === 'DELETE') {
    if (!validId(id)) return invalid();
    const result = await provider<string>('/rest/v1/rpc/kobunlog_delete_category', {
      method: 'POST',
      token,
      body: { p_id: id, p_revision: revision },
    });
    if (!result.ok) return unavailable();
    if (result.data === null) return respond(409, { error: 'revision-conflict' });
    if (result.data !== id.toLowerCase()) return unavailable();
    return respond(200, { id: result.data });
  }
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    [...name.trim()].length > 64 ||
    /[\x00-\x1f\x7f]/.test(name) ||
    !Array.isArray(draftIds) ||
    !draftIds.every(validId)
  )
    return invalid();
  const { ok, data } = await rpc('save_category', {
    p_id: id,
    p_revision: revision,
    p_name: name.trim(),
    p_drafts: [...new Set(draftIds.map((value) => value.toLowerCase()))],
  });
  if (data?.code === '23505') return respond(409, { error: 'duplicate-category' });
  if (data?.code === '23503' || (ok && data === null))
    return respond(409, { error: 'revision-conflict' });
  if (!ok || !validId(data?.id)) return unavailable();
  return respond(200, { category: data });
}
