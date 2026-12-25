import { createBackendHandler } from '../../../server/backend.mjs';
import { createAssessmentHandler } from '../../../server/assessment.mjs';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const backend = createBackendHandler();
const assess = createAssessmentHandler();
async function handle(request: Request): Promise<Response> {
  // Next normalizes loopback names to localhost. Preserve the actual local
  // Host when comparing origins, including the port. Never trust Origin as Host.
  const url = new URL(request.url);
  const host = request.headers.get('host');
  if (url.hostname === 'localhost' && host === '127.0.0.1' + (url.port ? ':' + url.port : '')) {
    url.hostname = '127.0.0.1';
    return backend(new Request(url, request), assess);
  }
  return backend(request, assess);
}
export { handle as GET, handle as POST, handle as DELETE, handle as PATCH, handle as PUT };
