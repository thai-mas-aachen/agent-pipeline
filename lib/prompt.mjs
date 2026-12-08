// Menus of the installer without external tools. On a terminal: a full-screen
// menu on the alternate screen, redrawn on every key. Otherwise (pipes,
// tests): a numbered list on stdout and one answer line from stdin.
import { createInterface, emitKeypressEvents } from 'node:readline';

const TRUECOLOR = /^(truecolor|24bit)$/i.test(process.env.COLORTERM ?? '');
const THEME = {
  text: [[222, 226, 236], [24, 28, 40]],
  bar: [[255, 255, 255], [52, 101, 196]],
  title: [[255, 209, 112], [24, 28, 40]],
  active: [[255, 255, 255], [64, 140, 230]],
  ticked: [[132, 214, 150], [24, 28, 40]],
  help: [[150, 160, 182], [36, 42, 58]],
};

let reader = null;

// Resolves to the chosen indexes (several only with `multi`), or null when cancelled.
export function choose(title, items, { multi = false } = {}) {
  return process.stdin.isTTY && process.stdout.isTTY
    ? chooseOnScreen(title, items, multi)
    : chooseByLine(title, items, multi);
}

// Releases stdin after the last plain-text answer, so the process can exit.
export function closePrompt() {
  reader?.rl.close();
  reader = null;
}

async function chooseByLine(title, items, multi) {
  const out = process.stdout;
  out.write(`\n${title}\n${items.map((item, i) => `  ${i + 1}) ${item}`).join('\n')}\n`);
  if (!reader) {
    const rl = createInterface({ input: process.stdin, terminal: false });
    reader = { rl, lines: rl[Symbol.asyncIterator]() };
  }
  for (;;) {
    out.write(multi ? 'Numbers, separated by spaces (empty cancels)> ' : 'Number (empty cancels)> ');
    const { value, done } = await reader.lines.next();
    const answer = done ? '' : value.trim();
    if (answer === '') return null;
    const numbers = answer.split(/[\s,]+/).map(Number);
    const valid = (multi || numbers.length === 1)
      && numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= items.length);
    if (valid) return [...new Set(numbers)].map((n) => n - 1);
    out.write(`Please enter ${multi ? 'numbers' : 'one number'} from 1 to ${items.length}.\n`);
  }
}

function chooseOnScreen(title, items, multi) {
  const { stdin, stdout } = process;
  const ticked = new Set();
  let cursor = 0;
  let top = 0;

  const render = () => {
    const width = stdout.columns || 80;
    const height = stdout.rows || 24;
    const listRows = Math.max(1, height - 6);
    if (cursor < top) top = cursor;
    if (cursor >= top + listRows) top = cursor - listRows + 1;
    const rows = [
      paint(' agent-pipeline installer', THEME.bar, true),
      paint('', THEME.text),
      paint(`  ${title}`, THEME.title, true),
      paint('', THEME.text),
    ];
    for (const i of items.keys()) {
      if (i < top || i >= top + listRows) continue;
      const mark = multi ? (ticked.has(i) ? '[x] ' : '[ ] ') : '';
      if (i === cursor) rows.push(paint(` ▶ ${mark}${items[i]}`, THEME.active, true));
      else rows.push(paint(`   ${mark}${items[i]}`, ticked.has(i) ? THEME.ticked : THEME.text));
    }
    while (rows.length < height - 1) rows.push(paint('', THEME.text));
    const keys = multi
      ? '↑↓ move · Space tick · Enter confirm · q quit'
      : '↑↓ move · Enter choose · q quit';
    const position = items.length > listRows ? `   (${cursor + 1} of ${items.length})` : '';
    rows.push(paint(` ${keys}${position}`, THEME.help));
    stdout.write(rows.map((row, r) => `\x1b[${r + 1};1H${fit(row, width)}`).join('') + '\x1b[0m');
  };

  return new Promise((resolve) => {
    const finish = (result) => {
      stdin.off('keypress', onKey);
      stdout.off('resize', render);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\x1b[0m\x1b[?25h\x1b[?1049l');
      resolve(result);
    };
    const onKey = (_text, key = {}) => {
      if (key.name === 'escape' || key.name === 'q' || (key.ctrl && key.name === 'c')) return finish(null);
      if (key.name === 'up') cursor = (cursor + items.length - 1) % items.length;
      else if (key.name === 'down') cursor = (cursor + 1) % items.length;
      else if (key.name === 'space' && multi) {
        if (!ticked.delete(cursor)) ticked.add(cursor);
      } else if (key.name === 'return') {
        // Enter without ticks takes the highlighted row, so one project needs no Space.
        return finish(ticked.size ? [...ticked].sort((a, b) => a - b) : [cursor]);
      }
      render();
    };
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('keypress', onKey);
    stdout.on('resize', render);
    stdout.write('\x1b[?1049h\x1b[?25l');
    render();
  });
}

// A row is [style, text]; fit() pads or cuts the text to the screen width.
function paint(text, [fg, bg], bold = false) {
  return [`\x1b[0;${bold ? '1;' : ''}${color(38, fg)};${color(48, bg)}m`, text];
}

function fit([style, text], width) {
  const chars = [...text].slice(0, width);
  return style + chars.join('') + ' '.repeat(width - chars.length);
}

function color(layer, [r, g, b]) {
  if (TRUECOLOR) return `${layer};2;${r};${g};${b}`;
  const step = (value) => Math.round((value / 255) * 5);
  return `${layer};5;${16 + 36 * step(r) + 6 * step(g) + step(b)}`;
}
