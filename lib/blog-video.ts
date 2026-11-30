export interface VideoSplitState {
  /** Top-level <h2>s seen so far. */
  seen: number;
  /** How many container elements are open at the end of the HTML scanned so far. */
  depth: number;
}

const CONTAINER_TAGS = "div|section|article|aside|main|header|footer|nav|details|blockquote|figure|table|ul|ol|li|form";
const TAG_REGEX = new RegExp(`<(\\/?)(${CONTAINER_TAGS}|h2)(?=[\\s>/])[^>]*>`, "gi");

/**
 * Where the post video goes: right before the second top-level <h2>, after the
 * intro section and out of the first screen. PostBody renders the HTML in chunks
 * (split at <pre> blocks), so `state` carries the <h2> count and open-container
 * depth across chunks. Only an <h2> with no open container counts, so the split
 * never cuts an element open.
 */
export function findVideoSplit(html: string, state: VideoSplitState): VideoSplitState & { index: number | null } {
  let { seen, depth } = state;
  const tagRegex = new RegExp(TAG_REGEX);
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(html))) {
    const [, closing, tag] = match;
    if (tag.toLowerCase() !== "h2") {
      depth = Math.max(0, depth + (closing ? -1 : 1));
      continue;
    }
    if (closing || depth > 0) continue;
    seen++;
    if (seen >= 2) return { index: match.index, seen, depth };
  }
  return { index: null, seen, depth };
}
