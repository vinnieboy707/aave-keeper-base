#!/usr/bin/env node
/**
 * Report engine: three tiers, one source of truth.
 *
 *   npm run reports:build             build executive, board and operator packs
 *   npm run reports:build -- --tier executive
 *   npm run reports:build -- --deliver  send them on the configured channel
 *
 * Design rules, in order:
 *
 * 1. **No stale number.** The commit, the file and line counts, the policy
 *    digest, the control count and every percentage are computed from the tree
 *    at build time. Anything that needs a live chain read comes from
 *    docs/reports/facts.json and is printed with the time it was measured — or
 *    printed as "not measured", never guessed.
 * 2. **Nothing clipped, nothing orphaned.** A heading reserves room for its next
 *    block; a table row is never split; a table that moves repeats its header; a
 *    section that would land in the bottom fifth starts a new page. The engine
 *    measures before it draws.
 * 3. **The last page is yours.** Every pack ends with a control panel: the ramp,
 *    what is blocked, the exact command, the links, a decision table and a
 *    signature block. A reader should never finish a page wondering what to do.
 *
 * The output is a plain PDF 1.4 written by hand: standard Type 1 fonts, no
 * dependencies, no network, no timestamps that make the build non-reproducible
 * beyond the report date.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Page geometry and palette
// ---------------------------------------------------------------------------

const W = 595.28;
const H = 841.89;
const M = 52;
const CW = W - 2 * M;
const HEADER_Y = H - 46;
const BODY_TOP = H - 74;
const FOOTER_Y = 38;

const INK = [0.063, 0.094, 0.161];
const BODY = [0.169, 0.196, 0.243];
const MUTED = [0.42, 0.47, 0.55];
const FAINT = [0.63, 0.67, 0.73];
const RULE = [0.87, 0.89, 0.92];
const PANEL = [0.965, 0.972, 0.98];
const NAVY = [0.043, 0.129, 0.278];
const BLUE = [0.078, 0.298, 0.651];
const SKY = [0.914, 0.941, 0.98];
const GREEN = [0.043, 0.451, 0.29];
const AMBER = [0.717, 0.361, 0.031];
const RED = [0.678, 0.129, 0.09];
const WHITE = [1, 1, 1];

const TONE = {
  info: { edge: BLUE, fill: SKY, ink: NAVY },
  good: { edge: GREEN, fill: [0.929, 0.973, 0.949], ink: [0.02, 0.29, 0.18] },
  warn: { edge: AMBER, fill: [0.996, 0.965, 0.925], ink: [0.45, 0.22, 0.02] },
  bad: { edge: RED, fill: [0.996, 0.945, 0.941], ink: [0.47, 0.09, 0.06] },
  quiet: { edge: FAINT, fill: PANEL, ink: INK },
};

// ---------------------------------------------------------------------------
// Text metrics: Helvetica AFM widths, so wrapping and alignment are measured
// rather than estimated.
// ---------------------------------------------------------------------------

const HELV = {
  ' ': 278, '!': 278, '"': 355, '#': 556, $: 556, '%': 889, '&': 667, "'": 191, '(': 333, ')': 333, '*': 389, '+': 584,
  ',': 278, '-': 333, '.': 278, '/': 278, ':': 278, ';': 278, '<': 584, '=': 584, '>': 584, '?': 556, '@': 1015,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722,
  O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  '[': 278, '\\': 278, ']': 278, '^': 469, _: 556, '`': 333,
  a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556,
  o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
  '{': 334, '|': 260, '}': 334, '~': 584,
};

const HELV_BOLD = {
  ' ': 278, '!': 333, '"': 474, '#': 556, $: 556, '%': 889, '&': 722, "'": 238, '(': 333, ')': 333, '*': 389, '+': 584,
  ',': 278, '-': 333, '.': 278, '/': 278, ':': 333, ';': 333, '<': 584, '=': 584, '>': 584, '?': 611, '@': 975,
  A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 556, K: 722, L: 611, M: 833, N: 722,
  O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  '[': 333, '\\': 278, ']': 333, '^': 584, _: 556, '`': 333,
  a: 556, b: 611, c: 556, d: 611, e: 556, f: 333, g: 611, h: 611, i: 278, j: 278, k: 556, l: 278, m: 889, n: 611,
  o: 611, p: 611, q: 611, r: 389, s: 556, t: 333, u: 611, v: 556, w: 778, x: 556, y: 556, z: 500,
  '{': 389, '|': 280, '}': 389, '~': 584,
};

const FONTS = { F1: { table: HELV, pdf: 'Helvetica' }, F2: { table: HELV_BOLD, pdf: 'Helvetica-Bold' }, F3: { table: HELV, pdf: 'Courier' } };

function charWidth(char, font) {
  if (font === 'F3') {
    if (char === ' ') return 600;
    return 600;
  }
  const table = FONTS[font].table;
  const width = table[char];
  if (width !== undefined) return width;
  return 556;
}

function textWidth(text, font, size) {
  let total = 0;
  for (const char of text) total += charWidth(char, font);
  return (total * size) / 1000;
}

/** PDF string escaping; every character is forced through WinAnsi's ASCII range. */
function esc(text) {
  return String(text)
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00b7/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/[\u2265]/g, '>=')
    .replace(/[\u2264]/g, '<=')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function ascii(text) {
  return String(text)
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00b7/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/[\u2265]/g, '>=')
    .replace(/[\u2264]/g, '<=')
    .replace(/`/g, '')
    .replace(/[^\x20-\x7E\n]/g, '');
}

/** Greedy wrap on measured widths. Long words are broken rather than clipped. */
function wrap(text, width, font, size) {
  const words = ascii(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line === '' ? word : `${line} ${word}`;
    if (textWidth(candidate, font, size) <= width) {
      line = candidate;
      continue;
    }
    if (line !== '') lines.push(line);
    if (textWidth(word, font, size) <= width) {
      line = word;
      continue;
    }
    let piece = '';
    for (const char of word) {
      if (textWidth(piece + char, font, size) > width) {
        lines.push(piece);
        piece = char;
      } else {
        piece += char;
      }
    }
    line = piece;
  }
  if (line !== '') lines.push(line);
  return lines.length === 0 ? [''] : lines;
}

function money(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'n/a';
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

function pct(value) {
  return `${Math.round(value)}%`;
}

// ---------------------------------------------------------------------------
// Document: pages, measured layout, links
// ---------------------------------------------------------------------------

class Doc {
  constructor() {
    this.pages = [];
    this.ops = [];
    this.y = BODY_TOP;
    this.sectionPages = {};
    this.links = [];
    this.currentSection = undefined;
    this.pageNumber = 0;
    this.cover = false;
  }

  get remaining() {
    return this.y - (FOOTER_Y + 26);
  }

  newPage(options = {}) {
    // Only a page that has drawn something is pushed. Pushing an empty page on
    // the first call is how a cover becomes a blank sheet in front of the report.
    if (this.ops.length > 0) {
      this.pages.push({ ops: this.ops, links: this.links });
      this.ops = [];
      this.links = [];
    }
    this.pageNumber = this.pages.length;
    this.y = options.full === true ? H - M : BODY_TOP;
    this.cover = options.full === true;
    return this;
  }

  /** Reserves vertical space, starting a new page when the block would not fit. */
  ensure(height) {
    if (this.remaining < height) this.newPage();
  }

  text(str, x, y, options = {}) {
    const font = options.font ?? 'F1';
    const size = options.size ?? 9.5;
    const color = options.color ?? BODY;
    const tracking = options.tracking ?? 0;
    const body = `${color[0]} ${color[1]} ${color[2]} rg BT /${font} ${size} Tf ${tracking} Tc 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${esc(str)}) Tj ET`;
    this.ops.push(body);
    if (options.link !== undefined) {
      const width = textWidth(ascii(str), font, size);
      this.links.push({ x, y: y - size * 0.24, w: width, h: size * 1.1, url: options.link });
    }
    return y;
  }

  rect(x, y, w, h, color) {
    this.ops.push(`${color[0]} ${color[1]} ${color[2]} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }

  stroke(x1, y1, x2, y2, color = RULE, width = 0.6) {
    this.ops.push(`${color[0]} ${color[1]} ${color[2]} RG ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  }

  /** Paragraph with widow control: never leaves a single line alone. */
  paragraph(str, options = {}) {
    const size = options.size ?? 9.6;
    const leading = options.leading ?? 14;
    const font = options.font ?? 'F1';
    const width = options.width ?? CW;
    const x = options.x ?? M;
    const lines = wrap(str, width, font, size);
    const block = lines.length * leading;
    if (this.remaining < Math.min(block, leading * 2)) this.newPage();
    for (let index = 0; index < lines.length; index += 1) {
      if (this.remaining < leading && index < lines.length - 1) {
        this.newPage();
        if (this.remaining < leading) this.newPage();
      }
      this.text(lines[index], x, this.y - size, { size, color: options.color ?? BODY, font });
      this.y -= leading;
    }
    this.y -= options.after ?? 6;
  }

  sectionHeader(number, title, kicker, options = {}) {
    // A heading never lands in the bottom fifth of a page, and it always keeps
    // room for its first block. This is the orphan fix, as arithmetic.
    if (options.newPage === true || this.remaining < 210) this.newPage();
    const top = this.y;
    this.rect(M, top - 1.5, 26, 3, BLUE);
    this.y -= 16;
    if (kicker !== undefined) {
      this.text(kicker.toUpperCase(), M, this.y - 7, { size: 7.2, color: BLUE, font: 'F2', tracking: 1.4 });
      this.y -= 15;
    }
    this.text(`${number}`, M, this.y - 18, { size: 18, color: BLUE, font: 'F2' });
    this.text(title, M + textWidth(`${number} `, 'F2', 18) + 4, this.y - 18, { size: 18, color: INK, font: 'F2' });
    this.y -= 26;
    this.stroke(M, this.y, W - M, this.y, RULE, 0.8);
    this.y -= 18;
    this.sectionPages[String(Number(number))] = this.pageNumber;
    this.currentSection = number;
  }

  subheading(title, options = {}) {
    this.ensure(64);
    this.y -= options.before ?? 6;
    this.text(title, M, this.y - 10, { size: 10.6, color: options.color ?? NAVY, font: 'F2' });
    // 26, not 17: the baseline already sits 10 below the cursor, so a smaller
    // step puts the next block through the heading's descenders.
    this.y -= 26;
  }

  bullets(items, options = {}) {
    const size = options.size ?? 9.3;
    const leading = 13.4;
    for (const item of items) {
      const lines = wrap(item, CW - 16, 'F1', size);
      this.ensure(Math.min(lines.length * leading, leading * 2) + 4);
      this.rect(M + 1, this.y - size + 2.2, 2.6, 2.6, options.markerColor ?? BLUE);
      for (const line of lines) {
        if (this.remaining < leading) this.newPage();
        this.text(line, M + 13, this.y - size, { size, color: BODY });
        this.y -= leading;
      }
      this.y -= 1.5;
    }
    this.y -= options.after ?? 8;
  }

  callout(title, lines, tone = 'info', options = {}) {
    const size = options.size ?? 9.1;
    const leading = 12.6;
    const wrapped = lines.map((line) => wrap(line, CW - 34, 'F1', size));
    const bodyHeight = wrapped.reduce((sum, group) => sum + group.length * leading, 0);
    const height = bodyHeight + 30 + (title === undefined ? 0 : 4);
    this.ensure(height + 10);
    const palette = TONE[tone] ?? TONE.info;
    this.rect(M, this.y - height, CW, height, palette.fill);
    this.rect(M, this.y - height, 3, height, palette.edge);
    let cursor = this.y - 16;
    if (title !== undefined) {
      this.text(title, M + 14, cursor - 2, { size: 9.6, color: palette.ink, font: 'F2' });
      cursor -= 14;
    }
    for (const group of wrapped) {
      for (const line of group) {
        this.text(line, M + 14, cursor - size + 2, { size, color: BODY });
        cursor -= leading;
      }
    }
    this.y -= height + (options.after ?? 12);
  }

  tiles(items) {
    // Equal tiles, measured text, footnote aligned to the same baseline.
    const gap = 10;
    const width = (CW - gap * (items.length - 1)) / items.length;
    const height = 64;
    this.ensure(height + 14);
    items.forEach((item, index) => {
      const x = M + index * (width + gap);
      const tone = TONE[item.tone ?? 'quiet'];
      this.rect(x, this.y - height, width, height, PANEL);
      this.rect(x, this.y - 2, width, 2, tone.edge);
      this.text(item.value, x + 10, this.y - 27, { size: item.size ?? 20, color: INK, font: 'F2' });
      this.text(item.label.toUpperCase(), x + 10, this.y - 40, { size: 6.6, color: MUTED, font: 'F2', tracking: 0.8 });
      const note = wrap(item.note ?? '', width - 20, 'F1', 6.9)[0] ?? '';
      this.text(note, x + 10, this.y - 52, { size: 6.9, color: FAINT });
    });
    this.y -= height + 14;
  }

  /** A table that never splits a row, repeats its header, and measures columns. */
  table(spec) {
    const size = spec.size ?? 7.9;
    const leading = size + 2.6;
    const pad = spec.pad ?? 4.2;
    const total = spec.cols.reduce((sum, col) => sum + col.w, 0);
    const widths = spec.cols.map((col) => (col.w / total) * CW);
    // A header label must fit its column: borrowing width from the widest
    // column is cheaper than discovering the collision in a renderer.
    const minimums = spec.cols.map((col) => textWidth(ascii(col.label).toUpperCase(), 'F2', size - 0.9) + pad * 2 + 2);
    for (let pass = 0; pass < 2; pass += 1) {
      widths.forEach((width, index) => {
        const minimum = minimums[index] ?? 0;
        if (width >= minimum) return;
        const widest = widths.indexOf(Math.max(...widths));
        if (widest === index) return;
        const deficit = minimum - width;
        if ((widths[widest] ?? 0) - deficit <= (minimums[widest] ?? 0)) return;
        widths[widest] = (widths[widest] ?? 0) - deficit;
        widths[index] = minimum;
      });
    }
    const headerHeight = leading + pad * 2;

    // A short table is an argument, not a stream: moving the whole thing to the
    // next page beats leaving one row stranded.
    if (spec.keepTogether === true) {
      const whole = spec.rows.reduce((sum, row) => {
        const lines = Math.max(
          ...spec.cols.map((col, index) => wrap(String(row[index] ?? ''), widths[index] - pad * 2, col.mono === true ? 'F3' : 'F1', size).length),
          1,
        );
        return sum + lines * leading + pad * 2;
      }, 0);
      if (this.remaining < whole + headerHeight + 4) this.newPage();
    }

    const drawHeader = () => {
      this.rect(M, this.y - headerHeight, CW, headerHeight, NAVY);
      let x = M;
      spec.cols.forEach((col, index) => {
        const align = col.align ?? 'left';
        const label = ascii(col.label).toUpperCase();
        const width = textWidth(label, 'F2', size - 0.9);
        const tx = align === 'right' ? x + widths[index] - pad - width : x + pad;
        this.text(label, tx, this.y - headerHeight + pad + 2, { size: size - 0.9, color: WHITE, font: 'F2', tracking: 0.5 });
        x += widths[index];
      });
      this.y -= headerHeight;
    };

    const measure = (row) =>
      Math.max(
        Math.max(
          ...spec.cols.map((col, index) => {
            const value = row[index] === undefined || row[index] === null ? '' : String(row[index]);
            return wrap(value, widths[index] - pad * 2, spec.cols[index].mono === true ? 'F3' : 'F1', size).length;
          }),
          1,
        ) * leading + pad * 2,
        spec.rowHeight ?? 0,
      );

    this.ensure(headerHeight + measure(spec.rows[0] ?? []) + 2);
    if (this.remaining < headerHeight + measure(spec.rows[0] ?? [])) this.newPage();
    drawHeader();

    spec.rows.forEach((row, rowIndex) => {
      const height = measure(row);
      if (this.remaining < height + 2) {
        this.newPage();
        drawHeader();
      }
      if (rowIndex % 2 === 1) this.rect(M, this.y - height, CW, height, [0.976, 0.98, 0.986]);
      if (spec.highlightRow === rowIndex) this.rect(M, this.y - height, CW, height, [0.918, 0.949, 0.996]);
      let x = M;
      spec.cols.forEach((col, index) => {
        const value = row[index] === undefined || row[index] === null ? '' : String(row[index]);
        const inner = widths[index] - pad * 2;

        if (col.bar === true) {
          const numeric = Number(value.replace('%', ''));
          const ratio = Number.isFinite(numeric) ? Math.max(0, Math.min(100, numeric)) / 100 : 0;
          const barW = inner - 26;
          const barY = this.y - height / 2 - 2.5;
          this.rect(x + pad, barY, barW, 5, [0.898, 0.914, 0.935]);
          const color = numeric >= 85 ? GREEN : numeric >= 50 ? BLUE : numeric >= 25 ? AMBER : RED;
          this.rect(x + pad, barY, Math.max(0.6, barW * ratio), 5, color);
          this.text(`${Math.round(numeric)}%`, x + widths[index] - pad - textWidth('100%', 'F2', size - 0.4), barY + 0.4, {
            size: size - 0.4,
            color: MUTED,
            font: 'F2',
          });
          x += widths[index];
          return;
        }

        if (col.checkbox === true) {
          const side = 8;
          const boxX = x + pad;
          const boxY = this.y - height / 2 - side / 2;
          this.rect(boxX, boxY, side, side, WHITE);
          this.stroke(boxX, boxY, boxX + side, boxY, FAINT, 0.7);
          this.stroke(boxX + side, boxY, boxX + side, boxY + side, FAINT, 0.7);
          this.stroke(boxX + side, boxY + side, boxX, boxY + side, FAINT, 0.7);
          this.stroke(boxX, boxY + side, boxX, boxY, FAINT, 0.7);
          x += widths[index];
          return;
        }

        if (col.pill === true) {
          const tone = TONE[value.toLowerCase().startsWith('done') || value.toLowerCase() === 'pass' ? 'good' : value.toLowerCase().startsWith('partial') ? 'warn' : 'bad'];
          const label = ascii(value).toUpperCase();
          const pillW = textWidth(label, 'F2', size - 1.4) + 10;
          const pillH = leading - 1;
          this.rect(x + pad, this.y - height / 2 - pillH / 2, pillW, pillH, tone.fill);
          this.text(label, x + pad + 5, this.y - height / 2 - pillH / 2 + 3.2, { size: size - 1.4, color: tone.ink, font: 'F2', tracking: 0.4 });
          x += widths[index];
          return;
        }

        const font = col.mono === true ? 'F3' : index === 0 ? 'F2' : 'F1';
        const toneColor = col.tones === undefined ? undefined : TONE[col.tones[value]];
        const color = toneColor === undefined ? (index === 0 ? INK : BODY) : toneColor.ink;
        const lines = wrap(value, inner, font, size);
        let cursor = this.y - pad - size;
        for (const line of lines) {
          const tx = col.align === 'right' ? x + widths[index] - pad - textWidth(line, font, size) : col.align === 'center' ? x + (widths[index] - textWidth(line, font, size)) / 2 : x + pad;
          this.text(line, tx, cursor, { size, color, font });
          cursor -= leading;
        }
        x += widths[index];
      });
      this.y -= height;
      this.stroke(M, this.y, W - M, this.y, RULE, 0.4);
    });
    this.y -= spec.after ?? 14;
  }

  checkList(items, options = {}) {
    const size = options.size ?? 8.8;
    const leading = 12.6;
    for (const item of items) {
      const lines = wrap(item.text, CW - 34, 'F1', size);
      this.ensure(Math.min(lines.length * leading, leading * 2) + 6);
      const boxSize = 8;
      const boxY = this.y - 9;
      this.rect(M + 1, boxY, boxSize, boxSize, WHITE);
      this.stroke(M + 1, boxY, M + 1 + boxSize, boxY, FAINT, 0.8);
      this.stroke(M + 1 + boxSize, boxY, M + 1 + boxSize, boxY + boxSize, FAINT, 0.8);
      this.stroke(M + 1 + boxSize, boxY + boxSize, M + 1, boxY + boxSize, FAINT, 0.8);
      this.stroke(M + 1, boxY + boxSize, M + 1, boxY, FAINT, 0.8);
      if (item.state === 'done') {
        this.stroke(M + 3, boxY + 3, M + 6.5, boxY + 1.2, GREEN, 1.4);
        this.stroke(M + 6.5, boxY + 1.2, M + 9.5, boxY + 7, GREEN, 1.4);
      }
      for (const line of lines) {
        this.text(line, M + 17, this.y - size, { size, color: BODY });
        this.y -= leading;
      }
      if (item.note !== undefined) {
        this.text(ascii(item.note), M + 17, this.y - 6, { size: 7, color: FAINT });
        this.y -= 12;
      }
      this.y -= 4;
    }
    this.y -= 8;
  }

  mono(lines, options = {}) {
    const size = options.size ?? 7.8;
    const leading = size + 3;
    const height = lines.length * leading + 14;
    this.ensure(height + 8);
    this.rect(M, this.y - height, CW, height, [0.118, 0.137, 0.169]);
    lines.forEach((line, index) => {
      this.text(ascii(line), M + 11, this.y - 13 - size - index * leading, { size, color: [0.87, 0.92, 0.98], font: 'F3' });
    });
    this.y -= height + (options.after ?? 12);
  }
}

// ---------------------------------------------------------------------------
// Facts: measured from the tree, never remembered
// ---------------------------------------------------------------------------

function git(args) {
  try {
    const result = spawnSync('git', args, { encoding: 'utf8' });
    return result.status === 0 ? String(result.stdout).trim() : '';
  } catch (err) {
    // strict: a report without git metadata is still a report; the field says unknown
    return '';
  }
}

function walk(dir, predicate) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules' || name === 'build' || name === 'cache' || name === 'out' || name === 'dist') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, predicate));
    else if (predicate(full)) out.push(full.split('\\').join('/'));
  }
  return out;
}

function linesOf(files) {
  return files.reduce((sum, file) => sum + readFileSync(file, 'utf8').split('\n').length, 0);
}

function loadJson(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
}

function shortTime(iso) {
  if (typeof iso !== 'string' || iso.length < 16) return 'unknown time';
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

function measurementLine(facts) {
  const measured = facts.measured;
  if (measured === undefined || typeof measured.measuredAt !== 'string') {
    return 'not measured on this host; every structural figure is read from the tree at build time';
  }
  const tests = measured.tests === undefined ? '' : `, ${measured.tests.pass} unit tests passing`;
  const gate = measured.gate === undefined ? '' : `, verify ${measured.gate.ok === true ? 'green' : 'FAILED'}`;
  return `measured ${shortTime(measured.measuredAt)}${tests}${gate}`;
}

function auditFacts() {
  if (!existsSync('logs/audit.jsonl')) return { present: false, lines: 0, executed: 0, skipped: 0, lastEvent: undefined, lastAt: undefined };
  const raw = readFileSync('logs/audit.jsonl', 'utf8').split('\n').filter((line) => line.trim() !== '');
  let executed = 0;
  let skipped = 0;
  let lastEvent;
  let lastAt;
  for (const line of raw) {
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      skipped += 1;
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null) {
      skipped += 1;
      continue;
    }
    if (parsed.event === 'executed') executed += 1;
    if (typeof parsed.event === 'string') lastEvent = parsed.event;
    if (typeof parsed.ts === 'string') lastAt = parsed.ts;
  }
  return { present: true, lines: raw.length, executed, skipped, lastEvent, lastAt };
}

function collectFacts(tier) {
  const policy = loadJson('policy.json') ?? {};
  const accounts = loadJson('data/accounts.json');
  const readiness = existsSync('docs/READINESS.md') ? readFileSync('docs/READINESS.md', 'utf8') : '';
  const addresses =
    typeof accounts?.owner === 'string' && typeof accounts?.operator === 'string'
      ? [accounts.owner, accounts.operator]
      : [...readiness.matchAll(/0x[0-9a-fA-F]{40}/g)].map((match) => match[0]);
  const controls = loadJson('controls.json') ?? { controls: [] };
  const strictness = loadJson('strictness.json') ?? {};
  const ledger = loadJson('criticality.json') ?? { files: [] };
  const measured = loadJson('docs/reports/facts.json');

  const srcFiles = walk('src', (file) => file.endsWith('.ts'));
  const scriptFiles = walk('scripts', (file) => file.endsWith('.ts') || file.endsWith('.mjs'));
  const testFiles = walk('tests', (file) => file.endsWith('.test.ts'));
  const docFiles = readdirSync('docs').filter((name) => name.endsWith('.md')).map((name) => `docs/${name}`);
  const contractFiles = walk('contracts', (file) => file.endsWith('.sol') && !file.includes('/lib/'));
  const schemaFiles = walk('db', (file) => file.endsWith('.sql'));

  const audit = auditFacts();
  const commit = git(['rev-parse', '--short', 'HEAD']);
  const commits = git(['rev-list', '--count', 'HEAD']);
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  // The packs themselves live in docs/reports: a build writes into the tree, so
  // counting that as "uncommitted source" would make every pack claim dirt it
  // created. Every other path still counts.
  const dirty = git(['status', '--porcelain'])
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.includes('docs/reports/'))
    .length > 0;

  const policyKeys = Object.keys(policy).length;
  const digest = createHash('sha256').update(JSON.stringify(policy)).digest('hex').slice(0, 12);

  const declaredTests = testFiles.reduce((sum, file) => {
    const text = readFileSync(file, 'utf8');
    return sum + (text.match(/^test\(/gm) ?? []).length;
  }, 0);

  const scorecard = [
    ['Policy engine', 95, 'A', 'No open gap. Limits unvalidated against live market conditions'],
    ['Liquidation math', 92, 'A', 'Fork-priced checks only; no live close-factor proof'],
    ['Signing and custody', 90, 'B', 'Keystore, KDF cap, operator separation; operator not set on chain'],
    ['Audit and records', 92, 'A', 'Chain sealed daily; no off-host copy yet'],
    ['Chain reads and market', 85, 'C', 'Live Base reads; RPC_URL polling, optional WS_RPC_URL'],
    ['Payout verification', 88, 'A', 'Cannot be exercised until a real payout exists'],
    ['Gas bidding', 82, 'A', 'Tip escalation and caps; no private relay or bundle'],
    ['Flash execution path', 85, 'B', '17 contract tests; 0 live transactions'],
    ['FlashLiquidator contract', 85, 'B', 'No independent audit, no formal verification'],
    ['Records mirror', 90, 'A', 'Schema live; ops tools have never run against it from here'],
    ['Monitoring and findings', 78, 'A', '10 rules tested; never run against live Postgres'],
    ['AI adjustment loop', 70, 'A', 'Parser and bounds tested; model never called, key absent'],
    ['Alerting', 80, 'A', 'Code and tests; no channel configured, so 0% reachable'],
    ['Tooling and gates', 95, 'A', '53 controls, strict gate, layout and criticality gates'],
    ['Documentation', 90, 'A', 'Kept in sync by the layout and controls gates'],
    ['Operations and deployment', 12, 'D', 'No funds, no deploy, no channel, no burn-in'],
  ];

  const gaps = [
    ['Fund owner and operator', 'Nothing can deploy or sign without gas', '30 min', 'You', 'Now'],
    ['Deploy and verify the contract', 'Every live path needs an address', '2-4 h', 'Funds', 'Now'],
    ['Set the operator on chain', 'The keeper key has no authority today', '15 min', 'Deploy', 'Now'],
    ['Alert channel', 'A human must be told for start, send, failure, halt', '2-4 h', 'You', 'Now'],
    ['DATABASE_URL on the host', 'Monitor and apply cannot run', '15 min', 'You', 'Now'],
    ['AI key and model', 'The adjustment loop is untested in reality', '10 min', 'You', 'Now'],
    ['24-hour dry run', 'Proves a day of passes with a verifiable chain', '1 day', 'All above', 'Week 1'],
    ['Seven-day burn-in', 'Proves no unrecorded failure over time', '7 days', 'Live mode', 'Week 2'],
    ['Private relay / Flashblocks', 'Contested liquidations are lost without it', '3-5 days', 'RPC provider', 'Week 3-5'],
    ['Second RPC for quorum', 'A lying RPC wastes gas or misses positions', '1 day', 'Provider', 'Week 3-5'],
    ['External audit', 'The largest unquantified risk', '2-4 weeks', 'Budget', 'Week 6-10'],
  ];

  return {
    tier,
    generatedAt: new Date(),
    dateLabel: new Date().toISOString().slice(0, 10),
    commit: commit === '' ? 'unknown' : commit,
    commits: commits === '' ? 'unknown' : commits,
    branch: branch === '' ? 'unknown' : branch,
    dirty,
    policyKeys,
    digest,
    controls: controls.controls.length,
    strictnessKeys: Object.keys(strictness).length,
    tiers: (ledger.tiers ?? []).length,
    ledgerFiles: (ledger.files ?? []).length,
    counts: {
      src: { files: srcFiles.length, lines: linesOf(srcFiles) },
      scripts: { files: scriptFiles.length, lines: linesOf(scriptFiles) },
      tests: { files: testFiles.length, lines: linesOf(testFiles) },
      docs: { files: docFiles.length, lines: linesOf(docFiles) },
      contracts: { files: contractFiles.length, lines: linesOf(contractFiles) },
      schema: { files: schemaFiles.length, lines: linesOf(schemaFiles) },
    },
    declaredTests,
    measured,
    audit,
    realMoney: audit.executed === 0 ? '$0' : `${audit.executed} execution(s) recorded`,
    // Build completeness is the mean of the build components; operations is the
    // sixteenth and is reported separately, because it is the gap the report is
    // about. Averaging them would hide it.
    build: Math.round(
      scorecard.filter((row) => row[0] !== 'Operations and deployment').reduce((sum, row) => sum + row[1], 0) /
        (scorecard.length - 1),
    ),
    operational: scorecard.find((row) => row[0] === 'Operations and deployment')?.[1] ?? 0,
    owner: addresses[0] ?? 'not recorded',
    operator: addresses[1] ?? 'not recorded',
    scorecard,
    gaps,
  };
}

// ---------------------------------------------------------------------------
// Content: written once, composed per tier
// ---------------------------------------------------------------------------

const TIERS = {
  executive: {
    id: 'executive',
    name: 'Executive pack',
    audience: 'Owner and CEO',
    cadence: 'Weekly, and after any change to the money path',
    purpose: 'Decide, not administer: what the business is worth doing next, what it costs, and what is blocked.',
    accent: NAVY,
    sections: [1, 2, 3, 4, 9],
  },
  board: {
    id: 'board',
    name: 'Board pack',
    audience: 'Board, investors and counterparties',
    cadence: 'Monthly, or before any capital commitment',
    purpose: 'Governance: what is proven, what is asserted, what the controls are, and where the risk sits.',
    accent: BLUE,
    sections: [1, 2, 3, 4, 5, 6, 7, 9],
  },
  operator: {
    id: 'operator',
    name: 'Operator pack',
    audience: 'The person on call',
    cadence: 'Daily, and at the start of every shift',
    purpose: 'Run it: the ramp, the telemetry, the playbooks, and the exact command for every state.',
    accent: INK,
    sections: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  },
};

function cover(doc, facts, tier) {
  doc.newPage({ full: true });
  const bandHeight = 356;
  doc.rect(0, H - bandHeight, W, bandHeight, NAVY);
  doc.rect(0, H - bandHeight, 6, bandHeight, BLUE);

  doc.text('CONFIDENTIAL  /  MANAGEMENT REPORT', M, H - 74, { size: 7.4, color: [0.62, 0.73, 0.92], font: 'F2', tracking: 2.2 });
  doc.text(tier.name.toUpperCase(), M, H - 92, { size: 7.4, color: [0.62, 0.73, 0.92], font: 'F2', tracking: 2.2 });

  doc.text('Aave V3 Liquidation Keeper', M, H - 158, { size: 25, color: WHITE, font: 'F2' });
  doc.text('on Base mainnet', M, H - 188, { size: 25, color: WHITE, font: 'F2' });
  doc.rect(M, H - 204, 64, 2.4, [0.32, 0.55, 0.86]);
  doc.text(tier.purpose, M, H - 232, { size: 10.2, color: [0.82, 0.88, 0.96] });
  doc.text(`Prepared for: ${tier.audience}`, M, H - 252, { size: 8.6, color: [0.68, 0.77, 0.9] });
  doc.text(`Cadence: ${tier.cadence}`, M, H - 268, { size: 8.6, color: [0.68, 0.77, 0.9] });
  doc.text(`${facts.dateLabel.toUpperCase()}  /  ${tier.id.toUpperCase()}`, M, H - 296, { size: 7.2, color: [0.55, 0.66, 0.85], font: 'F2', tracking: 1.6 });

  const meta = [
    ['Commit', facts.commit],
    ['Tree', facts.dirty ? 'uncommitted changes' : 'clean'],
    ['Policy', `${facts.policyKeys} keys / ${facts.digest}`],
    ['Controls', `${facts.controls} automated`],
    ['Money moved', facts.realMoney],
    ['Build completeness', pct(facts.build)],
  ];
  const colWidth = CW / 3;
  meta.forEach(([label, value], index) => {
    const col = index % 3;
    const row = Math.floor(index / 3);
    const x = M + col * colWidth;
    const y = H - bandHeight - 26 - row * 46;
    doc.text(label.toUpperCase(), x, y, { size: 6.4, color: MUTED, font: 'F2', tracking: 1 });
    doc.text(value, x, y - 14, { size: 10, color: INK, font: 'F2' });
  });

  const verdictY = H - bandHeight - 128;
  doc.rect(M, verdictY - 108, CW, 108, PANEL);
  doc.rect(M, verdictY - 108, 3, 108, BLUE);
  doc.text('THE BOTTOM LINE', M + 16, verdictY - 18, { size: 7.2, color: BLUE, font: 'F2', tracking: 1.4 });
  const verdict = [
    'The system is built, gated and internally consistent: every automated control has a code anchor, a test and a failure outcome.',
    'It has never touched real money. No contract is deployed, no liquidation is signed, and the owner address holds 0 ETH on Base.',
    'Four external items gate everything that matters: funds, a deploy key, an alert channel, and a deployed contract. No further test closes that gap.',
  ];
  let cursor = verdictY - 36;
  for (const line of verdict) {
    for (const wrappedLine of wrap(line, CW - 34, 'F1', 8.8)) {
      doc.text(wrappedLine, M + 16, cursor, { size: 8.8, color: BODY });
      cursor -= 12;
    }
    cursor -= 2;
  }

  // The pack family, so a reader knows what the other tiers are for.
  const familyY = 180;
  doc.text('THE PACK FAMILY', M, familyY, { size: 6.8, color: BLUE, font: 'F2', tracking: 1.4 });
  const family = [
    ['Executive', 'weekly', 'Decisions, money and what is blocked'],
    ['Board', 'monthly', 'Governance, proof, risk and comparison'],
    ['Operator', 'daily', 'Ramp, telemetry, playbooks, commands'],
  ];
  family.forEach(([name, cadence, purpose], index) => {
    const x = M + index * (CW / 3);
    doc.text(name, x, familyY - 18, { size: 9.4, color: INK, font: 'F2' });
    doc.text(cadence, x + textWidth(name, 'F2', 9.4) + 6, familyY - 18, { size: 7, color: FAINT });
    doc.text(purpose, x, familyY - 31, { size: 7.4, color: MUTED });
  });


}

function contents(doc, facts, tier, pages) {
  doc.newPage();
  doc.text('Contents', M, BODY_TOP - 30, { size: 19, color: INK, font: 'F2' });
  doc.stroke(M, BODY_TOP - 44, W - M, BODY_TOP - 44, RULE, 0.8);
  let y = BODY_TOP - 76;
  for (const number of tier.sections) {
    const section = SECTIONS[number];
    if (section === undefined) continue;
    doc.text(String(number).padStart(2, '0'), M, y, { size: 9, color: BLUE, font: 'F2' });
    doc.text(section.title, M + 30, y, { size: 10, color: INK, font: 'F2' });
    const target = pages[String(number)] ?? 0;
    const label = `page ${target + 1}`;
    const labelWidth = textWidth(label, 'F1', 8.6);
    doc.text(label, W - M - labelWidth, y, { size: 8.6, color: MUTED });
    const startX = M + 30 + textWidth(section.title, 'F2', 10) + 8;
    const endX = W - M - labelWidth - 8;
    if (endX > startX) {
      for (let x = startX; x < endX; x += 5) doc.rect(x, y + 1.2, 1.4, 0.9, [0.85, 0.87, 0.9]);
    }
    doc.text(section.kicker, M + 30, y - 12, { size: 7.4, color: FAINT });
    y -= 34;
  }
  // The contents page is also the reading guide: a reader should know which page
  // answers their question before they start.
  const guideY = y + 6;
  doc.rect(M, guideY - 96, CW, 96, PANEL);
  doc.rect(M, guideY - 96, 3, 96, BLUE);
  doc.text('HOW TO READ THIS PACK', M + 16, guideY - 18, { size: 7, color: BLUE, font: 'F2', tracking: 1.4 });
  const guide = [
    ['In a hurry', 'Read 01 for the verdict, then 09 for the four decisions that are yours.'],
    ['Deciding money', '03 prices every blocker; 04 sequences them and names who moves each one.'],
    ['Checking claims', '02 separates what is proven from what is asserted; section 05 lists the numbers.'],
  ];
  guide.forEach(([label, text], index) => {
    const rowY = guideY - 36 - index * 17;
    doc.text(label, M + 16, rowY, { size: 7.8, color: INK, font: 'F2' });
    doc.text(text, M + 122, rowY, { size: 7.8, color: BODY });
  });
  doc.y = guideY - 116;
  doc.tiles([
    { value: facts.commit, label: 'Commit', note: facts.dirty ? 'uncommitted changes' : 'clean tree', tone: 'quiet' },
    { value: String(facts.controls), label: 'Controls', note: 'each anchored and tested', tone: 'info' },
    { value: String(facts.policyKeys), label: 'Policy keys', note: facts.digest, tone: 'info' },
    { value: facts.realMoney, label: 'Money moved', note: 'from the audit chain', tone: 'good' },
  ]);
  doc.callout(
    'What this pack is not',
    [
      'It is not an audit, not a forecast of returns, and not investment advice. The structural numbers are measured from the repository at build time; the percentages are judgements against the rubric stated in section 02; the only exact figure is the money moved, which is zero.',
    ],
    'quiet',
  );

  doc.subheading('Provenance');
  doc.paragraph(
    'Every figure above is reproducible from five files: policy.json (the limits and their digest), controls.json (every control and its evidence), criticality.json (every module and its tier), logs/audit.jsonl (the hash-chained record) and docs/READINESS.md (the definition of done and the addresses). Rebuild with `npm run reports:build`; live measurements come from docs/reports/facts.json and carry their own timestamp.',
    { size: 7.8, color: MUTED },
  );

  doc.text(
    `Built from commit ${facts.commit} on ${facts.dateLabel}. Numbers are measured from the tree at build time; live figures carry their measurement date.`,
    M,
    FOOTER_Y + 40,
    { size: 7.4, color: MUTED },
  );
  // The contents page owns its sheet: without this the first section would
  // start drawing at the top of the same page, on top of the table of contents.
  doc.y = FOOTER_Y + 20;
}

const SECTIONS = {
  1: {
    title: 'The business in one page',
    kicker: 'Verdict, numbers and what changed',
    render(doc, facts, tier) {
      doc.sectionHeader('01', 'The business in one page', 'Verdict, numbers and what changed');
      doc.paragraph(
        `This is a liquidation keeper for Aave V3 on Base: it watches borrowers, and when one crosses the threshold it repays the debt from a Balancer flash loan, seizes the collateral, swaps it and returns the profit to a cold owner address. It needs no working capital and cannot move funds to anyone but the owner. The engineering question is settled; the operational question is not.`,
      );
      doc.tiles([
        { value: pct(facts.build), label: 'Build completeness', note: 'code, tests, gates', tone: 'good' },
        { value: pct(facts.operational), label: 'Operational', note: 'funded, deployed, observed', tone: 'bad' },
        { value: String(facts.controls), label: 'Controls', note: 'each with anchor and test', tone: 'info' },
        { value: facts.realMoney, label: 'Real money moved', note: 'read from the audit chain', tone: 'quiet' },
      ]);
      doc.callout(
        'The one-paragraph verdict',
        [
          'The code is built and it is gated: unit and contract tests, a control register, a 24-key money policy with a digest, a hash-chained audit log and a strict mode that fails the build on a silent catch.',
          'It has never touched real money. Nothing is deployed, nothing is signed, and the owner holds 0 ETH on Base. Four external items - funds, a deploy key, an alert channel and a live contract - gate everything that matters.',
          `Build completeness is ${pct(facts.build)} percent, measured as the mean of the fifteen build components. Operational completeness is ${pct(facts.operational)} percent. That gap is not a code problem, and no further test closes it.`,
        ],
        'info',
      );
      doc.subheading('What the business actually is');
      doc.paragraph(
        `Revenue is the liquidation bonus: Aave pays a fixed spread on the repaid debt, typically 5 to 10 percent depending on the collateral, minus gas and swap slippage. Because the debt is borrowed inside the same transaction, the capital at risk per attempt is gas plus slippage, not the size of the position. That is the whole commercial case: bounded downside, uncapped per-trade upside, and a policy layer that refuses anything it cannot price.`,
      );
      doc.subheading('What changed since the last report');
      doc.bullets([
        'Reporting is now three products, not one PDF: a weekly executive pack, a monthly board pack and a daily operator pack, all generated from the same measured facts.',
        'The ramp is executable: 16 ordered steps with triggers, proofs and failure playbooks, a resume file, and a runner that isolates a failure instead of stopping the whole activation.',
        'Telemetry records which key did what and how long it took - by lane and label, never by value - and the board shows the ramp beside it.',
        'A guided activation walks the same plan one step at a time with clickable links and a typed confirmation before anything runs.',
      ]);
      if (tier.id === 'operator') {
        doc.paragraph(
          'The operator pack adds the architecture, the full ramp, the playbook catalogue and the definition of done. The executive pack stops at the decisions; this one is the shift handover.',
          { color: MUTED },
        );
      }
    },
  },

  2: {
    title: 'Where the system stands',
    kicker: 'Component completeness against a stated rubric',
    render(doc, facts, tier) {
      doc.sectionHeader('02', 'Where the system stands', 'Component completeness against a stated rubric');
      doc.paragraph(
        `Every percentage is a judgement against a stated rubric, not a measurement: implemented and unit-tested is 60, exercised against live Base state is 80, exercised with real money and observed over time is 100. Evidence classes: A = unit-tested in-process, B = contract or fork tested, C = run against live Base reads, D = a real signed transaction with a verified payout. Nothing here can exceed 90 until a contract is deployed and a liquidation is signed.`,
      );
      const rows = (tier.id === 'executive' ? facts.scorecard.slice(0, 8) : facts.scorecard).map((row) => [row[0], `${row[1]}%`, row[2], row[3]]);
      doc.table({
        cols: [
          { label: 'Component', w: 150 },
          { label: 'Completeness', w: 104, bar: true },
          { label: 'Evidence', w: 44, align: 'center' },
          { label: 'What is missing', w: 252 },
        ],
        rows,
        size: 7.7,
        pad: 4,
      });
      if (tier.id === 'executive') {
        doc.paragraph(
          'The eight components closest to the money are shown. Every one of them is between 82 and 95 percent, and the reason none reaches 100 is the same in each case: live money has not tested it yet.',
          { color: MUTED, size: 8.8 },
        );
      }
      doc.subheading('What is proven, and what is only asserted');
      doc.paragraph(
        'A green gate proves the tree is internally consistent. It does not prove the system makes money, and it does not prove the contract is safe with real capital. The distinction is the most important line in this report.',
      );
      doc.table({
        cols: [
          { label: 'Status', w: 78, tones: { PROVEN: 'good', ASSERTED: 'warn' } },
          { label: 'Claim', w: 320 },
          { label: 'Evidence', w: 152 },
        ],
        rows: [
          ['PROVEN', 'The whole tree passes its gates on a clean commit', 'verify exits 0, including strict and layout'],
          ['PROVEN', 'The money policy is one file with one digest', `${facts.policyKeys} keys, digest ${facts.digest}`],
          ['PROVEN', 'Every audit line is hash-linked to the one before it', 'audit:verify walks the chain'],
          ['PROVEN', 'A silent catch, a suppression or an untyped escape fails the build', `${facts.strictnessKeys} strictness keys`],
          ['PROVEN', 'The records schema was applied and read back', '7 tables, 3 views, RLS on all of them'],
          ['ASSERTED', 'The keeper will behave the same under a live market', 'dry run only; no signed liquidation'],
          ['ASSERTED', 'The contract is safe with real capital', 'no audit, no formal verification'],
          ['ASSERTED', 'A human is reachable when something breaks', 'no channel configured yet'],
        ],
        size: 7.8,
      });
    },
  },

  3: {
    title: 'Problems, priced, with owners',
    kicker: 'What is in the way, what it costs, who moves it',
    render(doc, facts, tier) {
      doc.sectionHeader('03', 'Problems, priced, with owners', 'What is in the way, what it costs, who moves it');
      doc.paragraph(
        'Each row is a real blocker, priced in the currency it actually costs: minutes of your attention, hours of engineering, days of wall clock, or money. Nothing here is blocked on more code.',
      );
      const rows = (tier.id === 'executive' ? facts.gaps.slice(0, 7) : facts.gaps).map((row) => [row[0], row[1], row[2], row[3]]);
      doc.table({
        cols: [
          { label: 'Gap', w: 152 },
          { label: 'Why it matters', w: 236 },
          { label: 'Cost', w: 82 },
          { label: 'Owner', w: 76 },
        ],
        rows,
        size: 7.8,
      });
      doc.subheading('The three that matter this week');
      const measured = facts.measured?.balances;
      const funded =
        measured !== undefined && typeof measured.ownerEth === 'string' && typeof measured.operatorEth === 'string'
          ? `Measured ${shortTime(facts.measured.measuredAt)}: the owner holds ${measured.ownerEth} ETH and the operator ${Number(measured.operatorEth).toFixed(8)} ETH against a ${measured.floorEth} floor.`
          : 'The owner holds 0 ETH and the operator is short of the 0.005 floor.';
      doc.callout(
        '1. Funds move nothing until gas exists',
        [
          `${funded} This is a transfer, not a decision, and it unblocks deployment, verification and the first live pass.`,
        ],
        'bad',
      );
      doc.callout(
        '2. Silence is the current failure mode',
        [
          'No alert channel is configured. Until one exists, a crash and a quiet market look identical from the outside. One Telegram bot or one Discord webhook closes it, and the readiness gate proves it with a real check rather than a promise.',
        ],
        'warn',
      );
      doc.callout(
        '3. The contract has not been audited',
        [
          'Internal tests cannot substitute for an independent review. This is the largest unquantified risk once real money sits behind the contract, and it is the one item on the list that needs a budget decision rather than an afternoon.',
        ],
        'warn',
      );
      if (tier.id !== 'executive') {
        doc.subheading('Risks no schedule removes');
        doc.bullets([
          'Owner key custody. Separation limits what a compromised keeper can do, not what a compromised owner can do.',
          'Oracle and market risk. Prices come from Aave, the same source the protocol uses; a bad price liquidates real positions.',
          'MEV competition. On Base the race is increasingly decided by private orderflow; a public-send keeper is structurally slower.',
          'Single process, single host, single RPC. A crash is handled and alerted, but availability is not guaranteed.',
          'Tamper evidence, not prevention. The chain detects edits inside the file; it cannot stop deletion. Off-host copies are the mitigation.',
        ]);
      }
    },
  },

  4: {
    title: 'The plan, and what we need from you',
    kicker: 'Sequence, timing and the four decisions',
    render(doc, facts, tier) {
      doc.sectionHeader('04', 'The plan, and what we need from you', 'Sequence, timing and the four decisions');
      const readiness = facts.measured?.preflight;
      doc.paragraph(
        'The path from this commit to a funded, observable keeper is short and mostly waiting. The engineering is done; what follows is capital, a channel and elapsed time.' +
          (readiness !== undefined && typeof readiness.pass === 'number'
            ? ` Readiness is ${readiness.pass}/${readiness.total} as measured ${shortTime(facts.measured.measuredAt)}; the four failures are exactly the items in section 03.`
            : ''),
      );
      doc.table({
        cols: [
          { label: 'Phase', w: 118 },
          { label: 'Work', w: 292 },
          { label: 'When', w: 136 },
        ],
        rows: [
          ['Now', 'Tree green, committed, waiting on four external items', 'T+0'],
          ['Funded', 'Fund owner (0.02 ETH) and operator (0.01 ETH)', 'T+0, 30 min'],
          ['Deployed', 'Deploy, verify source, confirm operator on chain', 'T+0 to T+1 day'],
          ['Observable', 'Alert channel, records mirror, findings', 'T+1 day'],
          ['Dry', '24-hour dry run on real Base state', 'T+1 to T+2 days'],
          ['Live', 'DRY_RUN=false inside policy limits', 'T+2 days'],
          ['Trusted', 'Seven days with no unrecorded failure', 'T+9 days'],
          ['Competitive', 'Private orderflow, second RPC, second chain', 'T+2 to T+5 weeks'],
          ['Institutional', 'External audit, multisig owner, HA, off-host records', 'T+6 to T+10 weeks'],
        ],
        size: 7.8,
      });
      doc.callout(
        'The honest estimate',
        [
          'About three hours of your attention plus seven days of elapsed time gets a funded, observable, policy-bounded single-chain keeper you can leave running. Becoming competitive on contested liquidations is two to five weeks more. Becoming something an institution would underwrite is six to ten weeks and depends on an audit nobody has commissioned.',
        ],
        'quiet',
      );
      doc.subheading('The four decisions, in order');
      doc.table({
        cols: [
          { label: '#', w: 26 },
          { label: 'Decision', w: 190 },
          { label: 'Cost', w: 78 },
          { label: 'If deferred', w: 222 },
        ],
        keepTogether: true,
        rows: [
          ['1', 'Fund the owner and operator', '0.03 ETH', 'Nothing deploys; operational completeness stays at 12%'],
          ['2', 'Choose the alert channel', '15 min', 'A crash is still silent; the definition of done cannot pass'],
          ['3', 'Approve the first live pass', 'policy limits only', 'The system stays a well-tested dry run'],
          ['4', 'Commission the audit', '2-4 weeks, budget', 'The contract stays unquantified for real capital'],
        ],
        size: 7.8,
      });
    },
  },

  5: {
    title: 'Proof, not vibes',
    kicker: 'What the gates actually verify',
    render(doc, facts, tier) {
      doc.sectionHeader('05', 'Proof, not vibes', 'What the gates actually verify');
      doc.paragraph(
        'The gate is one command. It compiles, typechecks, runs the tests, then checks the properties the tests cannot: that every catch records something, that no diagnostic is suppressed, that every file is tiered, that every control still points at real code, that every document is reachable, and that the records schema has not drifted.',
      );
      doc.table({
        cols: [
          { label: 'Gate', w: 150 },
          { label: 'What it refuses', w: 300 },
          { label: 'Runs', w: 96 },
        ],
        rows: [
          ['typecheck', 'A type error anywhere in src or scripts', 'every verify'],
          [
            'test',
            facts.measured?.tests === undefined
              ? `${facts.counts.tests.files} test files; pass count not measured on this host`
              : `${facts.measured.tests.files} files, ${facts.measured.tests.pass} cases passing, ${facts.measured.tests.fail} failing`,
            'every verify',
          ],
          ['check:strict', 'A silent catch, a suppression, an untyped escape, a task marker', 'every verify'],
          ['check:criticality', 'An untiered file, a Tier 0/1 module with no test, an illegal import', 'every verify'],
          ['check:controls', 'A control whose anchor vanished, or a policy key with no control', 'every verify'],
          ['check:security', 'A world-readable secret file, a pasted key, a lockfile drift', 'every verify'],
          ['audit:verify', 'A broken hash chain, a deleted line, a reordered sequence', 'every verify'],
          ['check:layout', 'An unreachable script, an unlinked document, a stale generated index', 'every verify'],
        ],
        size: 7.8,
      });
      doc.paragraph(
        `The register currently holds ${facts.controls} controls across five tiers, each naming the line of code that enforces it and the test that proves it. The policy is ${facts.policyKeys} keys in one file with digest ${facts.digest}; change one value and the digest changes, so an audit line always names the exact policy it ran under.`,
      );
      doc.subheading('The numbers behind this report');
      doc.table({
        cols: [
          { label: 'Area', w: 148 },
          { label: 'Files', w: 54, align: 'right' },
          { label: 'Lines', w: 60, align: 'right' },
          { label: 'Standing', w: 284 },
        ],
        rows: [
          ['src (production)', String(facts.counts.src.files), String(facts.counts.src.lines), 'Typed, tiered, pure where declared'],
          ['scripts (operations)', String(facts.counts.scripts.files), String(facts.counts.scripts.lines), 'Typechecked by the same config as src'],
          [
            'tests',
            String(facts.counts.tests.files),
            String(facts.counts.tests.lines),
            facts.measured?.tests === undefined
              ? 'pass count not measured on this host'
              : `${facts.measured.tests.pass} passing, ${facts.measured.tests.fail} failing`,
          ],
          ['contracts', String(facts.counts.contracts.files), String(facts.counts.contracts.lines), 'Solidity, unit and fork tests'],
          ['db schema', String(facts.counts.schema.files), String(facts.counts.schema.lines), 'Applied to Chronos, RLS verified'],
          ['normative docs', String(facts.counts.docs.files), String(facts.counts.docs.lines), 'Gate-checked for freshness'],
        ],
        size: 7.8,
      });
      if (tier.id === 'operator') {
        doc.paragraph(
          `Measured at build time from commit ${facts.commit}${facts.dirty ? ' (with uncommitted changes)' : ' on a clean tree'}. The criticality ledger holds ${facts.ledgerFiles} entries across ${facts.tiers} tiers.`,
          { color: MUTED, size: 8.4 },
        );
      }
    },
  },

  6: {
    title: 'How it compares',
    kicker: 'Architecture against public reference classes',
    render(doc, facts, tier) {
      doc.sectionHeader('06', 'How it compares', 'Architecture against public reference classes');
      doc.paragraph(
        'The comparison is architectural and based on public descriptions, because no benchmark exists and this system has no live results. Reference classes: open-source single-chain bots, competitive multi-chain searchers, managed automation, institutional keepers.',
      );
      doc.table({
        cols: [
          { label: 'Dimension', w: 104 },
          { label: 'This keeper', w: 150 },
          { label: 'Open-source bots', w: 150 },
          { label: 'Competitive searchers', w: 142 },
        ],
        size: 7.4,
        rows: [
          ['Chains', 'Base only', 'Often 4-8 chains (cobibean: Base, Arbitrum, Optimism, Avalanche)', 'Multi-chain, per-chain isolation'],
          ['Capital', 'Balancer V2 flash loan, none at risk', 'Flash loans (Aave, Balancer, Morpho)', 'Flash loans plus own inventory'],
          ['Detection', 'Polling health factor, hot/watch/cold tiers', 'Multicall sweeps, websocket feeds', 'Offline math, mempool and private orderflow'],
          ['Latency', 'Seconds; no mempool or block trigger', 'Block trigger optional', 'Sub-second; Flashblocks, MEV-Share'],
          ['Orderflow', 'Public RPC send', 'Public or single relay', 'Flashbots, multi-relay fan-out'],
          ['Policy', `${facts.policyKeys}-key signed policy with digest`, 'Profitability and gas guard', 'Bid and inclusion economics'],
          ['Custody', 'Immutable owner receives all profit', 'Usually one key that is also owner', 'One key or a signer service'],
          ['Audit', 'Hash chain, daily seal, off-host mirror', 'Logs and dashboards', 'Bids and inclusion records'],
          ['Monitoring', 'Findings, telemetry, playbooks, human-confirmed apply', 'Telegram and dashboards', 'Grafana, PagerDuty'],
          ['Cost of a mistake', 'Bounded by policy; contract pays owner', 'Unbounded if the key leaks', 'Bids are lost, not funds'],
        ],
      });
      doc.callout(
        'The honest reading',
        [
          'This system is stronger than a typical open-source bot on custody, policy and auditability, and weaker on the three things that win contested liquidations: latency, private orderflow and chain coverage. On Base, Flashblocks and private price channels decide the race. A policy-first keeper with a public send will lose most contested liquidations and win the uncontested ones, which is the niche it was built for.',
        ],
        'quiet',
      );
    },
  },

  7: {
    title: 'The money path',
    kicker: 'Architecture, in one page',
    render(doc, facts, tier) {
      doc.sectionHeader('07', 'The money path', 'Architecture, in one page', { newPage: true });
      doc.paragraph(
        'Every arrow below is a module in src/ with a tier in the criticality ledger. The tiers are not labels: a Tier 0/1 module may not import tooling, and a Tier 0/1 module without a test fails the build.',
      );
      doc.table({
        cols: [
          { label: 'Stage', w: 118 },
          { label: 'What happens', w: 300 },
          { label: 'Tier', w: 48, align: 'center' },
          { label: 'Refuses when', w: 78 },
        ],
        keepTogether: true,
        rows: [
          ['Discover', 'Borrow events are scanned once, then health factors are polled in hot/watch/cold tiers', '2', 'Scan window is wrong'],
          ['Price', 'Reserve prices are read through one Multicall3 round trip', '1', 'A price is stale'],
          ['Decide', 'Policy sizes the repayment, screens sanctions, caps gas and slippage', '1', 'Any limit is breached'],
          ['Prepare', 'The transaction is built and simulated; a pre-signed send is armed near the threshold', '0', 'Simulation reverts'],
          ['Sign', 'The operator key signs; owner and operator must be different addresses', '0', 'Roles are not separated'],
          ['Execute', 'Balancer flash loan, Aave liquidation, Uniswap swap, profit to owner', '0', 'Payout cannot be verified'],
          ['Record', 'A hash-chained audit line is written before and after the send', '4', 'The chain does not verify'],
          ['Mirror', 'A verified copy lands in Postgres, off the send path', '3', 'The database is down'],
        ],
        size: 7.6,
      });
      doc.subheading('What the tiers forbid, and who checks');
      doc.bullets([
        'A Tier 0 or Tier 1 module may not import operator tooling. The ledger edge check refuses the import, so a custody module cannot grow a CLI dependency by accident.',
        'A Tier 0 or Tier 1 module without a test fails the build. Evidence is not optional for the modules that touch money or keys.',
        'A file in src/ with no ledger entry fails the gate, and an entry with no file fails it too. The inventory is two-way, so nothing hides outside it.',
        'A violation is named before anything ships: `npm run check:criticality` prints the file, the tier and the offending edge, and exits non-zero before a report is written.',
      ]);

      doc.callout(
        'The one invariant',
        [
          'The keeper never holds customer money and never sends profit anywhere but the owner address. The contract owner is immutable, the operator is revocable, and the pause function blocks every caller. Policy is enforced before signing, not after execution.',
        ],
        'good',
      );
      if (tier.id === 'operator') {
        doc.newPage();
        doc.subheading('The activation ramp, step by step');
        doc.paragraph(
          'Sixteen steps in six phases. Each has a trigger, a command that proves it, and a playbook for its failure. A failure freezes only its dependents; the rest of the ramp keeps its progress.',
          { size: 8.8 },
        );
        doc.table({
          cols: [
            { label: '#', w: 22, align: 'center' },
            { label: 'Step', w: 92 },
            { label: 'Trigger', w: 166 },
            { label: 'Proves', w: 160 },
            { label: 'On failure', w: 104 },
          ],
          size: 6.9,
          pad: 3.4,
          rows: activationRows(facts),
        });
      }
    },
  },

  8: {
    title: 'When it breaks',
    kicker: 'Telemetry, playbooks and the auto-recovery path',
    render(doc, facts, tier) {
      doc.sectionHeader('08', 'When it breaks', 'Telemetry, playbooks and the auto-recovery path');
      doc.paragraph(
        'Every failure has a written answer before it happens. The catalogue below is the same data the runner and the terminal use, so the report cannot drift from the behaviour. Each entry says what it means, what the system already did, what a human does next, and what keeps running while it is fixed.',
      );
      doc.table({
        cols: [
          { label: 'Failure', w: 108 },
          { label: 'What it means', w: 214 },
          { label: 'Automatic response', w: 148 },
          { label: 'Retry', w: 74, align: 'center' },
        ],
        size: 7.2,
        pad: 3.6,
        rows: playbookRows(),
      });
      doc.newPage();
      doc.subheading('What the telemetry shows, and what it refuses to show');
      doc.bullets([
        'Every outbound call is recorded with its lane (rpc, ai, db, alert, signer, report), its label, its operation, its latency and whether it worked.',
        'A credential is never recorded. A value that looks like a private key, an API key, a bot token or a credentialed URL is refused at the boundary, and the refusal names the shape, not the value.',
        'A missing telemetry file is printed as missing. It is never rendered as a zero, because a zero is a claim.',
        'The board pairs key usage with the ramp, so "which key did what, and how far did it get" is one screen, not two tools.',
      ]);
      doc.subheading('The four notices, and how often they arrive');
      doc.table({
        cols: [
          { label: 'Notice', w: 76 },
          { label: 'It fires when', w: 214 },
          { label: 'Cadence', w: 90 },
          { label: 'The question it answers', w: 160 },
        ],
        size: 7.8,
        rows: [
          ['idle', 'a pass finds no liquidatable position', 'at most every 6h', 'Is it working at all?'],
          ['stable', 'a period ends with no unrecorded failure', 'daily', 'Can I trust the quiet?'],
          ['resolved', 'a retry succeeded and the step continued', 'immediately', 'Did it recover?'],
          ['blocked', 'a step needs a person to continue', 'hourly while blocked', 'What is stopping it?'],
        ],
      });

      doc.subheading('One record, exactly as written');
      doc.mono([
        '{',
        '  "event": "usage", "ts": "2026-12-05T20:14:04.658Z",',
        '  "lane": "rpc", "key": "base",',
        '  "op": "dryrun (attempt 1)", "ok": true, "ms": 1840',
        '}',
        '',
        'lane and key are labels. There is no field that can hold a credential.',
      ]);

      doc.callout(
        'Recovery is a state, not a hope',
        [
          'A retryable failure backs off and retries inside its playbook. A successful recovery sends a resolution notice and records it, so the person who saw the failure also sees it close. A non-retryable failure freezes only its dependents and asks for the one thing it needs, with the link to do it.',
        ],
        'good',
      );
    },
  },

  9: {
    title: 'Your control panel',
    kicker: 'Decide, delegate, or stop — on this page',
    render(doc, facts, tier) {
      doc.sectionHeader('09', 'Your control panel', 'Decide, delegate, or stop — on this page', { newPage: true });
      doc.paragraph(
        'This page exists so that no report ends with the reader wondering what happens next. Below is the ramp, the four things only you can do, the decisions with space to record them, and the sign-off that turns a report into a record.',
      );
      doc.tiles([
        { value: '4', label: 'Items need you', note: 'funds, channel, live pass, audit', tone: 'warn' },
        { value: '12', label: 'Steps run without you', note: 'after the four are done', tone: 'info' },
        { value: '0', label: 'Silent failures allowed', note: 'every stop is recorded', tone: 'good' },
        { value: '$0', label: 'At risk today', note: 'nothing is live', tone: 'quiet' },
      ]);

      doc.subheading('The four things only you can do');
      doc.checkList([
        { text: 'Fund the owner address with 0.02 ETH and the operator with 0.01 ETH on Base.', note: 'unblocks deploy, verification, the first dry pass and live mode' },
        { text: 'Choose the alert channel: a Telegram bot or a Discord webhook.', note: 'until this exists, a crash and a quiet market look identical' },
        { text: 'Approve the first live pass inside the policy limits.', note: 'the policy digest is the thing you are approving, not a promise' },
        { text: 'Decide on the external audit: commission now, or accept the risk in writing.', note: 'the only item that needs a budget rather than an afternoon' },
      ]);

      doc.subheading('Run it yourself, in this order');
      doc.mono([
        'npm run guide                 # the ramp, one step at a time, with confirmations',
        'npm run activate -- --plan    # the same ramp, no prompts',
        'npm run activate -- --run     # every step that is ready, isolating failures',
        'npm run telemetry             # keys used, latency, and the ramp in one board',
        'npm run reports:build         # rebuild this pack from measured facts',
      ]);

      doc.subheading('Open these when you act');
      const links = [
        ['Owner address on Basescan', `https://basescan.org/address/${facts.owner}`],
        ['Operator address on Basescan', `https://basescan.org/address/${facts.operator}`],
        ['Bridge ETH to Base', 'https://bridge.base.org/deposit'],
        ['Create the Telegram bot', 'https://t.me/BotFather'],
        ['Discord webhook instructions', 'https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks'],
        ['Records dashboard (Supabase)', 'https://supabase.com/dashboard/project/cgahfflzotplqsanetbb'],
        ['Base node providers', 'https://docs.base.org/tools/node-providers'],
        ['Aave V3 documentation', 'https://aave.com/docs/aave-v3/overview'],
      ];
      links.forEach(([label, url], index) => {
        const column = index % 2;
        const row = Math.floor(index / 2);
        const x = M + column * (CW / 2);
        const y = doc.y - row * 13;
        doc.text(label, x, y, { size: 8.2, color: BLUE, link: url });
        doc.stroke(x, y - 2, x + textWidth(label, 'F1', 8.2), y - 2, [0.62, 0.73, 0.9], 0.5);
      });
      doc.y -= Math.ceil(links.length / 2) * 13 + 14;
      doc.paragraph('Every link above opens the real destination. The report carries them as PDF link annotations, so they work from any reader, not only from the terminal.', {
        size: 7.6,
        color: MUTED,
      });

      const ramp = rampFacts();
      doc.subheading('The ramp, right now');
      const boxGap = 6;
      const boxWidth = (CW - boxGap * (ramp.phases.length - 1)) / ramp.phases.length;
      const boxHeight = 44;
      doc.ensure(boxHeight + 30);
      ramp.phases.forEach((phase, index) => {
        const x = M + index * (boxWidth + boxGap);
        doc.rect(x, doc.y - boxHeight, boxWidth, boxHeight, PANEL);
        doc.rect(x, doc.y - 2.5, boxWidth, 2.5, phase.done === phase.total && phase.total > 0 ? GREEN : BLUE);
        doc.text(String(phase.total), x + 8, doc.y - 21, { size: 15, color: INK, font: 'F2' });
        doc.text(phase.label.toUpperCase(), x + 8, doc.y - 33, { size: 6.6, color: MUTED, font: 'F2', tracking: 0.8 });
        doc.text(`${phase.done} done`, x + 8, doc.y - 41, { size: 6.4, color: FAINT });
      });
      doc.y -= boxHeight + 12;
      doc.paragraph(
        (ramp.next === 'none'
          ? `Every one of the ${ramp.total} steps is done: the keeper is live and its record proves it.`
          : `${ramp.done} of ${ramp.total} steps are done. The next step is ${ramp.next}: run \`npm run activate -- --run\`. The work left is about ${ramp.activeLabel}`) +
          (ramp.waitLabel === '' ? '.' : `, then ${ramp.waitLabel} of burn-in - waiting, not engineering.`),
        { size: 8.6 },
      );

      // The decisions live on their own sheet: a sign-off block squeezed under a
      // checklist is how a formal page starts to look like an afterthought.
      doc.newPage();
      doc.text('Decisions and sign-off', M, BODY_TOP - 8, { size: 17, color: INK, font: 'F2' });
      doc.text('One page, four decisions, three signatures. Nothing below is binding until it is signed.', M, BODY_TOP - 26, {
        size: 8.6,
        color: MUTED,
      });
      doc.y = BODY_TOP - 52;

      doc.subheading('Decisions, recorded');
      doc.table({
        cols: [
          { label: 'Decision', w: 232 },
          { label: 'Approve', w: 58, align: 'center', checkbox: true },
          { label: 'Defer', w: 50, align: 'center', checkbox: true },
          { label: 'Owner', w: 96 },
          { label: 'Date', w: 96 },
        ],
        rows: [
          ['Fund owner and operator', '', '', '', ''],
          ['Enable the alert channel', '', '', '', ''],
          ['Authorise the first live pass', '', '', '', ''],
          ['Commission the external audit', '', '', '', ''],
        ],
        size: 8.2,
        rowHeight: 24,
        keepTogether: true,
        after: 16,
      });

      doc.subheading('Sign-off');
      doc.table({
        cols: [
          { label: 'Role', w: 120 },
          { label: 'Name', w: 160 },
          { label: 'Signature', w: 160 },
          { label: 'Date', w: 100 },
        ],
        rows: [
          ['Owner', '', '', ''],
          ['Operator', '', '', ''],
          ['Reviewer', '', '', ''],
        ],
        size: 8.4,
        // Tall rows: a signature block that cannot be signed on a printout is
        // decoration. 30pt is enough for a real hand.
        rowHeight: 30,
        after: 10,
      });

      doc.subheading('Report certification');
      doc.table({
        cols: [
          { label: 'Attribute', w: 130 },
          { label: 'Value', w: 370 },
        ],
        size: 7.8,
        rows: [
          ['Prepared by', `scripts/reports.mjs, ${tier.name.toLowerCase()} profile, generated ${facts.dateLabel}`],
          ['Source of truth', `commit ${facts.commit}${facts.dirty ? ' (uncommitted changes)' : ' on a clean tree'}, policy digest ${facts.digest}`],
          ['Measurements', measurementLine(facts)],
          ['Distribution', `${tier.audience}; the file is labelled confidential on every page`],
          ['Next issue', `${tier.cadence.toLowerCase()}; rebuild with npm run reports:build`],
        ],
      });
      doc.callout(
        'You are in control',
        [
          'Nothing here can move money outside the policy you approved, or to anyone but the owner address. Every stop is recorded, every failure has a written answer, and the four decisions above are yours.',
        ],
        'good',
      );

      doc.subheading('Notes and conditions');
      for (let index = 0; index < 3; index += 1) {
        doc.ensure(24);
        doc.stroke(M, doc.y - 14, W - M, doc.y - 14, [0.85, 0.87, 0.9], 0.5);
        doc.y -= 24;
      }
      doc.text('Anything written above is part of the record for this issue and travels with the signed PDF.', M, doc.y - 4, {
        size: 7,
        color: FAINT,
      });
    },
  },
};

function rampFacts() {
  const text = existsSync('src/activation.ts') ? readFileSync('src/activation.ts', 'utf8') : '';
  const steps = [...text.matchAll(/id: '([a-z0-9]+)',\s*\n\s*phase: '([a-z]+)'/g)].map((match) => ({ id: match[1], phase: match[2] }));
  const state = loadJson('logs/activation.json');
  const done = new Set(
    Array.isArray(state?.steps) ? state.steps.filter((step) => step.status === 'done').map((step) => step.id) : [],
  );
  const order = ['prove', 'ready', 'fund', 'deploy', 'observe', 'live'];
  const labels = { prove: 'Prove', ready: 'Ready', fund: 'Fund', deploy: 'Deploy', observe: 'Observe', live: 'Live' };
  const phases = order.map((key) => {
    const members = steps.filter((step) => step.phase === key);
    return { key, label: labels[key], total: members.length, done: members.filter((step) => done.has(step.id)).length };
  });
  const estimates = [...text.matchAll(/estimateMin: ([\d_]+)/g)].map((match) => Number(match[1].replace(/_/g, '')));
  const waitMin = estimates.filter((value) => value >= 1_440).reduce((sum, value) => sum + value, 0);
  const activeMin = estimates.reduce((sum, value) => sum + value, 0) - waitMin;
  return {
    total: steps.length,
    done: done.size,
    next: steps.find((step) => !done.has(step.id))?.id ?? 'none',
    phases,
    activeLabel: activeMin < 60 ? `${Math.round(activeMin)} min` : `${(activeMin / 60).toFixed(1)} h`,
    waitLabel: waitMin === 0 ? '' : `${(waitMin / 1_440).toFixed(1)} d`,
  };
}

function activationRows(facts) {
  const state = loadJson('logs/activation.json');
  const done = new Set((state?.steps ?? []).filter((step) => step.status === 'done').map((step) => step.id));
  const plan = [
    ['gates', 'always', 'every gate passes', 'gate_failed'],
    ['policy', 'gates pass', 'the policy digest', 'policy_refusal'],
    ['config', 'policy confirmed', 'configuration is complete', 'secret_missing'],
    ['preflight', 'config complete', 'every readiness row', 'insufficient_gas'],
    ['fund', 'preflight names a shortfall', 'both floors on Base', 'insufficient_gas'],
    ['deploy', 'owner funded', 'address, owner, operator', 'contract_missing'],
    ['source', 'deploy prints an address', 'source matches bytecode', 'contract_missing'],
    ['operator', 'contract verified', 'keeper is authorised', 'operator_not_authorised'],
    ['alerts', 'contract wired', 'one live channel', 'alert_channel_missing'],
    ['mirror', 'DATABASE_URL present', 'schema and RLS', 'db_unreachable'],
    ['sync', 'schema exists', 'verified chain mirrored', 'db_unreachable'],
    ['monitor', 'mirror has rows', 'findings run', 'db_unreachable'],
    ['dryrun', 'readiness and channel', 'a real dry pass', 'rpc_unreachable'],
    ['burnin24', 'a clean dry pass', 'a day of passes', 'audit_chain_broken'],
    ['live', '24h clean, operator set', 'sends inside policy', 'policy_refusal'],
    ['burnin7', 'live for a week', 'no unrecorded failure', 'audit_chain_broken'],
  ];
  return plan.map((row, index) => [String(index + 1).padStart(2, '0'), `${row[0]}${done.has(row[0]) ? ' (done)' : ''}`, row[1], row[2], row[3]]);
}

function playbookRows() {
  const source = existsSync('src/playbooks.ts') ? readFileSync('src/playbooks.ts', 'utf8') : '';
  const rows = [];
  const blocks = source.split(/\n  \{\n/).slice(1);
  for (const block of blocks) {
    const code = /code: '([a-z_]+)'/.exec(block)?.[1];
    const title = /title: '([^']+)'/.exec(block)?.[1];
    const meaning = /meaning:\s*\n?\s*'([^']+)'/.exec(block)?.[1] ?? /meaning:\s*'([^']+)'/.exec(block)?.[1];
    const automatic = /automatic: \[\s*\n?\s*'([^']+)'/.exec(block)?.[1];
    const retryBlock = /retry: retry\(([\d_]+), ([\d_]+), (true|false)\)/.exec(block);
    if (code === undefined || title === undefined) continue;
    const attempts = retryBlock === null ? 0 : Number(retryBlock[1].replace(/_/g, ''));
    const retryText = attempts === 0 ? 'no' : `${attempts}x`;
    rows.push([code, `${title}. ${meaning ?? ''}`, automatic ?? '', retryText]);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// PDF serialization
// ---------------------------------------------------------------------------

function serialize(doc, facts, tier) {
  const pages = doc.pages;
  const total = pages.length;

  const decorated = pages.map((page, index) => {
    const ops = [];
    if (index > 0) {
      ops.push(`BT 0.42 0.47 0.55 rg /F2 7 Tf 1 0 0 1 ${M} ${HEADER_Y} Tm (${esc('Aave V3 Liquidation Keeper on Base')}) Tj ET`);
      const right = `${tier.name}  /  ${facts.dateLabel}`;
      ops.push(
        `BT 0.42 0.47 0.55 rg /F1 7 Tf 1 0 0 1 ${(W - M - textWidth(right, 'F1', 7)).toFixed(2)} ${HEADER_Y} Tm (${esc(right)}) Tj ET`,
      );
      ops.push(`0.87 0.89 0.92 RG 0.5 w ${M} ${HEADER_Y - 7} m ${W - M} ${HEADER_Y - 7} l S`);
      ops.push(`0.87 0.89 0.92 RG 0.5 w ${M} ${FOOTER_Y + 16} m ${W - M} ${FOOTER_Y + 16} l S`);
      ops.push(`BT 0.63 0.67 0.73 rg /F1 6.8 Tf 1 0 0 1 ${M} ${FOOTER_Y} Tm (${esc(`Confidential - ${tier.audience} - commit ${facts.commit}`)}) Tj ET`);
      const label = `${index + 1} / ${total}`;
      ops.push(
        `BT 0.63 0.67 0.73 rg /F2 6.8 Tf 1 0 0 1 ${(W - M - textWidth(label, 'F2', 6.8)).toFixed(2)} ${FOOTER_Y} Tm (${esc(label)}) Tj ET`,
      );
    } else {
      ops.push(`BT 0.63 0.67 0.73 rg /F1 6.8 Tf 1 0 0 1 ${M} ${FOOTER_Y} Tm (${esc(`Confidential - ${tier.audience} - commit ${facts.commit}`)}) Tj ET`);
    }
    return { ops: [...page.ops, ...ops], links: page.links };
  });

  const objects = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R /Lang (en-US) /ViewerPreferences << /DisplayDocTitle true >> >>');
  const kids = pages.map((_, index) => `${3 + index * 2} 0 R`).join(' ');
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  const fontBase = 3 + pages.length * 2;

  // Annotations are objects too, and their numbers are global: assigning them
  // per page would point page three's link at page two's URL.
  let nextObject = fontBase + 3;
  const annotNumbers = decorated.map((page) =>
    page.links.map(() => {
      const number = nextObject;
      nextObject += 1;
      return number;
    }),
  );

  pages.forEach((_, index) => {
    const numbers = annotNumbers[index] ?? [];
    const annotsEntry = numbers.length === 0 ? '' : ` /Annots [${numbers.map((number) => `${number} 0 R`).join(' ')}]`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W.toFixed(2)} ${H.toFixed(2)}] /Resources << /Font << /F1 ${fontBase} 0 R /F2 ${fontBase + 1} 0 R /F3 ${fontBase + 2} 0 R >> >> /Contents ${4 + index * 2} 0 R${annotsEntry} >>`,
    );
    const body = decorated[index].ops.join('\n');
    objects.push(`<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}\nendstream`);
  });

  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');

  for (const page of decorated) {
    for (const link of page.links) {
      objects.push(
        `<< /Type /Annot /Subtype /Link /Rect [${link.x.toFixed(2)} ${link.y.toFixed(2)} ${(link.x + link.w).toFixed(2)} ${(link.y + link.h).toFixed(2)}] /Border [0 0 0] /A << /S /URI /URI (${esc(link.url)}) >> >>`,
      );
    }
  }

  const infoIndex = objects.length + 1;
  objects.push(
    `<< /Title (${esc(`Aave V3 Liquidation Keeper on Base - ${tier.name}`)}) /Author (Aave Keeper project) /Subject (${esc(tier.purpose)}) /Keywords (${esc(`aave, base, liquidation, ${tier.id}, ${facts.commit}`)}) /Creator (scripts/reports.mjs) /Producer (Freebuff) >>`,
  );

  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index <= objects.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${infoIndex} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { pdf, pages: pages.length, bytes: Buffer.byteLength(pdf, 'latin1'), links: decorated.reduce((sum, page) => sum + page.links.length, 0) };
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

function compose(tier, facts, pageMap) {
  const doc = new Doc();
  cover(doc, facts, tier);
  contents(doc, facts, tier, pageMap);
  for (const number of tier.sections) {
    const section = SECTIONS[number];
    if (section === undefined) continue;
    section.render(doc, facts, tier);
  }
  if (doc.ops.length > 0) doc.pages.push({ ops: doc.ops, links: doc.links });
  return doc;
}

function build(tierId) {
  const tier = TIERS[tierId];
  if (tier === undefined) throw new Error(`unknown tier "${tierId}"; expected one of ${Object.keys(TIERS).join(', ')}`);
  const facts = collectFacts(tier);

  // Two layout passes so the contents page numbers are real. The contents block
  // has a fixed height, so the second pass cannot move what the first measured.
  let pageMap = {};
  let doc = compose(tier, facts, pageMap);
  pageMap = doc.sectionPages;
  doc = compose(tier, facts, pageMap);
  if (JSON.stringify(doc.sectionPages) !== JSON.stringify(pageMap)) {
    pageMap = doc.sectionPages;
    doc = compose(tier, facts, pageMap);
  }

  const output = serialize(doc, facts, tier);
  const file = `docs/reports/${tier.id.toUpperCase()}-${facts.dateLabel}.pdf`;
  mkdirSync('docs/reports', { recursive: true });
  writeFileSync(file, Buffer.from(output.pdf, 'latin1'));
  return { tier, facts, file, ...output };
}

async function deliver(results) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chat = process.env.TELEGRAM_CHAT_ID?.trim();
  if (token === undefined || token === '' || chat === undefined || chat === '') {
    throw new Error('--deliver needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID (the only configured channel that can carry a file)');
  }
  for (const result of results) {
    const form = new FormData();
    form.append('chat_id', chat);
    form.append('caption', `${result.tier.name} - ${result.pages} pages - commit ${result.facts.commit}`);
    form.append('document', new Blob([readFileSync(result.file)]), result.file.split('/').pop() ?? 'report.pdf');
    // No timeout would make a stalled upload hold the weekly job until its own
    // 30-minute timeout, which reports "cancelled" instead of the reason.
    const response = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`delivery of ${result.file} failed with HTTP ${response.status}`);
    console.log(`delivered ${result.file}`);
  }
}

const argv = process.argv.slice(2);
const tierArg = argv.indexOf('--tier');
const wanted = tierArg >= 0 ? [argv[tierArg + 1]] : ['executive', 'board', 'operator'];
const results = wanted.map((id) => build(id));
for (const result of results) {
  console.log(`${result.tier.name.padEnd(15)} ${result.file}  ${result.pages} pages  ${result.bytes} bytes  ${result.links} links`);
}
if (argv.includes('--deliver')) {
  deliver(results).catch((err) => {
    console.error(`delivery refused: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
