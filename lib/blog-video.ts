/**
 * Where the post video goes: right before the second top-level <h2>, after the
 * intro section and out of the first screen. PostBody renders the HTML in chunks
 * (split at <pre> blocks), so `seen` carries the <h2> count across chunks.
 * An <h2> inside an unclosed <div> is skipped so the split never cuts a block open.
 */
export function findVideoSplit(html: string, seen: number): { index: number | null; seen: number } {
  const h2Regex = /<h2[\s>]/gi;
  let match: RegExpExecArray | null;
  while ((match = h2Regex.exec(html))) {
    seen++;
    const before = html.slice(0, match.index);
    const isTopLevel = (before.match(/<div\b/gi) || []).length === (before.match(/<\/div>/gi) || []).length;
    if (seen >= 2 && isTopLevel) return { index: match.index, seen };
  }
  return { index: null, seen };
}
