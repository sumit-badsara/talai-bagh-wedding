// Changes people make on the page. The plan file is only a starting point: once
// loaded, everything in it can be changed here. "mine" lists the fields someone
// has changed on an item, so that a newer file never puts them back.
import { cleanNotes, eventOfStep, EVENT_TEXT, findEvent, hasTarget, isDate, STEP_TEXT, text, UserError } from './plan.js';

const gone = () => new UserError('Someone removed that a moment ago. Reload the page.', 404);
const mark = (item, names) => [...new Set([...(item.mine ?? []), ...names])];

const withEvent = (state, changed) => ({
  ...state,
  plan: { ...state.plan, events: state.plan.events.map((event) => (event.id === changed.id ? changed : event)) },
});

// Only the fields that were sent change, so two people can edit one item.
function changes(fields, sizes) {
  const result = {};
  for (const [name, max] of Object.entries(sizes)) {
    if (fields?.[name] !== undefined) result[name] = text(fields[name], max, name === 'title' ? 'The title' : 'That text');
  }
  if (result.title === '') throw new UserError('It needs a title.');
  return result;
}

// Puts a step after another one, or first when "after" is empty.
function place(steps, step, after) {
  const rest = steps.filter((other) => other.id !== step.id);
  const at = after ? rest.findIndex((other) => other.id === after) : -1;
  if (after && at < 0) throw gone();
  return [...rest.slice(0, at + 1), step, ...rest.slice(at + 1)];
}

export function editStep(state, { id, fields, after }) {
  const event = eventOfStep(state, id);
  if (!event) throw gone();
  const old = event.steps.find((step) => step.id === id);
  const changed = changes(fields, STEP_TEXT);
  const step = { ...old, ...changed, mine: mark(old, Object.keys(changed)) };
  const steps = event.steps.map((other) => (other.id === id ? step : other));
  if (after === undefined) return withEvent(state, { ...event, steps });
  return withEvent(state, { ...event, steps: place(steps, step, after), mine: mark(event, ['order']) });
}

export function addStep(state, { event: eventId, fields, after = '', newId }) {
  const event = findEvent(state, eventId);
  if (!event) throw gone();
  if (event.steps.length >= 100) throw new UserError('That event already has 100 moments.');
  const words = Object.fromEntries(Object.keys(STEP_TEXT).map((name) => [name, '']));
  const step = { id: newId, ...words, ...changes({ title: '', ...fields }, STEP_TEXT), own: true };
  return withEvent(state, { ...event, steps: place(event.steps, step, after) });
}

// Photos and comments are never lost with a moment: they move to its event.
export function removeStep(state, { id }) {
  const event = eventOfStep(state, id);
  if (!event) return state;
  const step = event.steps.find((other) => other.id === id);
  const move = (item) => (item.on === id ? { ...item, on: event.id } : item);
  return {
    ...withEvent(state, {
      ...event,
      steps: event.steps.filter((other) => other.id !== id),
      removed: step.own ? event.removed : [...(event.removed ?? []), id],
    }),
    photos: state.photos.map(move),
    comments: state.comments.map(move),
  };
}

export function editEvent(state, { id, fields }) {
  const event = findEvent(state, id);
  if (!event) throw gone();
  const changed = changes(fields, EVENT_TEXT);
  if (fields?.date !== undefined) {
    if (fields.date && !isDate(fields.date)) throw new UserError("That date isn't one the page can read.");
    changed.date = fields.date;
  }
  if (fields?.notes !== undefined) changed.notes = cleanNotes(fields.notes, event.title).filter((note) => note.title || note.items.length);
  return withEvent(state, { ...event, ...changed, mine: mark(event, Object.keys(changed)) });
}

const words = (value) => {
  const result = text(value, 5000, 'That comment');
  if (!result) throw new UserError('Write something first.');
  return result;
};

export function addComment(state, { on, text: body, newId }, now = Date.now()) {
  if (!hasTarget(state, on)) throw gone();
  if (state.comments.length >= 2000) throw new UserError('That is a lot of comments. Remove some old ones first.');
  return { ...state, comments: [...state.comments, { id: newId, on, text: words(body), at: new Date(now).toISOString() }] };
}

export function editComment(state, { id, text: body }, now = Date.now()) {
  if (!state.comments.some((comment) => comment.id === id)) throw gone();
  const changed = { text: words(body), edited: new Date(now).toISOString() };
  return { ...state, comments: state.comments.map((comment) => (comment.id === id ? { ...comment, ...changed } : comment)) };
}

export const removeComment = (state, { id }) => ({ ...state, comments: state.comments.filter((comment) => comment.id !== id) });

// ---- loading a file ------------------------------------------------------

// Lists "main", with each extra put back behind the item it used to follow.
function weave(main, extras) {
  const result = [...main];
  extras.forEach((step, i) => {
    if (result.some((other) => other.id === step.id)) return;
    let at = -1;
    for (let back = i - 1; back >= 0 && at < 0; back--) at = result.findIndex((other) => other.id === extras[back].id);
    result.splice(at + 1, 0, step);
  });
  return result;
}

const keepMine = (fresh, old) => {
  const kept = Object.fromEntries((old.mine ?? []).filter((name) => name in fresh).map((name) => [name, old[name]]));
  return { ...fresh, ...kept, ...(old.mine && { mine: old.mine }) };
};

// A newer file brings in its text, except where someone has changed, added,
// moved or removed something on the page. Anything with a comment or a photo stays.
export function withPlan(state, plan) {
  const used = new Set([...state.photos, ...state.comments].map((item) => item.on));
  const events = plan.events.map((fresh) => {
    const old = findEvent(state, fresh.id);
    if (!old) return fresh;
    const inFile = new Set(fresh.steps.map((step) => step.id));
    const touched = (step) => step.own || step.mine?.length || used.has(step.id);
    const stays = old.steps
      .filter((step) => inFile.has(step.id) || touched(step))
      .map((step) => (inFile.has(step.id) ? keepMine(fresh.steps.find((other) => other.id === step.id), step) : { ...step, own: true }));
    const comes = fresh.steps
      .filter((step) => !old.removed?.includes(step.id))
      .map((step) => stays.find((other) => other.id === step.id) ?? step);
    return {
      ...keepMine(fresh, old),
      steps: old.mine?.includes('order') ? weave(stays, comes) : weave(comes, stays),
      ...(old.removed && { removed: old.removed }),
    };
  });
  const known = new Set(plan.events.map((event) => event.id));
  const extra = (state.plan?.events ?? []).filter(
    (event) => !known.has(event.id) && (event.mine?.length || used.has(event.id) || event.steps.some((step) => step.own || step.mine?.length || used.has(step.id))),
  );
  return { ...state, plan: { ...plan, events: [...events, ...extra] } };
}
