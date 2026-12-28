// Runs every route against both kinds of storage: the local folder, and the
// real @vercel/blob library talking to a stand-in for Vercel's servers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';

process.env.PLANNER_USERNAME = 'Family';
process.env.PLANNER_PASSWORD = 'test-only';

const login = await import('../api/login.js');
const plan = await import('../api/plan.js');
const photos = await import('../api/photos.js');
const photo = await import('../api/photo.js');
const edit = await import('../api/edit.js');
const { checkRoom, cleanPlan, countSaves, emptyState, LIMITS, upgrade } = await import('../lib/plan.js');

const site = 'https://planner.example';
const sample = { title: 'Sample', events: [{ id: 'one', title: 'One', date: '2030-01-01', steps: [{ id: 'one-a', title: 'A' }, { id: 'one-b', title: 'B' }] }] };
const jpeg = (size = 400) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size, 7)]);

let cookie = '';
const call = (handler, path, { method = 'GET', body, headers = {}, signedIn = true, fromPage = true } = {}) =>
  handler(new Request(site + path, { method, body, headers: { ...(signedIn && { cookie }), ...(fromPage && { 'x-planner': '1' }), ...headers } }));
const signIn = (username, password) => call(login.POST, '/api/login', { method: 'POST', body: JSON.stringify({ username, password }), signedIn: false });
const load = (body = sample) => call(plan.PUT, '/api/plan', { method: 'PUT', body: JSON.stringify(body) });
const read = async () => (await call(plan.GET, '/api/plan')).json();
const change = (body) => call(edit.POST, '/api/edit', { method: 'POST', body: JSON.stringify(body) });
const changed = async (body) => {
  const answer = await change(body);
  assert.equal(answer.status, 200, JSON.stringify(body));
  return answer.json();
};
const ids = (state) => state.plan.events[0].steps.map((step) => step.id);
const add = (on, full = jpeg(), thumb = jpeg(50)) => {
  const form = new FormData();
  form.set('full', new Blob([full]), 'full.jpg');
  form.set('thumb', new Blob([thumb]), 'thumb.jpg');
  form.set('w', '2000');
  form.set('h', '1500');
  return call(photos.POST, `/api/photos?on=${on}`, { method: 'POST', body: form });
};

// Behaves as Vercel's docs describe: private reads need the token, a second
// write to a path needs allow-overwrite, and x-if-match guards a write.
function fakeBlob() {
  const files = new Map();
  const counts = { put: 0, read: 0 };
  const real = globalThis.fetch;
  const tag = (bytes) => `"${createHash('md5').update(bytes).digest('hex')}"`;
  const fail = (status, code, message) => Response.json({ error: { code, message } }, { status });
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (!/vercel/.test(url.host)) return real(input, init);
    if (headers.get('authorization') !== `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}`) return fail(403, 'forbidden', 'Access denied');
    if (url.host.endsWith('.private.blob.vercel-storage.com')) {
      counts.read += 1;
      const file = files.get(decodeURIComponent(url.pathname.slice(1)));
      return file ? new Response(file.bytes, { headers: { 'content-type': file.type, etag: `W/${tag(file.bytes)}` } }) : new Response('', { status: 404 });
    }
    if (url.pathname.endsWith('/delete')) {
      for (const path of JSON.parse(init.body).urls) files.delete(path);
      return Response.json(null);
    }
    const path = url.searchParams.get('pathname') ?? url.searchParams.get('url');
    const bytes = init.method === 'PUT' && Buffer.from(await new Response(init.body).arrayBuffer());
    const old = files.get(path);
    if (init.method === 'PUT') {
      counts.put += 1;
      assert.equal(headers.get('x-vercel-blob-access'), 'private');
      const match = headers.get('x-if-match');
      if (match && (!old || match !== tag(old.bytes))) return fail(412, 'precondition_failed', 'ETag mismatch');
      if (old && headers.get('x-allow-overwrite') !== '1') return fail(400, 'bad_request', 'This blob already exists');
      files.set(path, { bytes, type: headers.get('x-content-type') });
      return Response.json({ url: `https://x/${path}`, downloadUrl: '', pathname: path, contentType: '', contentDisposition: '', etag: tag(bytes) });
    }
    if (!old) return fail(404, 'not_found', 'Not found');
    return Response.json({ url: '', downloadUrl: '', pathname: path, size: old.bytes.length, contentType: old.type, contentDisposition: '', cacheControl: '', uploadedAt: new Date().toISOString(), etag: tag(old.bytes) });
  };
  return { files, counts, stop: () => (globalThis.fetch = real) };
}

describe('sign in', () => {
  test('wrong details are refused, right ones give a locked-down cookie', async () => {
    assert.equal((await signIn('family', 'nope')).status, 401);
    assert.equal((await signIn('someone', 'test-only')).status, 401);
    const answer = await signIn(' family ', 'test-only');
    assert.equal(answer.status, 200);
    const header = answer.headers.get('set-cookie');
    assert.match(header, /HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/);
    cookie = header.split(';')[0];
  });

  test('nothing is readable or changeable without signing in', async () => {
    for (const [handler, method, path] of [
      [plan.GET, 'GET', '/api/plan'], [plan.PUT, 'PUT', '/api/plan'], [photos.POST, 'POST', '/api/photos?on=one'],
      [photos.DELETE, 'DELETE', '/api/photos?id=x'], [edit.POST, 'POST', '/api/edit'], [photo.GET, 'GET', '/api/photo?id=x'],
    ]) {
      assert.equal((await call(handler, path, { method, signedIn: false })).status, 401, `${method} ${path}`);
    }
  });

  test('a made-up, altered or expired cookie is refused', async () => {
    const [until, mac] = cookie.replace('planner=', '').split('.');
    for (const bad of ['planner=1.2', `planner=${Number(until) + 1}.${mac}`, `planner=${until}`, 'planner=']) {
      assert.equal((await call(plan.GET, '/api/plan', { signedIn: false, headers: { cookie: bad } })).status, 401, bad);
    }
    const { isSignedIn } = await import('../lib/auth.js');
    const request = new Request(site, { headers: { cookie } });
    assert.equal(isSignedIn(request), true);
    assert.equal(isSignedIn(request, Number(until) + 1), false);
  });

  test('a new password signs everyone out', async () => {
    process.env.PLANNER_PASSWORD = 'changed';
    assert.equal((await call(plan.GET, '/api/plan')).status, 401);
    process.env.PLANNER_PASSWORD = 'test-only';
  });

  test('with no login set, nobody gets in', async () => {
    delete process.env.PLANNER_PASSWORD;
    assert.equal((await call(plan.GET, '/api/plan')).status, 503);
    assert.equal((await signIn('family', '')).status, 503);
    process.env.PLANNER_PASSWORD = 'test-only';
  });

  test('requests from another site are refused', async () => {
    assert.equal((await call(plan.PUT, '/api/plan', { method: 'PUT', body: '{}', fromPage: false })).status, 403);
  });

  test('without storage, the message says what to do', async () => {
    const answer = await call(plan.GET, '/api/plan');
    assert.equal(answer.status, 503);
    assert.match((await answer.json()).error, /Blob store/);
  });
});

for (const kind of ['local folder', 'Vercel Blob library']) {
  describe(kind, () => {
    let folder;
    let blob;
    before(async () => {
      if (kind === 'local folder') process.env.PLANNER_LOCAL_DIR = folder = await mkdtemp(join(tmpdir(), 'planner-'));
      else process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_teststore_abc';
    });
    beforeEach(async () => {
      if (folder) await rm(join(folder, 'planner'), { recursive: true, force: true });
      blob?.stop();
      if (!folder) blob = fakeBlob();
    });
    after(async () => {
      blob?.stop();
      if (folder) await rm(folder, { recursive: true, force: true });
      delete process.env.PLANNER_LOCAL_DIR;
      delete process.env.BLOB_READ_WRITE_TOKEN;
    });

    test('starts empty, then holds the loaded plan', async () => {
      assert.deepEqual(await read(), { plan: null, photos: [], comments: [] });
      assert.equal((await load()).status, 200);
      assert.equal((await read()).plan.events[0].steps[1].title, 'B');
    });

    test('a photo comes back as sent, on the item it was added to', async () => {
      await load();
      const full = jpeg(3_000_000);
      const answer = await add('one-b', full);
      assert.equal(answer.status, 201);
      const { photo: added } = await answer.json();
      const [saved] = (await read()).photos;
      assert.equal(saved.id, added.id);
      assert.equal(saved.on, 'one-b');
      const picture = await call(photo.GET, `/api/photo?id=${added.id}&size=full`);
      assert.equal(picture.headers.get('content-type'), 'image/jpeg');
      assert.match(picture.headers.get('cache-control'), /private/);
      assert.deepEqual(Buffer.from(await picture.arrayBuffer()), full);
      assert.equal((await call(photo.GET, `/api/photo?id=${added.id}`, { signedIn: false })).status, 401);
    });

    test('people uploading at the same moment all keep their photos', async () => {
      await load();
      const answers = await Promise.all(['one', 'one-a', 'one-b', 'one-a', 'one-b'].map((on) => add(on)));
      assert.deepEqual(answers.map((answer) => answer.status), [201, 201, 201, 201, 201]);
      assert.equal((await read()).photos.length, 5);
    });

    test('replacing the plan keeps the photos', async () => {
      await load();
      await add('one-b');
      await load({ ...sample, title: 'Newer' });
      const now = await read();
      assert.equal(now.plan.title, 'Newer');
      assert.equal(now.photos.length, 1);
    });

    test('a removed photo is gone', async () => {
      await load();
      const { photo: added } = await (await add('one')).json();
      assert.equal((await call(photos.DELETE, `/api/photos?id=${added.id}`, { method: 'DELETE' })).status, 200);
      assert.equal((await read()).photos.length, 0);
      assert.equal((await call(photo.GET, `/api/photo?id=${added.id}&size=full`)).status, 404);
      if (blob) assert.deepEqual([...blob.files.keys()], ['planner/plan.json']);
    });

    test('bad uploads are refused and leave nothing behind', async () => {
      await load();
      assert.equal((await add('one', Buffer.from('<script>alert(1)</script>'))).status, 415);
      assert.equal((await add('one', jpeg(4_100_000))).status, 413);
      assert.equal((await add('nowhere')).status, 404);
      assert.equal((await add('../plan')).status, 404);
      assert.equal((await read()).photos.length, 0);
      if (blob) assert.equal(blob.files.size, 1);
    });

    test('a bad plan file is refused and the old plan stays', async () => {
      await load();
      for (const bad of [{}, { events: [] }, { events: [{ id: 'A B', title: 'x' }] }, { events: [{ id: 'a', title: 'x' }, { id: 'a', title: 'y' }] }, { events: [{ id: 'a', title: {} }] }]) {
        assert.equal((await load(bad)).status, 400, JSON.stringify(bad));
      }
      assert.equal((await call(plan.PUT, '/api/plan', { method: 'PUT', body: 'not json' })).status, 400);
      assert.equal((await read()).plan.title, 'Sample');
    });

    test('every part of a moment can be changed, and only what was sent changes', async () => {
      await load({ ...sample, events: [{ ...sample.events[0], steps: [{ id: 'one-a', title: 'A', what: 'Old', decor: 'Kept' }] }] });
      await changed({ do: 'editStep', id: 'one-a', fields: { title: 'New', time: '5 PM', what: 'Line one\nLine two' } });
      const [step] = (await read()).plan.events[0].steps;
      assert.deepEqual([step.title, step.time, step.what, step.decor], ['New', '5 PM', 'Line one\nLine two', 'Kept']);
      assert.equal((await change({ do: 'editStep', id: 'one-a', fields: { title: ' ' } })).status, 400);
      assert.equal((await change({ do: 'editStep', id: 'missing', fields: { title: 'x' } })).status, 404);
    });

    test('moments can be added, moved and removed', async () => {
      await load();
      const { added } = await changed({ do: 'addStep', event: 'one', after: 'one-a', fields: { title: 'Mine' } });
      assert.deepEqual(ids(await read()), ['one-a', added, 'one-b']);
      assert.deepEqual(ids(await changed({ do: 'editStep', id: 'one-b', fields: {}, after: '' })), ['one-b', 'one-a', added]);
      await add(added);
      await changed({ do: 'addComment', on: added, text: 'Note' });
      const state = await changed({ do: 'removeStep', id: added });
      assert.deepEqual(ids(state), ['one-b', 'one-a']);
      assert.equal(state.photos[0].on, 'one');
      assert.equal(state.comments[0].on, 'one');
    });

    test('an event and its side sections can be changed', async () => {
      await load();
      await changed({ do: 'editEvent', id: 'one', fields: { place: 'Lawn', date: '2030-02-03', alert: '', notes: [{ title: 'To do', items: ['x', ''] }, { title: '', items: [] }] } });
      const [event] = (await read()).plan.events;
      assert.deepEqual([event.title, event.place, event.date, event.notes], ['One', 'Lawn', '2030-02-03', [{ title: 'To do', items: ['x'] }]]);
      assert.equal((await change({ do: 'editEvent', id: 'one', fields: { date: 'soon' } })).status, 400);
    });

    test('comments can be added, changed and removed', async () => {
      await load();
      const { added } = await changed({ do: 'addComment', on: 'one-a', text: '  *First*\n- idea ' });
      assert.equal((await read()).comments[0].text, '*First*\n- idea');
      await changed({ do: 'editComment', id: added, text: 'Second' });
      const [comment] = (await read()).comments;
      assert.equal(comment.text, 'Second');
      assert.ok(comment.edited);
      assert.equal((await change({ do: 'addComment', on: 'one-a', text: '  ' })).status, 400);
      assert.equal((await change({ do: 'addComment', on: 'nowhere', text: 'x' })).status, 404);
      assert.equal((await changed({ do: 'removeComment', id: added })).comments.length, 0);
    });

    test('people writing at the same moment all keep their comments', async () => {
      await load();
      await Promise.all(['a', 'b', 'c', 'd', 'e'].map((text) => changed({ do: 'addComment', on: 'one', text })));
      assert.deepEqual((await read()).comments.map((comment) => comment.text).sort(), ['a', 'b', 'c', 'd', 'e']);
    });

    test('unknown or malformed changes are refused', async () => {
      await load();
      for (const bad of [null, {}, { do: 'constructor' }, { do: 'toString' }, { do: 'editStep' }, { do: 'editStep', id: 'one-a', fields: { title: {} } }, { do: 'addStep', event: 'one' }]) {
        assert.ok([400, 404].includes((await change(bad)).status), JSON.stringify(bad));
      }
      assert.deepEqual(ids(await read()), ['one-a', 'one-b']);
    });

    test('a newer file fills in around what people did here', async () => {
      const file = (...steps) => ({ events: [{ id: 'one', title: 'One', place: 'File place', steps }] });
      const step = (id, what = 'File text') => ({ id, title: id, what });
      await load(file(step('a'), step('b'), step('c'), step('d'), step('e')));
      await changed({ do: 'editStep', id: 'a', fields: { what: 'My text' } });
      await changed({ do: 'removeStep', id: 'b' });
      const { added } = await changed({ do: 'addStep', event: 'one', after: 'c', fields: { title: 'Mine' } });
      await changed({ do: 'addComment', on: 'd', text: 'Keep me' });
      await changed({ do: 'editEvent', id: 'one', fields: { place: 'My place' } });
      // The newer file rewrites a and c, drops d (which has a comment) and e, and adds f.
      await load({ events: [{ id: 'one', title: 'Renamed', place: 'Newer place', steps: [step('a', 'Newer'), step('b'), step('c', 'Newer'), step('f')] }] });
      const now = await read();
      const [event] = now.plan.events;
      assert.deepEqual(ids(now), ['a', 'c', added, 'd', 'f']);
      assert.deepEqual([event.title, event.place], ['Renamed', 'My place']);
      assert.deepEqual([event.steps[0].what, event.steps[1].what], ['My text', 'Newer']);
      assert.equal(now.comments[0].on, 'd');
    });

    test('an order set here holds when a newer file comes in', async () => {
      const file = (...names) => ({ events: [{ id: 'one', title: 'One', steps: names.map((id) => ({ id, title: id })) }] });
      await load(file('a', 'b', 'c'));
      await changed({ do: 'editStep', id: 'c', fields: {}, after: '' });
      await load(file('a', 'x', 'b', 'c'));
      assert.deepEqual(ids(await read()), ['c', 'a', 'x', 'b']);
    });

    if (kind !== 'local folder') {
      test('a photo costs three writes and an edit one, which the 30-day limit counts on', async () => {
        await load();
        const start = blob.counts.put;
        await add('one');
        assert.equal(blob.counts.put - start, 3);
        await changed({ do: 'addComment', on: 'one', text: 'x' });
        assert.equal(blob.counts.put - start, 4);
      });
    }
  });
}

test('photos stop before edits do, and both before the free allowance runs out', () => {
  const now = Date.parse('2030-02-15T12:00:00Z');
  const spent = (n) => ({ ...emptyState(), saves: { '2030-02-01': n } });
  const photosFull = spent(LIMITS.savesPer30Days * LIMITS.photoShare);
  assert.throws(() => checkRoom(photosFull, 1, now), /30 days/);
  assert.doesNotThrow(() => countSaves(photosFull, 1, now));
  assert.throws(() => countSaves(spent(LIMITS.savesPer30Days), 1, now), /30 days/);
  assert.doesNotThrow(() => checkRoom(photosFull, 1, now + 20 * 864e5));
  assert.throws(() => checkRoom({ ...emptyState(), photos: [{ size: LIMITS.totalBytes }] }, 1, now), /nearly full/);
});

test('a plan saved by the first version still opens', () => {
  const saved = { version: 1, plan: cleanPlan(sample), photos: [{ id: 'p', on: 'one' }], uploads: { '2030-02-01': 2 } };
  assert.deepEqual(upgrade(saved), { version: 1, plan: saved.plan, photos: saved.photos, comments: [], saves: { '2030-02-01': 6 } });
});

test('the built-in example is a valid plan', async () => {
  const example = JSON.parse(await readFile(new URL('../public/example.json', import.meta.url)));
  assert.deepEqual(cleanPlan(example).events.map((event) => event.title), ['Mehendi', 'Haldi', 'Sangeet', 'Wedding']);
});
