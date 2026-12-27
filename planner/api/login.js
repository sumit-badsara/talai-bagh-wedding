import { checkLogin, signInCookie, signOutCookie } from '../lib/auth.js';
import { json, route } from '../lib/http.js';

export const POST = route(
  async (request) => {
    const { username, password } = await request.json().catch(() => ({}));
    if (!checkLogin(username, password)) {
      await new Promise((done) => setTimeout(done, 800)); // slows down guessing
      return json({ error: "That name and password don't match." }, 401);
    }
    return json({ ok: true }, 200, { 'Set-Cookie': signInCookie(request) });
  },
  { open: true },
);

export const DELETE = route(async (request) => json({ ok: true }, 200, { 'Set-Cookie': signOutCookie(request) }), { open: true });
