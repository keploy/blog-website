export interface VideoSplitState {
  /** Top-level <h2>s seen so far. */
  seen: number;
  /** How many container elements are open at the end of the HTML scanned so far. */
  depth: number;
}

const CONTAINER_TAGS =
  "div|section|article|aside|main|header|footer|nav|details|blockquote|figure|table|ul|ol|li|dl|dd|dt|center|form";
const TAG_REGEX = new RegExp(`<(\\/?)(${CONTAINER_TAGS}|h2)(?=[\\s>/])[^>]*>`, "gi");

/**
 * Where the post video goes: right before the second top-level <h2>, after the
 * intro section and out of the first screen. PostBody renders the HTML in chunks
 * (split at <pre> blocks), so `state` carries the <h2> count and open-container
 * depth across chunks. Only an <h2> with no open container counts, so the split
 * never cuts an element open. `anchors` are the pending promo/gated-report
 * regexes: an <h2> inside one of their matches is passed over so the split can't
 * break an anchor in two.
 */
export function findVideoSplit(
  html: string,
  state: VideoSplitState,
  anchors: RegExp[] = []
): VideoSplitState & { index: number | null } {
  let { seen, depth } = state;
  // Blank out comments, scripts and styles (same length, so indexes still point into `html`).
  const scannable = html.replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/gi, (c) => " ".repeat(c.length));
  const anchorSpans = anchors
    .map((re) => new RegExp(re.source, re.flags.replace("g", "")).exec(html))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => [m.index, m.index + m[0].length]);
  const tagRegex = new RegExp(TAG_REGEX);
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(scannable))) {
    const [tagText, closing, tag] = match;
    if (tag.toLowerCase() !== "h2") {
      if (!tagText.endsWith("/>")) depth = Math.max(0, depth + (closing ? -1 : 1));
      continue;
    }
    if (closing || depth > 0) continue;
    seen++;
    const at = match.index;
    if (seen >= 2 && !anchorSpans.some(([start, end]) => start < at && at < end)) {
      return { index: at, seen, depth };
    }
  }
  return { index: null, seen, depth };
}
