export interface VideoSplitState {
  /** Top-level <h2>s seen so far. */
  seen: number;
  /** Container elements still open at the end of the HTML scanned so far, outermost first. */
  stack: string[];
}

const CONTAINER_TAGS =
  "div|section|article|aside|main|header|footer|nav|details|blockquote|figure|table|ul|ol|li|dl|dd|dt|center|form";
const TAG_REGEX = new RegExp(`<(\\/?)(${CONTAINER_TAGS}|h2)(?=[\\s>/])[^>]*>`, "gi");
// Opening one of these closes an open sibling, as the HTML parser does for omitted end tags.
const IMPLIED_CLOSE: Record<string, string[]> = { li: ["li"], dd: ["dd", "dt"], dt: ["dd", "dt"] };

const nonGlobal = (re: RegExp) => new RegExp(re.source, re.flags.replace("g", ""));

/**
 * Where the post video goes: right before the second top-level <h2>, after the
 * intro section and out of the first screen. PostBody renders the HTML in chunks
 * (split at <pre> blocks), so `state` carries the <h2> count and the open-container
 * stack across chunks. Only an <h2> with no open container counts, so the split
 * never cuts an element open. `anchors` are the pending promo/gated-report
 * regexes: a split that would leave an anchor matching in neither half is passed over.
 */
export function findVideoSplit(
  html: string,
  state: VideoSplitState,
  anchors: RegExp[] = []
): VideoSplitState & { index: number | null } {
  let seen = state.seen;
  const stack = [...state.stack];
  // Blank out comments, scripts and styles (same length, so indexes still point into `html`).
  const scannable = html.replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/gi, (c) => " ".repeat(c.length));
  const pending = anchors.map(nonGlobal).filter((re) => re.test(html));
  const keepsAnchors = (at: number) => {
    const before = html.slice(0, at);
    const after = html.slice(at);
    return pending.every((re) => re.test(before) || re.test(after));
  };
  const tagRegex = new RegExp(TAG_REGEX);
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(scannable))) {
    const [, closing, rawTag] = match;
    const tag = rawTag.toLowerCase();
    if (tag !== "h2") {
      if (closing) {
        const open = stack.lastIndexOf(tag);
        if (open !== -1) stack.length = open;
      } else {
        if (IMPLIED_CLOSE[tag]?.includes(stack[stack.length - 1])) stack.pop();
        stack.push(tag);
      }
      continue;
    }
    if (closing || stack.length > 0) continue;
    seen++;
    if (seen >= 2 && keepsAnchors(match.index)) {
      return { index: match.index, seen, stack };
    }
  }
  return { index: null, seen, stack };
}
