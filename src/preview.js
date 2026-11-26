// preview.js - paints an Even Hub page spec into a 576x288 preview
// element, mirroring container geometry, z-order, borders and the
// 0-4 text brightness scale in monochrome green.

// Discrete emerald steps for textColor 0..4: the glasses show a few fixed
// brightness levels, not a smooth opacity ramp, so the preview does too.
export const HUD_LEVELS = ['#0b3d24', '#28aa66', '#45d085', '#19e383', '#00ff88'];

// Preview type metrics in G2 pixels. js/budget.js wraps text against a
// 560 px line using roughly 11 to 14 px per glyph, which matches a 20 px
// proportional face. Painting at that size means a line that fills the
// wrap budget also fills the preview, instead of stopping two thirds in.
export const HUD_FONT_PX = 20;
export const HUD_LINE_PX = 32;
export const HUD_LIST_ROW_PX = 40;

// Border color 0..15 mapped between the dimmest and brightest emerald.
export function borderRgb(level) {
  const t = Math.max(0, Math.min(15, Number(level) || 0)) / 15;
  const lo = [11, 61, 36];
  const hi = [0, 255, 136];
  const c = lo.map((v, i) => Math.round(v + (hi[i] - v) * t));
  return 'rgb(' + c.join(', ') + ')';
}

// Usable text height inside a container after padding and border.
export function innerHeight(c) {
  const pad = Number(c.paddingLength) || 0;
  const border = Number(c.borderWidth) || 0;
  return Math.max(0, (Number(c.height) || 0) - 2 * pad - 2 * border);
}

// Line height for a text container. A container too short for two rows
// is a single-row strip (the HUD header), so its one line is centred in
// the space it has rather than spilling under the body.
export function lineHeightFor(c, lineHeight = HUD_LINE_PX) {
  const inner = innerHeight(c);
  if (inner > 0 && inner < 2 * lineHeight) return Math.min(lineHeight, inner);
  return lineHeight;
}

export function paintPreview(root, spec, opts = {}) {
  if (!root) return;
  root.replaceChildren();
  const fontSize = opts.fontSize || HUD_FONT_PX;
  const lineHeight = opts.lineHeight || HUD_LINE_PX;

  function box(c, kind) {
    const d = document.createElement('div');
    d.className = 'g2c g2c-' + kind;
    d.style.left = c.xPosition + 'px';
    d.style.top = c.yPosition + 'px';
    d.style.width = c.width + 'px';
    d.style.height = c.height + 'px';
    if (c.containerName) d.dataset.name = c.containerName;
    if (c.zOrderIndex !== undefined) d.style.zIndex = String(c.zOrderIndex);
    if (c.borderWidth) {
      const level = c.borderColor === undefined ? 8 : c.borderColor;
      d.style.border = c.borderWidth + 'px solid ' + borderRgb(level);
      d.style.borderRadius = (c.borderRadius || 0) + 'px';
    }
    if (c.paddingLength) d.style.padding = c.paddingLength + 'px';
    if (c.isEventCapture === 1) d.dataset.capture = '1';
    return d;
  }

  (spec.imageObjects || []).forEach((c) => {
    const d = box(c, 'image');
    d.textContent = 'image ' + c.width + 'x' + c.height;
    root.appendChild(d);
  });

  (spec.textObjects || []).forEach((c) => {
    const d = box(c, 'text');
    const pre = document.createElement('pre');
    pre.textContent = c.content || '';
    const bright = c.textColor === undefined ? 4 : Math.max(0, Math.min(4, c.textColor));
    pre.style.color = HUD_LEVELS[bright];
    pre.dataset.level = String(bright);
    pre.style.fontSize = fontSize + 'px';
    pre.style.lineHeight = lineHeightFor(c, lineHeight) + 'px';
    d.appendChild(pre);
    root.appendChild(d);
  });

  (spec.listObjects || []).forEach((c) => {
    const d = box(c, 'list');
    const items = (c.itemContainer && c.itemContainer.itemName) || [];
    const wrap = document.createElement('div');
    wrap.className = 'g2list';
    items.forEach((name, i) => {
      const row = document.createElement('div');
      row.className = 'g2li' + (i === 0 ? ' sel' : '');
      row.style.fontSize = fontSize + 'px';
      row.style.lineHeight = HUD_LIST_ROW_PX + 'px';
      row.textContent = name;
      wrap.appendChild(row);
    });
    d.appendChild(wrap);
    root.appendChild(d);
  });
}
