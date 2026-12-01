const origin = 'https://lesson-studio-learner-origin.raghav56.tech';
const published = /^\/l\/[a-f0-9]{32}(?:\/media\/[a-f0-9-]{36}\/(?:audio|video))?$/;

function unavailable(status) {
  return new Response(null, {
    status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}

export default {
  async fetch(request, env) {
    const { method } = request;
    const { pathname } = new URL(request.url);
    if ((method !== 'GET' && method !== 'HEAD') || !published.test(pathname)) return unavailable(404);
    if (!env.LEARNER_ORIGIN_KEY) return unavailable(503);

    const headers = new Headers({ 'X-Lesson-Origin-Key': env.LEARNER_ORIGIN_KEY });
    const range = request.headers.get('Range');
    if (range) headers.set('Range', range);
    try {
      const response = await fetch(origin + pathname, { method, headers, redirect: 'manual', cache: 'no-store' });
      return response.status >= 300 && response.status < 400 ? unavailable(502) : response;
    } catch {
      return unavailable(502);
    }
  },
};
