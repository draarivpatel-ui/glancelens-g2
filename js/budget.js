// budget.js - Even G2 display budget enforcement.
// Every limit here is verified against hub.evenrealities.com/docs/build/display
// and the @evenrealities/even_hub_sdk 0.0.16 type surface.

export const DISPLAY_WIDTH = 576;
export const DISPLAY_HEIGHT = 288;
export const HUD_COLS = 45;
export const HUD_ROWS = 6;
export const TEXT_CREATE_MAX = 1000;
export const TEXT_UPGRADE_MAX = 2000;
export const LIST_ITEM_MAX = 20;
export const LIST_ITEM_CHARS = 64;
export const MENU_ITEM_MAX = 10;
export const MENU_NAME_BYTES = 32;
export const CONTAINER_NAME_CHARS = 16;
export const MAX_NONIMAGE_CONTAINERS = 8;
export const MAX_IMAGE_CONTAINERS = 4;
export const MAX_TEXT_BRIGHTNESS = 4;
export const MAX_BORDER_COLOR = 15;
export const MAX_BORDER_WIDTH = 5;
export const MAX_BORDER_RADIUS = 10;
export const MAX_PADDING = 32;
export const MAX_CONTAINERS_PER_PAGE = 12;

export function utf8Len(value) {
  return new TextEncoder().encode(String(value)).length;
}

function codePoints(value) {
  return Array.from(String(value));
}

function sliceCodePoints(value, start, end) {
  return codePoints(value).slice(start, end).join('');
}

// Greedy word wrap. Hard-breaks single words longer than the width.
// Explicit newlines in the input always produce line breaks.
export function wrapText(text, width = HUD_COLS) {
  // A non-positive or non-finite width would make the hard-break loop below
  // slice zero characters forever. Clamp to a real column budget first.
  const cols = Number(width);
  width = Number.isFinite(cols) ? Math.max(1, Math.floor(cols)) : HUD_COLS;
  const out = [];
  const paragraphs = String(text).split('\n');
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line = '';
    for (let word of words) {
      while (codePoints(word).length > width) {
        if (line.length > 0) {
          out.push(line);
          line = '';
        }
        out.push(sliceCodePoints(word, 0, width));
        word = sliceCodePoints(word, width);
      }
      if (line.length === 0) {
        line = word;
      } else if (line.length + 1 + word.length <= width) {
        line = line + ' ' + word;
      } else {
        out.push(line);
        line = word;
      }
    }
    if (line.length > 0) out.push(line);
  }
  return out;
}


// Conservative proportional-font width estimate in G2 pixels. The firmware
// font has no public metrics, so this table errs wide for capitals, digits,
// and symbols. It is a readability guardrail, not a claim of exact glyph
// metrics; firmware wrapping remains the source of truth on hardware.
export const G2_TEXT_WIDTH_PX = 560;

export function estimateG2TextWidth(text) {
  let width = 0;
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    if (ch === ' ') width += 5;
    else if ('.,:;|!\'`'.includes(ch)) width += 5;
    else if ('iljI[](){}'.includes(ch)) width += 6;
    else if ('mwMW@%#&'.includes(ch)) width += 17;
    else if (ch >= 'A' && ch <= 'Z') width += 14;
    else if (ch >= '0' && ch <= '9') width += 12;
    else if (code > 127) width += 20;
    else width += 11;
  }
  return width;
}

function appendG2Word(out, line, word, maxWidth) {
  const wordWidth = estimateG2TextWidth(word);
  if (line.length === 0) return { line: word, width: wordWidth };
  const joined = line + ' ' + word;
  const joinedWidth = estimateG2TextWidth(joined);
  if (joinedWidth <= maxWidth && joined.length <= HUD_COLS) return { line: joined, width: joinedWidth };
  out.push(line);
  return { line: word, width: wordWidth };
}

// Width-aware greedy wrap for the proportional firmware font. It still
// preserves explicit newlines and hard-breaks a single over-wide word.
export function wrapTextG2(text, maxWidth = G2_TEXT_WIDTH_PX) {
  const out = [];
  for (const para of String(text).split('\n')) {
    const words = para.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line = '';
    let lineWidth = 0;
    for (let word of words) {
      while (estimateG2TextWidth(word) > maxWidth || codePoints(word).length > HUD_COLS) {
        let cut = 1;
        const chars = codePoints(word);
        while (cut < chars.length && cut + 1 <= HUD_COLS && estimateG2TextWidth(chars.slice(0, cut + 1).join('')) <= maxWidth) cut++;
        if (line.length > 0) {
          out.push(line);
          line = '';
          lineWidth = 0;
        }
        out.push(chars.slice(0, cut).join(''));
        word = chars.slice(cut).join('');
      }
      const next = appendG2Word(out, line, word, maxWidth);
      line = next.line;
      lineWidth = next.width;
    }
    if (line.length > 0) out.push(line);
  }
  return out;
}

// Width-aware truncation with an ellipsis, falling back to a hard cut for
// very narrow budgets.
export function clampToWidth(value, maxWidth = G2_TEXT_WIDTH_PX) {
  const s = String(value);
  if (estimateG2TextWidth(s) <= maxWidth) return s;
  const ellipsis = '...';
  const ellipsisWidth = estimateG2TextWidth(ellipsis);
  if (maxWidth <= ellipsisWidth) {
    let hard = '';
    for (const ch of s) {
      if (estimateG2TextWidth(hard + ch) > maxWidth) break;
      hard += ch;
    }
    return hard;
  }
  let out = '';
  for (const ch of s) {
    if (estimateG2TextWidth(out + ch) + ellipsisWidth > maxWidth) break;
    out += ch;
  }
  const trimmed = out.replace(/\s+\S*$/, '').trimEnd();
  return (trimmed.length > 0 ? trimmed : out.trimEnd()) + ellipsis;
}

// Clamp a string to maxChars characters, cutting at the last word
// boundary and appending '...'. Hard-cuts when no boundary exists.
export function clampToChars(value, maxChars = HUD_COLS) {
  const s = String(value);
  const chars = codePoints(s);
  if (chars.length <= maxChars) return s;
  if (maxChars <= 3) return chars.slice(0, maxChars).join('');
  const head = chars.slice(0, maxChars - 3).join('');
  const lastSpace = head.lastIndexOf(' ');
  if (lastSpace > 0) return head.slice(0, lastSpace) + '...';
  return head + '...';
}

// Hard guard: keeps at most maxRows lines. When lines are dropped the
// final row becomes a '+N more' marker so the HUD never lies.
export function fitLines(lines, maxRows = HUD_ROWS) {
  if (lines.length <= maxRows) return { lines: lines.slice(), overflow: 0 };
  const kept = lines.slice(0, maxRows - 1);
  const overflow = lines.length - kept.length;
  kept.push('+' + overflow + ' more');
  return { lines: kept, overflow };
}

// Split a long line list into pages of at most rows lines each.
export function paginate(lines, rows = HUD_ROWS) {
  const pages = [];
  for (let i = 0; i < lines.length; i += rows) {
    pages.push(lines.slice(i, i + rows));
  }
  return pages;
}

function checkFrame(c, errors, label) {
  if (!Number.isFinite(c.xPosition) || c.xPosition < 0 || c.xPosition > DISPLAY_WIDTH) {
    errors.push(label + ': xPosition out of range');
  }
  if (!Number.isFinite(c.yPosition) || c.yPosition < 0 || c.yPosition > DISPLAY_HEIGHT) {
    errors.push(label + ': yPosition out of range');
  }
  if (!Number.isFinite(c.width) || c.width <= 0 || !Number.isFinite(c.xPosition + c.width) || c.xPosition + c.width > DISPLAY_WIDTH) {
    errors.push(label + ': width out of range');
  }
  if (!Number.isFinite(c.height) || c.height <= 0 || !Number.isFinite(c.yPosition + c.height) || c.yPosition + c.height > DISPLAY_HEIGHT) {
    errors.push(label + ': height out of range');
  }
  if (!Number.isInteger(c.containerID)) {
    errors.push(label + ': containerID missing');
  }
  if (typeof c.containerName !== 'string' || c.containerName.length === 0) {
    errors.push(label + ': containerName missing');
  } else if (c.containerName.length > CONTAINER_NAME_CHARS) {
    errors.push(label + ': containerName exceeds ' + CONTAINER_NAME_CHARS + ' chars');
  }
  if (c.borderWidth !== undefined && (c.borderWidth < 0 || c.borderWidth > MAX_BORDER_WIDTH)) {
    errors.push(label + ': borderWidth out of range 0-' + MAX_BORDER_WIDTH);
  }
  if (c.borderColor !== undefined && (c.borderColor < 0 || c.borderColor > MAX_BORDER_COLOR)) {
    errors.push(label + ': borderColor out of range 0-' + MAX_BORDER_COLOR);
  }
  if (c.borderRadius !== undefined && (c.borderRadius < 0 || c.borderRadius > MAX_BORDER_RADIUS)) {
    errors.push(label + ': borderRadius out of range 0-' + MAX_BORDER_RADIUS);
  }
  if (c.paddingLength !== undefined && (c.paddingLength < 0 || c.paddingLength > MAX_PADDING)) {
    errors.push(label + ': paddingLength out of range 0-' + MAX_PADDING);
  }
}

// Validates a page spec against the firmware + SDK contract before it
// ever reaches the bridge. Returns a list of violation strings; empty
// means the spec is safe to send.
export function validatePageSpec(spec) {
  if (!spec || typeof spec !== 'object') return ['page: spec must be an object'];
  const errors = [];
  const texts = Array.isArray(spec.textObjects) ? spec.textObjects : [];
  const lists = Array.isArray(spec.listObjects) ? spec.listObjects : [];
  const images = Array.isArray(spec.imageObjects) ? spec.imageObjects : [];
  const total = texts.length + lists.length + images.length;

  if (typeof spec.containerTotalNum !== 'number' || spec.containerTotalNum < 1 || spec.containerTotalNum > MAX_CONTAINERS_PER_PAGE) {
    errors.push('page: containerTotalNum must be 1-' + MAX_CONTAINERS_PER_PAGE);
  }
  if (spec.containerTotalNum !== total) {
    errors.push('page: containerTotalNum ' + spec.containerTotalNum + ' != actual ' + total);
  }
  if (texts.length + lists.length > MAX_NONIMAGE_CONTAINERS) {
    errors.push('page: more than ' + MAX_NONIMAGE_CONTAINERS + ' non-image containers');
  }
  if (images.length > MAX_IMAGE_CONTAINERS) {
    errors.push('page: more than ' + MAX_IMAGE_CONTAINERS + ' image containers');
  }

  let captures = 0;
  const ids = new Set();
  let zSeen = false;
  let zMissing = false;
  const zValues = new Set();

  for (const c of [...texts, ...lists, ...images]) {
    const label = (c.containerName || 'container') + '#' + c.containerID;
    checkFrame(c, errors, label);
    if (c.isEventCapture === 1) captures += 1;
    if (c.isEventCapture !== 0 && c.isEventCapture !== 1) {
      errors.push(label + ': isEventCapture must be 0 or 1');
    }
    if (ids.has(c.containerID)) errors.push(label + ': duplicate containerID');
    ids.add(c.containerID);
    if (c.zOrderIndex === undefined) zMissing = true;
    else {
      zSeen = true;
      if (zValues.has(c.zOrderIndex)) errors.push(label + ': duplicate zOrderIndex');
      zValues.add(c.zOrderIndex);
    }
  }
  if (captures !== 1) errors.push('page: exactly one container must capture events, got ' + captures);
  if (zSeen && zMissing) errors.push('page: zOrderIndex is all-or-nothing per page');

  texts.forEach((t, i) => {
    const label = 'text[' + i + ']';
    if (typeof t.content !== 'string') {
      errors.push(label + ': content must be a string');
    } else if (t.content.length > TEXT_CREATE_MAX) {
      errors.push(label + ': content exceeds ' + TEXT_CREATE_MAX + ' chars');
    }
    if (t.textColor !== undefined && (t.textColor < 0 || t.textColor > MAX_TEXT_BRIGHTNESS)) {
      errors.push(label + ': textColor out of range 0-' + MAX_TEXT_BRIGHTNESS);
    }
  });

  lists.forEach((l, i) => {
    const label = 'list[' + i + ']';
    const items = (l.itemContainer && l.itemContainer.itemName) || [];
    if (items.length > LIST_ITEM_MAX) {
      errors.push(label + ': more than ' + LIST_ITEM_MAX + ' items');
    }
    items.forEach((name, j) => {
      if (String(name).length > LIST_ITEM_CHARS) {
        errors.push(label + ': item ' + j + ' exceeds ' + LIST_ITEM_CHARS + ' chars');
      }
    });
    if (l.itemContainer && typeof l.itemContainer.itemCount === 'number' && l.itemContainer.itemCount !== items.length) {
      errors.push(label + ': itemCount ' + l.itemContainer.itemCount + ' != itemName length ' + items.length);
    }
  });

  images.forEach((im, i) => {
    const label = 'image[' + i + ']';
    if (im.width < 20 || im.width > 288) errors.push(label + ': width must be 20-288');
    if (im.height < 20 || im.height > 144) errors.push(label + ': height must be 20-144');
  });

  if (spec.menuObject !== undefined) {
    const items = (spec.menuObject && spec.menuObject.menuItems) || [];
    if (items.length > MENU_ITEM_MAX) {
      errors.push('menu: more than ' + MENU_ITEM_MAX + ' items');
    }
    const menuIds = new Set();
    items.forEach((m, i) => {
      if (typeof m.itemID !== 'number' || !Number.isInteger(m.itemID) || m.itemID <= 0 || m.itemID > 4294967295) {
        errors.push('menu: item ' + i + ' has invalid itemID');
      }
      if (menuIds.has(m.itemID)) errors.push('menu: duplicate itemID ' + m.itemID);
      menuIds.add(m.itemID);
      if (utf8Len(m.itemName || '') > MENU_NAME_BYTES) {
        errors.push('menu: item ' + i + ' name exceeds ' + MENU_NAME_BYTES + ' bytes');
      }
    });
  }

  return errors;
}
