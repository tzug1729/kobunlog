import type { AccountContext } from './backend.ts';
import { createHash, randomBytes } from 'node:crypto';
import { emailInput, displayNameInput, passwordRequirements } from '../shared/content.ts';
import { readAssessmentInput } from './assessment.ts';

// Passwords and one-time authorization codes are neither stored nor returned. Proofs contain a hash of
// the verified session + current address, expire in five minutes, and are single-use.
export async function handleAccount({
  request,
  auth,
  provider,
  withProfile,
  respond,
  serviceKey,
  sessionCookie,
  json,
}: AccountContext) {
  if (request.method === 'GET' && auth.user)
    return respond(200, { user: await withProfile(auth.user, auth.token) });
  if (request.method !== 'POST') return respond(405, { error: 'method-not-allowed' });
  let input;
  try {
    input = await readAssessmentInput(request);
  } catch {
    return respond(400, { error: 'invalid-input' });
  }
  const anonymous = !auth.user;
  if (anonymous && input.action !== 'password-forgot' && input.action !== 'password-verify')
    return respond(401, { error: 'login-required' });
  if (!serviceKey) return respond(503, { error: 'profiles-unavailable' });
  const proof =
    auth.user &&
    createHash('sha256')
      .update(JSON.stringify([auth.token, auth.user.email]))
      .digest('hex');
  if (auth.user && input?.action === 'rename') {
    const name = displayNameInput(input.displayName);
    if (!name) return respond(400, { error: 'invalid-profile' });
    const result = await provider('/rest/v1/rpc/kobunlog_rename', {
      method: 'POST',
      token: auth.token,
      body: { p_username: name.displayName },
    });
    if (!result.ok) return respond(503, { error: 'profiles-unavailable' });
    return respond(200, { user: await withProfile(auth.user, auth.token) });
  }
  if (auth.user && input?.action === 'email') {
    const email = emailInput(input.email);
    if (!email) return respond(400, { error: 'invalid-email' });
    if (email === auth.user.email) return respond(400, { error: 'same-email' });
    const available = await provider('/rest/v1/rpc/kobunlog_signup_available', {
      method: 'POST',
      admin: true,
      body: { p_username: null, p_email: email },
    });
    if (!available.ok || typeof available.data?.email !== 'boolean')
      return respond(503, { error: 'profiles-unavailable' });
    if (!available.data.email) return respond(409, { error: 'email-taken' });
    const result = await provider('/auth/v1/user', {
      method: 'PUT',
      token: auth.token,
      body: { email },
    });
    if (!result.ok)
      return respond(result.status === 429 ? 429 : 400, {
        error: result.status === 429 ? 'auth-limit' : 'email-change-failed',
      });
    return respond(200, { confirmationRequired: true });
  }
  function verifierCookie(value: string) {
    return (
      'kobunlog_password_verifier=' +
      value +
      '; Path=/api/account; HttpOnly; SameSite=Strict; Max-Age=' +
      (value ? 600 : 0) +
      (new URL(request.url).protocol === 'https:' ? '; Secure' : '')
    );
  }
  if (input?.action === 'password-link' || input?.action === 'password-forgot') {
    const forgot = input.action === 'password-forgot';
    const email = emailInput(forgot ? input.email : auth.user?.email);
    if (!email) return respond(400, { error: 'invalid-email' });
    if (!forgot && auth.user) {
      const cleared = await provider<boolean>('/rest/v1/rpc/kobunlog_password_proof', {
        method: 'POST',
        admin: true,
        body: { p_owner: auth.user.id, p_session: proof, p_action: 'clear' },
      });
      if (!cleared.ok || cleared.data !== true)
        return respond(503, { error: 'profiles-unavailable' });
    }
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const callback = new URL('/?recovery=1', request.url).href;
    const result = await provider('/auth/v1/recover?redirect_to=' + encodeURIComponent(callback), {
      method: 'POST',
      body: {
        email,
        code_challenge: challenge,
        code_challenge_method: 's256',
      },
    });
    if (
      !result.ok &&
      !(forgot && result.status >= 400 && result.status < 500 && result.status !== 429)
    )
      return respond(result.status === 429 ? 429 : 502, {
        error: result.status === 429 ? 'auth-limit' : 'code-send-failed',
      });
    const response = respond(200, { linkSent: true });
    response.headers.append('Set-Cookie', verifierCookie((forgot ? 'reset.' : '') + verifier));
    return response;
  }
  if (input?.action === 'password-verify') {
    const raw = request.headers
      .get('cookie')
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('kobunlog_password_verifier='))
      ?.slice('kobunlog_password_verifier='.length);
    const forgot = raw?.startsWith('reset.');
    const verifier = forgot ? raw?.slice(6) : raw;
    if (
      (anonymous && !forgot) ||
      typeof input.code !== 'string' ||
      !/^[A-Za-z0-9_-]{8,512}$/.test(input.code) ||
      !verifier ||
      !/^[A-Za-z0-9_-]{43}$/.test(verifier)
    )
      return respond(400, { error: 'invalid-link' });
    const result = await provider<{
      user?: { email?: string; id?: string };
      access_token: string;
      refresh_token: string;
    }>('/auth/v1/token?grant_type=pkce', {
      method: 'POST',
      body: { auth_code: input.code, code_verifier: verifier },
    });
    const session = result.data;
    const email = emailInput(session?.user?.email);
    if (
      !result.ok ||
      !session?.user?.id ||
      !email ||
      (auth.user && (session.user.id !== auth.user.id || email !== auth.user.email)) ||
      typeof session.access_token !== 'string' ||
      typeof session.refresh_token !== 'string'
    )
      return respond(400, { error: 'invalid-link' });
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([session.access_token, email]))
      .digest('hex');
    const recorded = await provider<boolean>('/rest/v1/rpc/kobunlog_password_proof', {
      method: 'POST',
      admin: true,
      body: { p_owner: session.user.id, p_session: fingerprint, p_action: 'verify' },
    });
    if (!recorded.ok || recorded.data !== true)
      return respond(503, { error: 'profiles-unavailable' });
    const response = json(200, { verified: true }, sessionCookie(request, session));
    response.headers.append('Set-Cookie', verifierCookie(''));
    return response;
  }
  if (auth.user && input?.action === 'password') {
    if (
      typeof input.password !== 'string' ||
      !Object.values(passwordRequirements(input.password)).every(Boolean)
    )
      return respond(400, { error: 'weak-password' });
    const consumed = await provider<boolean>('/rest/v1/rpc/kobunlog_password_proof', {
      method: 'POST',
      admin: true,
      body: { p_owner: auth.user.id, p_session: proof, p_action: 'consume' },
    });
    if (!consumed.ok) return respond(503, { error: 'profiles-unavailable' });
    if (consumed.data !== true) return respond(403, { error: 'code-required' });
    const result = await provider('/auth/v1/user', {
      method: 'PUT',
      token: auth.token,
      body: { password: input.password },
    });
    if (!result.ok) {
      const code = result.data?.error_code ?? result.data?.code;
      if (code === 'same_password') return respond(400, { error: 'same-password' });
      if (code === 'weak_password') return respond(400, { error: 'password-policy' });
      if (result.status === 429) return respond(429, { error: 'password-rate-limit' });
      return respond(400, { error: 'password-change-failed' });
    }
    return respond(200, { changed: true });
  }
  return respond(400, { error: 'invalid-input' });
}
