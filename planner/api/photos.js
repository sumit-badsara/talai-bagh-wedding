import { randomBytes } from 'node:crypto';
import { json, route } from '../lib/http.js';
import { checkRoom, hasTarget, isId, UserError, withoutPhoto, withPhoto } from '../lib/plan.js';
import { deletePhoto, readState, savePhoto, updateState } from '../lib/store.js';

// The page shrinks each picture before sending it, so these are generous. Vercel
// refuses a request over 4.5 MB before it gets here.
const MAX = { full: 4_000_000, thumb: 300_000 };

async function jpeg(form, field) {
  const file = form.get(field);
  if (!(file instanceof Blob)) throw new UserError('The picture is missing.');
  if (file.size > MAX[field]) throw new UserError('That picture is too big.', 413);
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) throw new UserError("That file isn't a picture.", 415);
  return bytes;
}

const side = (value) => Math.min(Math.max(Math.round(Number(value)) || 1, 1), 10_000);

export const POST = route(async (request) => {
  const on = new URL(request.url).searchParams.get('on');
  const form = await request.formData().catch(() => {
    throw new UserError('The upload was cut off. Please try again.');
  });
  const [full, thumb] = [await jpeg(form, 'full'), await jpeg(form, 'thumb')];
  const size = full.length + thumb.length;

  const state = await readState();
  if (!isId(on) || !hasTarget(state, on)) throw new UserError('That part of the plan no longer exists. Reload the page.', 404);
  checkRoom(state, size);

  const photo = {
    id: randomBytes(9).toString('hex'),
    on,
    w: side(form.get('w')),
    h: side(form.get('h')),
    size,
    at: new Date().toISOString(),
  };
  await savePhoto(photo.id, full, thumb);
  try {
    await updateState((latest) => withPhoto(latest, photo));
  } catch (error) {
    await deletePhoto(photo.id).catch(() => {});
    throw error;
  }
  return json({ photo }, 201);
});

export const DELETE = route(async (request) => {
  const id = new URL(request.url).searchParams.get('id');
  if (!isId(id)) throw new UserError('Which photo?');
  await updateState((state) => withoutPhoto(state, id));
  await deletePhoto(id);
  return json({ ok: true });
});
