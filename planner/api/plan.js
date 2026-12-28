import { withPlan } from '../lib/edits.js';
import { json, route, view } from '../lib/http.js';
import { cleanPlan, countSaves, UserError } from '../lib/plan.js';
import { readState, updateState } from '../lib/store.js';

export const GET = route(async () => json(view(await readState())));

export const PUT = route(async (request) => {
  const body = await request.text();
  if (body.length > 1_000_000) throw new UserError('That file is too big for a planner file.', 413);
  let input;
  try {
    input = JSON.parse(body);
  } catch {
    throw new UserError("That file isn't a planner file.");
  }
  const plan = cleanPlan(input);
  return json(view(await updateState((state) => countSaves(withPlan(state, plan)))));
});
