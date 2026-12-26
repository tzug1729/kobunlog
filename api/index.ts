import { createBackendHandler } from '../server/backend.ts';
import { createAssessmentHandler } from '../server/assessment.ts';
const backend = createBackendHandler();
const assess = createAssessmentHandler();
const handler = {
  async fetch(request: Request) {
    const url = new URL(request.url);
    // The rewrite supplies the route. All routes retain their server guards,
    // including direct requests to this function.
    const route = url.searchParams.get('route');
    if (route) {
      if (
        ![
          'auth',
          'drafts',
          'assessment',
          'posts',
          'publish',
          'account',
          'reactions',
          'categories',
        ].includes(route)
      )
        return new Response(null, { status: 404 });
      url.pathname = '/api/' + route;
      url.searchParams.delete('route');
      request = new Request(url, request);
    }
    return backend(request, assess);
  },
};
export default handler;
