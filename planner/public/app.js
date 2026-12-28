import { prepare } from './photos.js';

const app = document.querySelector('#app');
const tray = document.querySelector('#tray');
const viewer = document.querySelector('#viewer');
const wide = matchMedia('(min-width: 940px)');

let state = { plan: null, photos: [] };

// ---- small helpers -------------------------------------------------------

// Builds an element. Text always goes in as text, never as HTML.
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'style') node.style.cssText = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat(3).filter((child) => child !== null && child !== undefined && child !== false && child !== ''));
  return node;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

class Problem extends Error {}

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(path, { ...options, headers: { 'X-Planner': '1', ...options.headers } });
  } catch {
    throw new Problem('No connection. Check your internet and try again.');
  }
  const body = await response.json().catch(() => null);
  if (response.ok && body) return body;
  if (body?.signIn) {
    showLogin();
    throw Object.assign(new Problem('Please sign in again.'), { signIn: true });
  }
  if (response.status === 413) throw new Problem('That picture is too big to send.');
  throw new Problem(body?.error ?? "The planner isn't running at this address.");
}

const longDate = (date) =>
  date
    ? new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    : '';
const photosOn = (id) => state.photos.filter((photo) => photo.on === id);
const src = (photo, size) => `/api/photo?id=${photo.id}&size=${size}`;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const targetTitle = (id) => {
  for (const event of state.plan.events) {
    if (event.id === id) return event.title;
    const step = event.steps.find((item) => item.id === id);
    if (step) return step.title;
  }
  return 'an earlier version of the plan';
};

// ---- signing in and loading ----------------------------------------------

function showLogin() {
  document.title = 'Wedding planner';
  const message = h('p', { class: 'error', role: 'alert' });
  const button = h('button', { class: 'button solid' }, 'Sign in');
  const form = h(
    'form',
    {
      class: 'gate',
      onsubmit: async (event) => {
        event.preventDefault();
        button.disabled = true;
        message.textContent = '';
        try {
          await api('/api/login', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(form))) });
          await load();
        } catch (error) {
          message.textContent = error.message;
        } finally {
          button.disabled = false;
        }
      },
    },
    h('h1', {}, 'Wedding planner'),
    h('p', {}, 'Sign in with the name and password you were given.'),
    h('label', {}, 'Name', h('input', { name: 'username', autocomplete: 'username', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', required: true })),
    h('label', {}, 'Password', h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
    message,
    button,
  );
  if (viewer.open) viewer.close();
  app.replaceChildren(form);
}

async function load() {
  try {
    state = await api('/api/plan');
    render();
  } catch (error) {
    if (error.signIn) return; // the login form is already showing
    app.replaceChildren(
      h('div', { class: 'gate' }, h('h1', {}, 'Wedding planner'), h('p', {}, error.message), h('button', { class: 'button solid', onclick: load }, 'Try again')),
    );
  }
}

async function signOut() {
  await api('/api/login', { method: 'DELETE' }).catch(() => {});
  state = { plan: null, photos: [] };
  showLogin();
}

// ---- the plan file -------------------------------------------------------

function planPicker(label, className) {
  const input = h('input', {
    type: 'file',
    accept: '.json,application/json',
    class: 'file',
    onchange: async () => {
      const [file] = input.files;
      input.value = '';
      if (!file) return;
      if (state.plan && !confirm('Replace the text of the plan with this file? Photos stay where they are.')) return;
      try {
        state = await api('/api/plan', { method: 'PUT', body: await file.text() });
        render();
      } catch (error) {
        alert(error.message);
      }
    },
  });
  return h('label', { class: className }, input, label);
}

// ---- photos --------------------------------------------------------------

function addButton(id, label = 'Add photos') {
  const input = h('input', {
    type: 'file',
    accept: 'image/*,.heic,.heif',
    multiple: true,
    class: 'file',
    'aria-label': `${label} to ${targetTitle(id)}`,
    onchange: () => {
      upload(id, [...input.files]);
      input.value = '';
    },
  });
  return h('label', { class: 'button' }, input, icon('plus'), label);
}

const thumb = (photo, all) =>
  h(
    'button',
    { class: 'thumb', 'aria-label': `Open photo ${all.indexOf(photo) + 1} of ${all.length}, ${targetTitle(photo.on)}`, onclick: () => view(all, all.indexOf(photo)) },
    h('img', { src: src(photo, 'thumb'), alt: '', loading: 'lazy', decoding: 'async', width: photo.w, height: photo.h }),
  );

// data-photos marks every place that shows these photos, so an upload can
// refresh just those and leave the rest of the page where it is.
function grid(id, { withButton = true } = {}) {
  const photos = photosOn(id);
  return h(
    'div',
    { class: 'grid-wrap', 'data-photos': id, 'data-kind': withButton ? 'grid' : 'grid-plain' },
    photos.length > 0 && h('div', { class: 'grid' }, photos.map((photo) => thumb(photo, photos))),
    withButton && addButton(id, photos.length ? 'Add more' : 'Add photos'),
  );
}

function strip(id) {
  const photos = photosOn(id);
  return h(
    'div',
    { class: 'strip', 'data-photos': id, 'data-kind': 'strip', hidden: !photos.length },
    photos.slice(0, 4).map((photo) => thumb(photo, photos)),
    photos.length > 4 && h('button', { class: 'more', 'aria-label': `See all ${photos.length} photos`, onclick: () => view(photos, 4) }, `+${photos.length - 4}`),
  );
}

const kinds = { grid: (id) => grid(id), 'grid-plain': (id) => grid(id, { withButton: false }), strip };

function refreshPhotos(id) {
  for (const node of document.querySelectorAll(`[data-photos="${CSS.escape(id)}"]`)) node.replaceWith(kinds[node.dataset.kind](id));
}

const queue = [];
let working = false;
let finished = 0;
let failures = [];

function showTray() {
  const total = finished + queue.length + (working ? 1 : 0);
  tray.hidden = !working && !failures.length;
  tray.replaceChildren(
    ...(working
      ? [h('p', {}, `Adding photo ${finished + 1} of ${total} to ${targetTitle(working)}…`), h('progress', { max: total, value: finished })]
      : []),
    ...failures.map((line) => h('p', { class: 'error' }, line)),
    ...(!working && failures.length ? [h('button', { class: 'button', onclick: () => ((failures = []), showTray()) }, 'OK')] : []),
  );
}

// One at a time: phones run short of memory on big photos, and one save at a
// time never trips over itself.
async function upload(id, files) {
  queue.push(...files.map((file) => ({ id, file })));
  if (working) return showTray();
  finished = 0;
  failures = [];
  while (queue.length) {
    const next = queue.shift();
    working = next.id;
    showTray();
    try {
      const form = await prepare(next.file);
      const { photo } = await api(`/api/photos?on=${encodeURIComponent(next.id)}`, { method: 'POST', body: form });
      state.photos.push(photo);
      refreshPhotos(next.id);
    } catch (error) {
      failures.push(error instanceof Problem ? `${next.file.name}: ${error.message}` : `${next.file.name} ${error.message}.`);
    }
    finished += 1;
  }
  working = false;
  showTray();
}

addEventListener('beforeunload', (event) => {
  if (working) event.preventDefault();
});

// ---- one photo, large ----------------------------------------------------

let shown = { photos: [], at: 0 };

function view(photos, at) {
  shown = { photos, at };
  drawViewer();
  if (!viewer.open) viewer.showModal();
}

function drawViewer() {
  const { photos, at } = shown;
  const photo = photos[at];
  const step = (by) => () => {
    shown.at = (at + by + photos.length) % photos.length;
    drawViewer();
  };
  viewer.replaceChildren(
    h('div', { class: 'viewer-bar' }, h('p', {}, targetTitle(photo.on), h('span', {}, `${at + 1} of ${photos.length}`)), h('button', { class: 'round', 'aria-label': 'Close', onclick: () => viewer.close() }, icon('close'))),
    h('img', { src: src(photo, 'full'), alt: `Photo for ${targetTitle(photo.on)}`, width: photo.w, height: photo.h, style: `background-image:url("${src(photo, 'thumb')}")` }),
    h(
      'div',
      { class: 'viewer-bar' },
      photos.length > 1 && h('button', { class: 'round', 'aria-label': 'Previous photo', onclick: step(-1) }, icon('back')),
      h('button', { class: 'button', onclick: () => removePhoto(photo) }, 'Remove photo'),
      photos.length > 1 && h('button', { class: 'round', 'aria-label': 'Next photo', onclick: step(1) }, icon('next')),
    ),
  );
}

viewer.addEventListener('keydown', (event) => {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!by || shown.photos.length < 2) return;
  shown.at = (shown.at + by + shown.photos.length) % shown.photos.length;
  drawViewer();
});

async function removePhoto(photo) {
  if (!confirm('Remove this photo for everyone?')) return;
  try {
    await api(`/api/photos?id=${photo.id}`, { method: 'DELETE' });
  } catch (error) {
    return alert(error.message);
  }
  state.photos = state.photos.filter((other) => other.id !== photo.id);
  viewer.close();
  refreshPhotos(photo.on);
}

// ---- pages ---------------------------------------------------------------

const accent = (event) => (event.accent ? `--accent:${event.accent}` : '');

function header(current) {
  const link = (href, title, event) => h('a', { href, 'aria-current': current === (event?.id ?? '') ? 'page' : null, style: event ? accent(event) : null }, title);
  return h('header', { class: 'top' }, h('nav', { 'aria-label': 'Events' }, link('#/', 'Timeline'), state.plan.events.map((event) => link(`#/${event.id}`, event.title, event))));
}

const footer = () => h('footer', {}, planPicker('Replace the plan from a file', 'link'), h('button', { class: 'link', onclick: signOut }, 'Sign out'));

const block = (title, text) => text && h('div', { class: 'block' }, h('h4', {}, title), h('p', {}, text));

const details = (step) => [block('What happens', step.what), block('Decor', step.decor), block('Suggestions and checks', step.check)];

function facts(event) {
  return [
    h('p', { class: 'when' }, [longDate(event.date), event.place].filter(Boolean).join(' · ')),
    event.when && h('p', { class: 'hours' }, event.when),
    event.alert && h('p', { class: 'alert' }, event.alert),
  ];
}

// The timeline: every event in order. On a wide screen the chosen moment opens
// beside it; on a phone it opens in place.
let chosen = null;

function timeline() {
  const panel = h('aside', { class: 'panel', 'aria-live': 'polite' });
  const rows = new Map();

  const body = (event, step, heading) => [
    heading && h('p', { class: 'when' }, [event.title, step.time].filter(Boolean).join(' · ')),
    heading && h('h3', {}, step.title),
    details(step),
    grid(step.id),
    h('a', { class: 'link', href: `#/${event.id}` }, `Everything for ${event.title}`),
  ];

  const draw = () => {
    for (const [id, { event, step, row, button, inline }] of rows) {
      const on = id === chosen;
      row.classList.toggle('on', on);
      button.setAttribute('aria-expanded', String(on));
      inline.replaceChildren(...(on && !wide.matches ? body(event, step, false).flat(3).filter(Boolean) : []));
    }
    const pick = rows.get(chosen);
    panel.style.cssText = pick ? accent(pick.event) : '';
    panel.replaceChildren(
      ...(wide.matches ? (pick ? body(pick.event, pick.step, true).flat(3).filter(Boolean) : [h('p', { class: 'quiet' }, 'Choose a moment to see its details and photos.')]) : []),
    );
  };

  const choose = (id) => {
    chosen = chosen === id && !wide.matches ? null : id;
    draw();
  };

  const row = (event, step) => {
    const inline = h('div', { class: 'inline' });
    const button = h('button', { class: 'moment', onclick: () => choose(step.id) }, step.time && h('span', { class: 'time' }, step.time), h('span', { class: 'name' }, step.title));
    const node = h('li', {}, button, strip(step.id), inline);
    rows.set(step.id, { event, step, row: node, button, inline });
    return node;
  };

  const sections = state.plan.events.map((event) =>
    h(
      'section',
      { class: 'event', style: accent(event) },
      h('h2', {}, h('a', { href: `#/${event.id}` }, event.title, icon('next'))),
      facts(event),
      strip(event.id),
      h('ol', { class: 'rail' }, event.steps.map((step) => row(event, step))),
    ),
  );

  // Photos whose moment is missing from a newer plan file are still shown.
  const known = new Set(state.plan.events.flatMap((event) => [event.id, ...event.steps.map((step) => step.id)]));
  const loose = [...new Set(state.photos.map((photo) => photo.on))].filter((id) => !known.has(id));
  if (loose.length) sections.push(h('section', { class: 'event' }, h('h2', {}, 'Photos from an earlier plan'), loose.map((id) => grid(id, { withButton: false }))));

  if (!rows.has(chosen)) chosen = wide.matches ? (rows.keys().next().value ?? null) : null;
  draw();
  redraw = draw;
  return h('main', { class: 'split' }, h('div', { class: 'events' }, sections), panel);
}

function eventPage(event) {
  return h(
    'main',
    { class: 'page', style: accent(event) },
    h('div', { class: 'intro' }, h('h1', {}, event.title), facts(event), event.look && h('p', { class: 'look' }, event.look), event.intro && h('p', {}, event.intro)),
    h('section', { class: 'general' }, h('h2', {}, 'Photos for the whole event'), grid(event.id)),
    h(
      'ol',
      { class: 'rail full' },
      event.steps.map((step) => h('li', {}, step.time && h('p', { class: 'time' }, step.time), h('h3', {}, step.title), details(step), grid(step.id))),
    ),
    event.notes.length > 0 &&
      h('div', { class: 'notes' }, event.notes.map((note) => h('section', {}, h('h2', {}, note.title), note.items.length === 1 ? h('p', {}, note.items[0]) : h('ul', {}, note.items.map((item) => h('li', {}, item)))))),
  );
}

let redraw = null;
let page = null;

function render() {
  if (!state.plan) {
    document.title = 'Wedding planner';
    app.replaceChildren(
      h('div', { class: 'gate' }, h('h1', {}, 'Nothing here yet'), h('p', {}, 'Choose the plan file to fill in the events. You only need to do this once.'), planPicker('Choose the plan file', 'button solid'), h('button', { class: 'link', onclick: signOut }, 'Sign out')),
    );
    return;
  }
  const id = location.hash.replace(/^#\/?/, '');
  const event = state.plan.events.find((item) => item.id === id);
  const now = event?.id ?? '';
  redraw = null;
  document.title = event ? `${event.title} · ${state.plan.title || 'Wedding planner'}` : state.plan.title || 'Wedding planner';
  app.replaceChildren(header(now), event ? eventPage(event) : timeline(), footer());
  app.querySelector('nav [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  if (page !== null && page !== now) scrollTo(0, 0);
  page = now;
}

addEventListener('hashchange', () => state.plan && !app.querySelector('.gate') && render());
wide.addEventListener('change', () => redraw?.());
load();
