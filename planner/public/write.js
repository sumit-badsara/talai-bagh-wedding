// The text editor, and how what it makes is shown. It uses the marks people know
// from WhatsApp: *bold*, and lines starting with "- " for a list. The text is
// stored as typed and only ever shown as text, never as HTML.
import { h, icon } from './dom.js';

const BOLD = /\*(\S(?:[^*\n]*\S)?)\*/;
const LINK = /https?:\/\/[^\s<>"]*[^\s<>"'.,;:!?)\]]/;

function inline(text) {
  const parts = [];
  let rest = text;
  while (rest) {
    const [bold, link] = [BOLD.exec(rest), LINK.exec(rest)];
    const next = [bold, link].filter(Boolean).sort((a, b) => a.index - b.index)[0];
    if (!next) break;
    parts.push(rest.slice(0, next.index));
    parts.push(next === bold ? h('strong', {}, bold[1]) : h('a', { href: link[0], target: '_blank', rel: 'noopener noreferrer' }, link[0]));
    rest = rest.slice(next.index + next[0].length);
  }
  return [...parts, rest];
}

export function rich(text) {
  const blocks = [];
  let items = null;
  let lines = null;
  for (const line of text.split('\n')) {
    const item = /^\s*[-•]\s+(.*)$/.exec(line);
    if (item) {
      if (!items) blocks.push((items = h('ul')));
      items.append(h('li', {}, inline(item[1])));
      lines = null;
    } else if (!line.trim()) {
      items = lines = null;
    } else {
      if (!lines) blocks.push((lines = h('p')));
      else lines.append(h('br'));
      lines.append(...inline(line));
      items = null;
    }
  }
  return h('div', { class: 'rich' }, blocks);
}

// Replaces the chosen text the way typing would, so Undo still works.
function type(area, from, to, text) {
  area.focus();
  area.setSelectionRange(from, to);
  if (!document.execCommand('insertText', false, text)) area.setRangeText(text, from, to, 'end');
  area.dispatchEvent(new Event('input', { bubbles: true }));
}

function bold(area) {
  const { selectionStart: from, selectionEnd: to, value } = area;
  const chosen = value.slice(from, to);
  type(area, from, to, `*${chosen}*`);
  if (!chosen) area.setSelectionRange(from + 1, from + 1);
}

function bullets(area) {
  const { selectionStart, selectionEnd, value } = area;
  const from = value.lastIndexOf('\n', selectionStart - 1) + 1;
  const end = value.indexOf('\n', selectionEnd);
  const to = end < 0 ? value.length : end;
  const lines = value.slice(from, to).split('\n');
  const on = lines.every((line) => line.startsWith('- '));
  type(area, from, to, lines.map((line) => (on ? line.slice(2) : `- ${line}`)).join('\n'));
}

export function editor({ label, name, value = '', placeholder, hideLabel = false, max = 3000 }) {
  const area = h('textarea', { name, placeholder, rows: 3, maxlength: max, 'aria-label': label });
  area.value = value;
  const tool = (text, title, act, className) =>
    h('button', { type: 'button', class: className, title, 'aria-label': `${title}, ${label}`, onclick: () => act(area) }, text);
  return h(
    'div',
    { class: 'field' },
    h('div', { class: 'field-top' }, hideLabel ? h('span') : h('span', { class: 'field-name' }, label), h('div', { class: 'tools' }, tool('B', 'Bold', bold, 'tool strong'), tool(icon('list'), 'List', bullets, 'tool'))),
    area,
  );
}
