import { json, route } from '../lib/http.js';
import { isId } from '../lib/plan.js';
import { readPhoto } from '../lib/store.js';

export const GET = route(async (request) => {
  const query = new URL(request.url).searchParams;
  const id = query.get('id');
  const body = isId(id) ? await readPhoto(id, query.get('size') === 'full' ? 'full' : 'thumb') : null;
  if (!body) return json({ error: 'That photo is gone.' }, 404);
  return new Response(body, {
    headers: {
      'Content-Type': 'image/jpeg',
      'X-Content-Type-Options': 'nosniff',
      // A photo never changes under its id, so the phone can keep its copy.
      // "private" keeps it out of any shared cache.
      'Cache-Control': 'private, max-age=31536000, immutable',
    },
  });
});
