// The planner's one document: the event text, plus the list of photos and what
// each one is attached to. Everything here is plain data in, plain data out.

export const LIMITS = {
  // Vercel's free Blob allowance is 1 GB and 2,000 writes a month, and going over
  // it locks the store for 30 days. An edit or comment is one write; a photo is
  // three (picture, thumbnail, this document). Photos stop first, so there is
  // always room left to write things down.
  savesPer30Days: Number(process.env.PLANNER_SAVES_PER_30_DAYS) || 1900,
  photoShare: 0.8,
  totalBytes: (Number(process.env.PLANNER_PHOTOS_TOTAL_MB) || 900) * 1024 * 1024,
};
const PHOTO_SAVES = 3;

export class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export const emptyState = () => ({ version: 1, plan: null, photos: [], comments: [], saves: {} });

// Fills in what a document saved by an earlier version doesn't have yet. That
// one counted photos in "uploads".
export function upgrade({ uploads = {}, ...state }) {
  const saves = { ...state.saves };
  for (const [on, n] of Object.entries(uploads)) saves[on] = (saves[on] || 0) + n * PHOTO_SAVES;
  return { ...emptyState(), ...state, saves };
}

const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
export const isId = (value) => typeof value === 'string' && ID.test(value);

export const text = (value, max, where) => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new UserError(`${where} should be text.`);
  if (value.length > max) throw new UserError(`${where} is too long.`);
  return value.trim();
};

export const list = (value, max, where) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new UserError(`${where} should be a list.`);
  if (value.length > max) throw new UserError(`${where} has too many entries.`);
  return value;
};

// The text fields of each kind of item, and the longest each may be.
export const STEP_TEXT = { title: 200, time: 60, what: 3000, decor: 3000, check: 3000 };
export const EVENT_TEXT = { title: 120, when: 200, place: 200, look: 400, intro: 2000, alert: 1000 };

const fields = (source, sizes, where) =>
  Object.fromEntries(Object.entries(sizes).map(([name, max]) => [name, text(source[name], max, `${where} ${name}`)]));

export const cleanNotes = (notes, where) =>
  list(notes, 30, `${where} notes`).map((note, i) => ({
    title: text(note?.title, 200, `${where}, note ${i + 1} title`),
    items: list(note?.items, 40, `${where}, note ${i + 1}`)
      .map((item) => text(item, 2000, `${where}, note ${i + 1}`))
      .filter(Boolean),
  }));

export const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

// Checks an import file and keeps only the fields the page knows.
export function cleanPlan(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.events) || !input.events.length) {
    throw new UserError("That file isn't a planner file. It needs a list of events.");
  }
  const seen = new Set();
  const takeId = (id, where) => {
    if (!isId(id)) throw new UserError(`${where} needs an id of small letters, digits and hyphens.`);
    if (seen.has(id)) throw new UserError(`The id "${id}" is used twice.`);
    seen.add(id);
    return id;
  };
  const events = list(input.events, 30, 'The list of events').map((event, i) => {
    const where = `Event ${i + 1}`;
    const words = fields(event ?? {}, EVENT_TEXT, where);
    if (!words.title) throw new UserError(`${where} needs a title.`);
    return {
      id: takeId(event.id, where),
      ...words,
      date: isDate(event.date) ? event.date : '',
      accent: /^#[0-9a-f]{6}$/i.test(event.accent ?? '') ? event.accent : '',
      steps: list(event.steps, 100, `${words.title} steps`).map((step, j) => {
        const at = `${words.title}, step ${j + 1}`;
        const stepWords = fields(step ?? {}, STEP_TEXT, at);
        if (!stepWords.title) throw new UserError(`${at} needs a title.`);
        return { id: takeId(step.id, at), ...stepWords };
      }),
      notes: cleanNotes(event.notes, words.title),
    };
  });
  return { title: text(input.title, 120, 'The title'), events };
}

export const findEvent = (state, id) => state.plan?.events.find((event) => event.id === id);
export const eventOfStep = (state, id) => state.plan?.events.find((event) => event.steps.some((step) => step.id === id));
export const hasTarget = (state, id) => Boolean(findEvent(state, id) || eventOfStep(state, id));

const day = (time) => new Date(time).toISOString().slice(0, 10);
const monthAgo = (now) => day(now - 30 * 864e5);

function recentSaves(state, now) {
  return Object.entries(state.saves).reduce((sum, [on, n]) => (on >= monthAgo(now) ? sum + n : sum), 0);
}

// Counts a write, and refuses it if the month's allowance is spent.
export function countSaves(state, n = 1, now = Date.now()) {
  if (recentSaves(state, now) + n > LIMITS.savesPer30Days) {
    throw new UserError("That's the most saves Vercel's free storage allows in 30 days. The README says how to raise the limit on a paid plan.", 429);
  }
  const saves = Object.fromEntries(Object.entries(state.saves).filter(([on]) => on >= monthAgo(now)));
  saves[day(now)] = (saves[day(now)] || 0) + n;
  return { ...state, saves };
}

export function checkRoom(state, bytes, now = Date.now()) {
  if (recentSaves(state, now) + PHOTO_SAVES > LIMITS.savesPer30Days * LIMITS.photoShare) {
    throw new UserError(
      "No more photos for now: this is close to what Vercel's free storage allows in 30 days. Comments and edits still work. The README says how to raise the limit.",
      429,
    );
  }
  const used = state.photos.reduce((sum, photo) => sum + (photo.size || 0), 0);
  if (used + bytes > LIMITS.totalBytes) {
    throw new UserError('The photo storage is nearly full. Remove some photos first, or see the README for the limit.', 429);
  }
}

export const withPhoto = (state, photo, now = Date.now()) => ({
  ...countSaves(state, PHOTO_SAVES, now),
  photos: [...state.photos, photo],
});

export const withoutPhoto = (state, id) => ({ ...countSaves(state), photos: state.photos.filter((photo) => photo.id !== id) });
