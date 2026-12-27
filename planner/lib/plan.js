// The planner's one document: the event text, plus the list of photos and what
// each one is attached to. Everything here is plain data in, plain data out.

export const LIMITS = {
  // Vercel's free Blob allowance is 1 GB and 2,000 uploads a month, and going
  // over it locks the store for 30 days. A photo costs three uploads (picture,
  // thumbnail, this document), so stop well short.
  photosPer30Days: Number(process.env.PLANNER_PHOTOS_PER_30_DAYS) || 500,
  totalBytes: (Number(process.env.PLANNER_PHOTOS_TOTAL_MB) || 900) * 1024 * 1024,
};

export class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export const emptyState = () => ({ version: 1, plan: null, photos: [], uploads: {} });

const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
export const isId = (value) => typeof value === 'string' && ID.test(value);

const text = (value, max, where) => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new UserError(`${where} should be text.`);
  if (value.length > max) throw new UserError(`${where} is too long.`);
  return value.trim();
};

const list = (value, max, where) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new UserError(`${where} should be a list.`);
  if (value.length > max) throw new UserError(`${where} has too many entries.`);
  return value;
};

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
    const title = text(event?.title, 120, `${where} title`);
    if (!title) throw new UserError(`${where} needs a title.`);
    return {
      id: takeId(event.id, where),
      title,
      date: /^\d{4}-\d{2}-\d{2}$/.test(event.date ?? '') ? event.date : '',
      when: text(event.when, 200, `${where} time`),
      place: text(event.place, 200, `${where} place`),
      look: text(event.look, 400, `${where} look`),
      intro: text(event.intro, 2000, `${where} intro`),
      alert: text(event.alert, 1000, `${where} alert`),
      accent: /^#[0-9a-f]{6}$/i.test(event.accent ?? '') ? event.accent : '',
      steps: list(event.steps, 100, `${title} steps`).map((step, j) => {
        const at = `${title}, step ${j + 1}`;
        const stepTitle = text(step?.title, 200, `${at} title`);
        if (!stepTitle) throw new UserError(`${at} needs a title.`);
        return {
          id: takeId(step.id, at),
          title: stepTitle,
          time: text(step.time, 60, `${at} time`),
          what: text(step.what, 3000, `${at} details`),
          decor: text(step.decor, 3000, `${at} decor`),
          check: text(step.check, 3000, `${at} checks`),
        };
      }),
      notes: list(event.notes, 30, `${title} notes`).map((note, j) => {
        const at = `${title}, note ${j + 1}`;
        return {
          title: text(note?.title, 200, `${at} title`),
          items: list(note?.items, 40, at).map((item) => text(item, 2000, at)).filter(Boolean),
        };
      }),
    };
  });
  return { title: text(input.title, 120, 'The title'), events };
}

// A new file replaces the text only. Photos stay with the id they were added to.
export const withPlan = (state, plan) => ({ ...state, plan });

export const hasTarget = (state, id) =>
  Boolean(state.plan?.events.some((event) => event.id === id || event.steps.some((step) => step.id === id)));

const day = (time) => new Date(time).toISOString().slice(0, 10);

export function checkRoom(state, bytes, now = Date.now()) {
  const from = day(now - 30 * 864e5);
  const recent = Object.entries(state.uploads).reduce((sum, [on, n]) => (on >= from ? sum + n : sum), 0);
  if (recent >= LIMITS.photosPer30Days) {
    throw new UserError(
      `That's ${recent} photos in 30 days, the limit set here to stay inside Vercel's free storage. The README says how to raise it.`,
      429,
    );
  }
  const used = state.photos.reduce((sum, photo) => sum + (photo.size || 0), 0);
  if (used + bytes > LIMITS.totalBytes) {
    throw new UserError("The photo storage is nearly full. Remove some photos first, or see the README for the limit.", 429);
  }
}

export function withPhoto(state, photo, now = Date.now()) {
  const from = day(now - 30 * 864e5);
  const uploads = Object.fromEntries(Object.entries(state.uploads).filter(([on]) => on >= from));
  uploads[day(now)] = (uploads[day(now)] || 0) + 1;
  return { ...state, uploads, photos: [...state.photos, photo] };
}

export const withoutPhoto = (state, id) => ({ ...state, photos: state.photos.filter((photo) => photo.id !== id) });
