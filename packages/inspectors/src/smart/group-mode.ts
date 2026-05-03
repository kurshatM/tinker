// group-mode — heuristic that expands the hover target from the immediate
// element under the cursor to its surrounding "card" ancestor when one
// exists. The wireframes show the magenta border encapsulating whole game
// cards (chess board + title bar) instead of just the chess board: this
// module produces that effect.

/** Minimum padding (px) on each opposing side for an ancestor to be card-like. */
const GROUP_MIN_PADDING = 12;
/** Maximum number of ancestors to climb before giving up. */
const GROUP_MAX_HOPS = 4;
/** Ancestor area must be at least this multiple of the original element's area. */
const GROUP_MIN_AREA_RATIO = 1.4;

/**
 * Resolve the "group" target for a hovered element. Climbs at most
 * `GROUP_MAX_HOPS` ancestors looking for one that is card-like (sufficient
 * padding, visible background, meaningfully larger than the start element).
 * If none is found, returns the element itself.
 *
 * @param el The element directly under the cursor.
 * @returns Either an enclosing card-like ancestor or `el` unchanged.
 */
export function groupAncestor(el: Element): Element {
  const startRect = el.getBoundingClientRect();
  const startArea = startRect.width * startRect.height;
  if (startArea === 0) return el;

  let cur: Element | null = el.parentElement;
  let hops = 0;
  while (cur && hops < GROUP_MAX_HOPS) {
    if (isCardLike(cur, startArea)) return cur;
    cur = cur.parentElement;
    hops++;
  }
  return el;
}

function isCardLike(el: Element, originalArea: number): boolean {
  const rect = el.getBoundingClientRect();
  const area = rect.width * rect.height;
  if (area < originalArea * GROUP_MIN_AREA_RATIO) return false;

  const style = getComputedStyle(el);
  const horizontalPadding = Math.min(parsePx(style.paddingLeft), parsePx(style.paddingRight));
  const verticalPadding = Math.min(parsePx(style.paddingTop), parsePx(style.paddingBottom));
  if (horizontalPadding < GROUP_MIN_PADDING) return false;
  if (verticalPadding < GROUP_MIN_PADDING) return false;
  return hasVisibleBackground(style);
}

function parsePx(value: string): number {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

function hasVisibleBackground(style: CSSStyleDeclaration): boolean {
  if (style.backgroundImage && style.backgroundImage !== "none") return true;
  const bg = style.backgroundColor;
  if (!bg || bg === "transparent") return false;
  const match = bg.match(/^rgba?\(([^)]+)\)$/i);
  const channelGroup = match?.[1];
  if (!channelGroup) return true;
  const parts = channelGroup.split(",").map((part) => Number.parseFloat(part.trim()));
  if (parts.length === 4 && parts[3] === 0) return false;
  return true;
}
