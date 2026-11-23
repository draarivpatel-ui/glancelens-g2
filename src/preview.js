// preview.js - paints an Even Hub page spec into a 576x288 preview
// element, mirroring container geometry, z-order, borders and the
// 0-4 text brightness scale in monochrome green.

// Discrete emerald steps for textColor 0..4: the glasses show a few fixed
// brightness levels, not a smooth opacity ramp, so the preview does too.
export const HUD_LEVELS = ['#0b3d24', '#1f8a52', '#2fbf73', '#19e383', '#00ff88'];

// Border color 0..15 mapped between the dimmest and brightest emerald.
function borderRgb(level) {
  const t = Math.max(0, Math.min(15, level)) / 15;
  const lo = [11, 61, 36];
  const hi = [0, 255, 136];
  const c = lo.map((v, i) => Math.round(v + (hi[i] - v) * t));
  return 'rgb(' + c.join(', ') + ')';
}

export function paintPreview(root, spec, opts = {}) {
  if (!root) return;
  root.innerHTML = '';
  const fontSize = opts.fontSize || 15;

  function box(c, kind) {
    const d = document.createElement('div');
    d.className = 'g2c g2c-' + kind;
    d.style.left = c.xPosition + 'px';
    d.style.top = c.yPosition + 'px';
    d.style.width = c.width + 'px';
    d.style.height = c.height + 'px';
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
      row.textContent = name;
      wrap.appendChild(row);
    });
    d.appendChild(wrap);
    root.appendChild(d);
  });
}
