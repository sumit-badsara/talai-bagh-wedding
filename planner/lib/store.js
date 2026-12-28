// Where things are kept: a private Vercel Blob store when deployed, or a folder
// on disk when run locally with PLANNER_LOCAL_DIR.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { BlobNotFoundError, BlobPreconditionFailedError, del, get, head, put } from '@vercel/blob';
import { emptyState, upgrade, UserError } from './plan.js';

const PLAN = 'planner/plan.json';
const photoPath = (id, size) => `planner/photos/${id}-${size}.jpg`;

class Conflict extends Error {}

const blobStore = {
  // Skips the CDN copy, so a reload right after an upload shows the upload.
  async readPlan() {
    const found = await get(PLAN, { access: 'private', useCache: false });
    return found ? JSON.parse(await new Response(found.stream).text()) : null;
  },
  async planTag() {
    try {
      return (await head(PLAN)).etag;
    } catch (error) {
      if (error instanceof BlobNotFoundError) return null;
      throw error;
    }
  },
  async writePlan(state, tag) {
    const options = { access: 'private', contentType: 'application/json', cacheControlMaxAge: 60 };
    try {
      await put(PLAN, JSON.stringify(state), tag ? { ...options, ifMatch: tag } : { ...options, allowOverwrite: false });
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) throw new Conflict();
      // Someone else made the first copy a moment ago.
      if (!tag && (await this.planTag())) throw new Conflict();
      throw error;
    }
  },
  async writePhoto(id, size, bytes) {
    await put(photoPath(id, size), bytes, { access: 'private', contentType: 'image/jpeg' });
  },
  async readPhoto(id, size) {
    const found = await get(photoPath(id, size), { access: 'private' });
    return found?.stream ?? null;
  },
  async deletePhoto(id) {
    await del([photoPath(id, 'full'), photoPath(id, 'thumb')]);
  },
};

const localStore = (root) => {
  const file = (path) => join(root, path);
  const read = (path) => readFile(file(path)).catch((error) => (error.code === 'ENOENT' ? null : Promise.reject(error)));
  const write = async (path, body) => {
    await mkdir(dirname(file(path)), { recursive: true });
    await writeFile(`${file(path)}.tmp`, body);
    await rename(`${file(path)}.tmp`, file(path));
  };
  let turn = Promise.resolve(); // checks and writes take turns, as they do on Vercel
  const tagOf = (bytes) => (bytes ? createHash('sha1').update(bytes).digest('hex') : null);
  return {
    async readPlan() {
      const bytes = await read(PLAN);
      return bytes && JSON.parse(bytes);
    },
    planTag: async () => tagOf(await read(PLAN)),
    writePlan(state, tag) {
      const mine = turn.then(async () => {
        if (tagOf(await read(PLAN)) !== tag) throw new Conflict();
        await write(PLAN, JSON.stringify(state));
      });
      turn = mine.catch(() => {});
      return mine;
    },
    writePhoto: (id, size, bytes) => write(photoPath(id, size), bytes),
    readPhoto: (id, size) => read(photoPath(id, size)),
    async deletePhoto(id) {
      await Promise.all(['full', 'thumb'].map((size) => rm(file(photoPath(id, size)), { force: true })));
    },
  };
};

let local;
function store() {
  if (process.env.PLANNER_LOCAL_DIR && !process.env.VERCEL) return (local ??= localStore(process.env.PLANNER_LOCAL_DIR));
  if (process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN) return blobStore;
  throw new UserError("Photo storage isn't connected yet. In Vercel, create a private Blob store, connect it to this project, then redeploy.", 503);
}

const current = (saved) => (saved ? upgrade(saved) : emptyState());

export const readState = async () => current(await store().readPlan());

// Two people can save at once. The write only lands on the version it was made
// from; otherwise it is redone on the newer one, so nobody's photo is lost.
export async function updateState(change) {
  const target = store();
  for (let attempt = 0; attempt < 8; attempt++) {
    const tag = await target.planTag();
    const next = change(current(tag && (await target.readPlan())));
    try {
      await target.writePlan(next, tag);
      return next;
    } catch (error) {
      if (!(error instanceof Conflict)) throw error;
      await new Promise((done) => setTimeout(done, 60 * 2 ** attempt * (0.5 + Math.random())));
    }
  }
  throw new UserError('Someone else is saving right now. Try again in a moment.', 409);
}

export const savePhoto = async (id, full, thumb) => {
  await Promise.all([store().writePhoto(id, 'full', full), store().writePhoto(id, 'thumb', thumb)]);
};
export const readPhoto = (id, size) => store().readPhoto(id, size);
export const deletePhoto = (id) => store().deletePhoto(id);
