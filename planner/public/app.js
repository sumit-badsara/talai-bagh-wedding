import { h, icon } from './dom.js';
import { prepare } from './photos.js';
import { editor, rich } from './write.js';

const app = document.querySelector('#app');
const tray = document.querySelector('#tray');
const viewer = document.querySelector('#viewer');
const wide = matchMedia('(min-width: 940px)');

const empty = { plan: null, photos: [], comments: [] };
let state = empty;

// ---- small helpers -------------------------------------------------------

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
const longDateTime = (at) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const commentsOn = (id) => state.comments.filter((comment) => comment.on === id);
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
  state = empty;
  editing = null;
  composers.clear();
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
      if (state.plan && !confirm('Load this file? Its text replaces the text nobody has changed here. Your own edits, comments and photos stay.')) return;
      await loadPlan(await file.text());
    },
  });
  return h('label', { class: className }, input, label);
}

async function loadPlan(body) {
  try {
    state = await api('/api/plan', { method: 'PUT', body });
    render();
  } catch (error) {
    alert(error.message);
  }
}

async function loadExample(event) {
  event.target.disabled = true;
  await loadPlan(await fetch('/example.json').then((answer) => answer.text()));
  event.target.disabled = false;
}

// ---- editing -------------------------------------------------------------

// One form is open at a time. Forms and half-written comments are kept as they
// are when the page redraws around them, so nothing typed is lost.
let editing = null;
const composers = new Map();

const save = async (change) => (state = await api('/api/edit', { method: 'POST', body: JSON.stringify(change) }));

const line = (name, label, value = '', props = {}) => {
  const input = h('input', { name, autocomplete: 'off', ...props });
  input.value = value;
  return h('label', { class: 'field' }, h('span', { class: 'field-name' }, label), input);
};

const values = (form) => Object.fromEntries(new FormData(form));

function redrawPage() {
  const [top, panelTop] = [scrollY, app.querySelector('.panel')?.scrollTop ?? 0];
  render();
  scrollTo(0, top);
  app.querySelector('.panel')?.scrollTo(0, panelTop);
}

function openForm(key, build) {
  if (editing?.dirty() && !confirm('You have changes that are not saved. Leave them?')) return;
  editing = { key, ...build() };
  redrawPage();
  if (wide.matches) editing.form.querySelector('input, textarea')?.focus({ preventScroll: true });
  editing.form.scrollIntoView({ block: wide.matches ? 'nearest' : 'start' });
}

const closeForm = () => {
  editing = null;
  redrawPage();
};

// "read" turns the form into the change to send, or null when nothing changed.
function makeForm(content, read, { label = 'Save', remove } = {}) {
  const message = h('p', { class: 'error', role: 'alert' });
  const button = h('button', { class: 'button solid' }, label);
  const run = async (change) => {
    button.disabled = true;
    message.textContent = '';
    try {
      await save(change);
      closeForm();
    } catch (error) {
      message.textContent = error.message;
      button.disabled = false;
    }
  };
  const form = h(
    'form',
    {
      class: 'editor',
      onsubmit: (event) => {
        event.preventDefault();
        const change = read(form);
        if (change) run(change);
        else closeForm();
      },
    },
    content,
    message,
    h('div', { class: 'actions' }, button, h('button', { class: 'button', type: 'button', onclick: closeForm }, 'Cancel'), remove && h('button', { class: 'link', type: 'button', onclick: () => confirm(remove.ask) && run(remove.change) }, remove.label)),
  );
  const start = JSON.stringify([...new FormData(form)]);
  return { form, dirty: () => JSON.stringify([...new FormData(form)]) !== start };
}

const STEP_FIELDS = ['title', 'time', 'what', 'decor', 'check'];

function stepForm(event, step) {
  const others = event.steps.filter((other) => other !== step);
  const before = step ? (event.steps[event.steps.indexOf(step) - 1]?.id ?? '') : (event.steps.at(-1)?.id ?? '');
  const after = h('select', { name: 'after' }, h('option', { value: '' }, 'Nothing, it comes first'), others.map((other) => h('option', { value: other.id }, [other.time, other.title].filter(Boolean).join(' · '))));
  after.value = before;
  return makeForm(
    [
      h('div', { class: 'pair' }, line('title', 'Moment', step?.title, { required: true, maxlength: 200 }), line('time', 'Time', step?.time, { maxlength: 60, placeholder: 'e.g. 10:30 AM' })),
      editor({ name: 'what', label: 'What happens', value: step?.what }),
      editor({ name: 'decor', label: 'Decor', value: step?.decor }),
      editor({ name: 'check', label: 'Suggestions and checks', value: step?.check }),
      h('label', { class: 'field' }, h('span', { class: 'field-name' }, 'Comes after'), after),
    ],
    (form) => {
      const now = values(form);
      if (!step) return { do: 'addStep', event: event.id, after: now.after, fields: Object.fromEntries(STEP_FIELDS.map((name) => [name, now[name]])) };
      const fields = changed(now, step, STEP_FIELDS);
      if (!Object.keys(fields).length && now.after === before) return null;
      return { do: 'editStep', id: step.id, fields, ...(now.after !== before && { after: now.after }) };
    },
    step
      ? { remove: { label: 'Remove this moment', ask: `Remove "${step.title}"? Its photos and comments move to ${event.title}.`, change: { do: 'removeStep', id: step.id } } }
      : { label: 'Add moment' },
  );
}

// Browsers send line breaks as \r\n in forms; the plan keeps plain \n.
const tidy = (text) => (text ?? '').replace(/\r\n/g, '\n').trim();
const changed = (now, old, names) => Object.fromEntries(names.filter((name) => tidy(now[name]) !== tidy(old[name])).map((name) => [name, tidy(now[name])]));

const EVENT_FIELDS = ['title', 'date', 'place', 'when', 'look', 'alert', 'intro'];

function eventForm(event) {
  const asText = (note) => (note.items.length > 1 ? note.items.map((item) => `- ${item}`).join('\n') : (note.items[0] ?? ''));
  const noteFields = (note = { title: '', items: [] }) => h('fieldset', { class: 'note' }, line('note-title', 'Section title', note.title, { maxlength: 200 }), editor({ name: 'note-text', label: 'Text', value: asText(note), max: 20000 }));
  const notes = h('div', { class: 'note-list' }, event.notes.map(noteFields));
  const readNotes = (data) => {
    const texts = data.getAll('note-text');
    return data.getAll('note-title').map((title, i) => ({
      title: tidy(title),
      items: tidy(texts[i]).split('\n').map((item) => item.replace(/^\s*[-•]\s+/, '').trim()).filter(Boolean),
    })).filter((note) => note.title || note.items.length);
  };
  return makeForm(
    [
      h('div', { class: 'pair' }, line('title', 'Event', event.title, { required: true, maxlength: 120 }), line('date', 'Date', event.date, { type: 'date' })),
      h('div', { class: 'pair' }, line('place', 'Place', event.place, { maxlength: 200 }), line('when', 'Time', event.when, { maxlength: 200 })),
      line('look', 'Look', event.look, { maxlength: 400 }),
      editor({ name: 'alert', label: 'Highlighted note', value: event.alert, max: 1000 }),
      editor({ name: 'intro', label: 'About this event', value: event.intro, max: 2000 }),
      h('p', { class: 'field-name' }, 'Sections beside the timeline'),
      notes,
      h('button', { class: 'button', type: 'button', onclick: () => notes.append(noteFields()) }, icon('plus'), 'Add a section'),
      h('p', { class: 'quiet' }, 'Empty a section to remove it.'),
    ],
    (form) => {
      const data = new FormData(form);
      const fields = changed(values(form), event, EVENT_FIELDS);
      const sections = readNotes(data);
      if (JSON.stringify(sections) !== JSON.stringify(event.notes)) fields.notes = sections;
      return Object.keys(fields).length ? { do: 'editEvent', id: event.id, fields } : null;
    },
  );
}

const editButton = (key, build, label = 'Edit') => h('button', { class: 'button', onclick: () => openForm(key, build) }, label);
const openHere = (key) => (editing?.key === key ? editing.form : null);

function addMoment(event) {
  const key = `new-${event.id}`;
  return h('div', { class: 'add-moment' }, openHere(key) ?? h('button', { class: 'button', onclick: () => openForm(key, () => stepForm(event)) }, icon('plus'), 'Add a moment'));
}

// ---- comments ------------------------------------------------------------

function composer(id) {
  if (composers.has(id)) return composers.get(id);
  const message = h('p', { class: 'error', role: 'alert' });
  const button = h('button', { class: 'button' }, 'Save comment');
  const form = h(
    'form',
    {
      class: 'composer',
      onsubmit: async (event) => {
        event.preventDefault();
        const text = tidy(form.elements.text.value);
        if (!text) return form.elements.text.focus();
        button.disabled = true;
        message.textContent = '';
        try {
          await save({ do: 'addComment', on: id, text });
          composers.delete(id);
          refreshComments(id);
        } catch (error) {
          message.textContent = error.message;
          button.disabled = false;
        }
      },
    },
    editor({ name: 'text', label: `Comment on ${targetTitle(id)}`, hideLabel: true, placeholder: 'Write a comment, idea or decision…', max: 5000 }),
    message,
    button,
  );
  composers.set(id, form);
  return form;
}

const comment = (item) => {
  const key = `comment-${item.id}`;
  const open = openHere(key);
  if (open) return h('li', {}, open);
  const build = () =>
    makeForm(editor({ name: 'text', label: 'Comment', hideLabel: true, value: item.text, max: 5000 }), (form) => {
      const text = tidy(values(form).text);
      return text === item.text ? null : { do: 'editComment', id: item.id, text };
    }, { remove: { label: 'Remove comment', ask: 'Remove this comment for everyone?', change: { do: 'removeComment', id: item.id } } });
  return h('li', {}, rich(item.text), h('p', { class: 'stamp' }, longDateTime(item.at), item.edited && ' · edited', h('button', { class: 'link', 'aria-label': 'Edit this comment', onclick: () => openForm(key, build) }, 'Edit')));
};

// "ready" shows the editor straight away; otherwise a button opens it.
function comments(id, ready) {
  const items = commentsOn(id);
  const show = ready || composers.has(id);
  return h(
    'section',
    { class: 'comments', 'data-comments': id, 'data-ready': ready },
    h('h4', {}, 'Comments'),
    items.length > 0 && h('ul', { class: 'comment-list' }, items.map(comment)),
    show
      ? composer(id)
      : h('button', { class: 'button', 'aria-label': `Add a comment to ${targetTitle(id)}`, onclick: () => (composer(id), refreshComments(id), composer(id).elements.text.focus()) }, icon('plus'), 'Add a comment'),
  );
}

const tally = (id) => {
  const n = commentsOn(id).length;
  return h('span', { class: 'tally', 'data-tally': id, hidden: !n }, plural(n, 'comment'));
};

function refreshComments(id) {
  for (const node of document.querySelectorAll(`[data-comments="${CSS.escape(id)}"]`)) node.replaceWith(comments(id, 'ready' in node.dataset));
  for (const node of document.querySelectorAll(`[data-tally="${CSS.escape(id)}"]`)) node.replaceWith(tally(id));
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
  const typed = [...composers.values()].some((form) => form.elements.text.value.trim());
  if (working || typed || editing?.dirty()) event.preventDefault();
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

const footer = () => h('footer', {}, planPicker('Load a plan file', 'link'), h('button', { class: 'link', onclick: signOut }, 'Sign out'));

const block = (title, text) => text && h('div', { class: 'block' }, h('h4', {}, title), rich(text));

// Everything about one moment: its text or the form to change it, then the
// comments and photos people have added.
function moment(event, step, { heading, ready }) {
  const key = `step-${step.id}`;
  const form = openHere(key);
  return [
    form ?? [heading, block('What happens', step.what), block('Decor', step.decor), block('Suggestions and checks', step.check), editButton(key, () => stepForm(event, step), 'Edit this moment')],
    comments(step.id, ready),
    h('section', { class: 'pictures' }, h('h4', {}, 'Photos'), grid(step.id)),
  ];
}

function facts(event) {
  return [
    h('p', { class: 'when' }, [longDate(event.date), event.place].filter(Boolean).join(' · ')),
    event.when && h('p', { class: 'hours' }, event.when),
    event.alert && h('div', { class: 'alert' }, rich(event.alert)),
  ];
}

// The timeline: every event in order. On a wide screen the chosen moment opens
// beside it; on a phone it opens in place.
let chosen = null;

function timeline() {
  const panel = h('aside', { class: 'panel', 'aria-live': 'polite' });
  const rows = new Map();

  const body = (event, step, heading) => [
    moment(event, step, { ready: true, heading: heading && [h('p', { class: 'when' }, [event.title, step.time].filter(Boolean).join(' · ')), h('h3', {}, step.title)] }),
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
    const button = h('button', { class: 'moment', onclick: () => choose(step.id) }, step.time && h('span', { class: 'time' }, step.time), h('span', { class: 'name' }, step.title, tally(step.id)));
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
      addMoment(event),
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
  const key = `event-${event.id}`;
  const form = openHere(key);
  return h(
    'main',
    { class: 'page', style: accent(event) },
    h(
      'div',
      { class: 'intro' },
      form ?? [h('h1', {}, event.title), facts(event), event.look && h('p', { class: 'look' }, event.look), event.intro && rich(event.intro), h('div', { class: 'actions' }, editButton(key, () => eventForm(event), 'Edit event details'))],
    ),
    h('section', { class: 'general' }, h('h2', {}, 'For the whole event'), comments(event.id), h('section', { class: 'pictures' }, h('h4', {}, 'Photos'), grid(event.id))),
    h(
      'div',
      { class: 'moments' },
      h('ol', { class: 'rail full' }, event.steps.map((step) => h('li', {}, moment(event, step, { heading: [step.time && h('p', { class: 'time' }, step.time), h('h3', {}, step.title)] })))),
      addMoment(event),
    ),
    event.notes.length > 0 && h('div', { class: 'notes' }, event.notes.map((note) => h('section', {}, note.title && h('h2', {}, note.title), note.items.length === 1 ? rich(note.items[0]) : h('ul', {}, note.items.map((item) => h('li', {}, rich(item))))))),
  );
}

let redraw = null;
let page = null;

function render() {
  if (!state.plan) {
    document.title = 'Wedding planner';
    app.replaceChildren(
      h('div', { class: 'gate' }, h('h1', {}, 'Nothing here yet'), h('p', {}, 'Start from an example flow for each event, or from a plan file. Either way you can change every word of it here.'), h('button', { class: 'button solid', onclick: loadExample }, 'Start from the example'), planPicker('Choose a plan file', 'button'), h('button', { class: 'link', onclick: signOut }, 'Sign out')),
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
