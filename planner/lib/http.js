import { isSignedIn } from './auth.js';
import { UserError } from './plan.js';

export const json = (body, status = 200, headers = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

// What the page needs of the saved document.
export const view = ({ plan, photos, comments }) => ({ plan, photos, comments });

// Wraps a handler with the login check and plain error messages. Every route
// checks the login itself, right beside the code that reads the data.
export const route = (handler, { open = false } = {}) => async (request) => {
  try {
    // Browsers won't let another site send this header, so it can't act for you.
    if (request.method !== 'GET' && request.headers.get('x-planner') !== '1') {
      return json({ error: 'That request was not made by the planner page.' }, 403);
    }
    if (!open && !isSignedIn(request)) return json({ error: 'Please sign in.', signIn: true }, 401);
    return await handler(request);
  } catch (error) {
    if (error instanceof UserError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: 'Something went wrong on the server. Please try again.' }, 500);
  }
};
