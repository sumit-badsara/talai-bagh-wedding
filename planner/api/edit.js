import { randomBytes } from 'node:crypto';
import { addComment, addStep, editComment, editEvent, editStep, removeComment, removeStep } from '../lib/edits.js';
import { json, route, view } from '../lib/http.js';
import { countSaves, UserError } from '../lib/plan.js';
import { updateState } from '../lib/store.js';

const actions = { addComment, addStep, editComment, editEvent, editStep, removeComment, removeStep };

export const POST = route(async (request) => {
  const body = await request.text();
  if (body.length > 200_000) throw new UserError('That is too much text to save at once.', 413);
  let input;
  try {
    input = JSON.parse(body);
  } catch {
    input = null;
  }
  const name = input?.do;
  if (typeof name !== 'string' || !Object.hasOwn(actions, name)) throw new UserError("The page and the server don't match. Reload the page.");
  const newId = `own-${randomBytes(8).toString('hex')}`;
  const change = (state) => countSaves(actions[name](state, { ...input, newId }));
  return json({ ...view(await updateState(change)), added: newId });
});
