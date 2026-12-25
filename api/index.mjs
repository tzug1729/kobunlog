import { createBackendHandler } from '../server/backend.mjs';
import { createAssessmentHandler } from '../server/assessment.mjs';
const backend = createBackendHandler();
const assess = createAssessmentHandler();
export default {
  async fetch(request) {
    const url = new URL(request.url);
    // The rewrite supplies the route. All routes retain their server guards,
    // including direct requests to this function.
    const route = url.searchParams.get('route');
    if (route) {
      if (!['auth','drafts','assessment','posts','publish','account','reactions','categories'].includes(route)) return new Response(null,{status:404});
      url.pathname = '/api/' + route;
      url.searchParams.delete('route');
      request = new Request(url, request);
    }
    return backend(request, assess);
  },
};
