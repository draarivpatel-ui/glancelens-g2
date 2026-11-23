// gestures.js - Even Hub event normalization.
// Mirrors the routing rules in the official docs: taps, double taps and
// lifecycle events arrive on sysEvent; scroll gestures arrive on the
// capturing container (textEvent or listEvent); contextual menu picks
// arrive as menuItemClickEvent; long press pairs arrive on sysEvent.
// CLICK_EVENT is protobuf zero, so a missing eventType inside an
// envelope means click. Resolving that default must happen inside the
// envelope check, never on the outer object.

export const OS_EVENT = {
  CLICK: 0,
  SCROLL_TOP: 1,
  SCROLL_BOTTOM: 2,
  DOUBLE_CLICK: 3,
  FOREGROUND_ENTER: 4,
  FOREGROUND_EXIT: 5,
  ABNORMAL_EXIT: 6,
  SYSTEM_EXIT: 7,
  IMU_DATA: 8,
  LONG_PRESS: 9,
  LONG_PRESS_RELEASE: 10,
};

export const SOURCE = {
  NONE: 0,
  GLASSES_R: 1,
  RING: 2,
  GLASSES_L: 3,
};

export const SOURCE_NAME = {
  0: 'none',
  1: 'glasses-r',
  2: 'ring',
  3: 'glasses-l',
};

function envelopeType(env) {
  if (!env) return null;
  return env.eventType === undefined ? OS_EVENT.CLICK : env.eventType;
}

function sourceName(env) {
  if (!env || env.eventSource === undefined) return 'none';
  return SOURCE_NAME[env.eventSource] || 'unknown';
}

// Maps one raw EvenHubEvent to a normalized gesture record.
// gesture: tap | double | scroll-up | scroll-down | long-press |
//          long-release | menu | exit | imu | unknown
export function classifyEvent(event) {
  if (!event || typeof event !== 'object') return { gesture: 'unknown' };

  if (event.menuItemClickEvent) {
    return {
      gesture: 'menu',
      itemID: event.menuItemClickEvent.itemID,
    };
  }

  if (event.sysEvent) {
    const t = envelopeType(event.sysEvent);
    const src = sourceName(event.sysEvent);
    if (t === OS_EVENT.DOUBLE_CLICK) return { gesture: 'double', source: src };
    if (t === OS_EVENT.CLICK) return { gesture: 'tap', source: src };
    if (t === OS_EVENT.LONG_PRESS) return { gesture: 'long-press', source: src };
    if (t === OS_EVENT.LONG_PRESS_RELEASE) return { gesture: 'long-release', source: src };
    if (t === OS_EVENT.SYSTEM_EXIT || t === OS_EVENT.ABNORMAL_EXIT || t === OS_EVENT.FOREGROUND_EXIT) {
      return { gesture: 'exit', source: src };
    }
    if (t === OS_EVENT.IMU_DATA) return { gesture: 'imu', source: src };
    if (t === OS_EVENT.SCROLL_TOP) return { gesture: 'scroll-up', source: src };
    if (t === OS_EVENT.SCROLL_BOTTOM) return { gesture: 'scroll-down', source: src };
    return { gesture: 'unknown', source: src };
  }

  if (event.textEvent) {
    const t = envelopeType(event.textEvent);
    if (t === OS_EVENT.SCROLL_TOP) return { gesture: 'scroll-up', source: 'text' };
    if (t === OS_EVENT.SCROLL_BOTTOM) return { gesture: 'scroll-down', source: 'text' };
    if (t === OS_EVENT.DOUBLE_CLICK) return { gesture: 'double', source: 'text' };
    if (t === OS_EVENT.CLICK) return { gesture: 'tap', source: 'text' };
    return { gesture: 'unknown', source: 'text' };
  }

  if (event.listEvent) {
    const t = envelopeType(event.listEvent);
    const base = { source: 'list', index: event.listEvent.currentSelectItemIndex };
    if (t === OS_EVENT.SCROLL_TOP) return { ...base, gesture: 'scroll-up' };
    if (t === OS_EVENT.SCROLL_BOTTOM) return { ...base, gesture: 'scroll-down' };
    if (t === OS_EVENT.DOUBLE_CLICK) return { ...base, gesture: 'double' };
    if (t === OS_EVENT.CLICK) return { ...base, gesture: 'tap' };
    return { ...base, gesture: 'unknown' };
  }

  return { gesture: 'unknown' };
}

// Keyboard mapping for the Even Hub simulator window and the companion
// gesture pad. Returns a gesture record or null for unmapped keys.
export function gestureFromKey(key) {
  if (key === 'ArrowUp' || key === 'w' || key === 'W') return { gesture: 'scroll-up', source: 'key' };
  if (key === 'ArrowDown' || key === 's' || key === 'S') return { gesture: 'scroll-down', source: 'key' };
  if (key === 'Enter' || key === ' ') return { gesture: 'tap', source: 'key' };
  if (key === 'd' || key === 'D') return { gesture: 'double', source: 'key' };
  if (key === 'h' || key === 'H') return { gesture: 'long-release', source: 'key' };
  if (key === 'p' || key === 'P') return { gesture: 'long-press', source: 'key' };
  const n = parseInt(key, 10);
  if (Number.isInteger(n) && n >= 1 && n <= 9) return { gesture: 'menu', itemID: n };
  return null;
}
