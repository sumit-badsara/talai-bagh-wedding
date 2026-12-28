import { json, route } from '../lib/http.js';
import { cleanPlan, UserError, withPlan } from '../lib/plan.js';
import { readState, updateState } from '../lib/store.js';

const view = ({ plan, photos }) => ({ plan, photos });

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
  return json(view(await updateState((state) => withPlan(state, plan))));
});
