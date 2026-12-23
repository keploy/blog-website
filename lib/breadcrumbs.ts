export type BreadcrumbItem = {
  name: string;
  href?: string;
};

/**
 * Builds the visible breadcrumb trail for a page.
 *
 * Home is always the first crumb, empty labels are dropped (a WordPress post
 * with a null title must not render an empty crumb), and the final crumb loses
 * its link because it is the page currently being viewed.
 */
export const buildBreadcrumbTrail = (items: BreadcrumbItem[] = []): BreadcrumbItem[] => {
  const trail: BreadcrumbItem[] = [{ name: "Home", href: "/" }];

  for (const item of items) {
    const name = (item?.name || "").replace(/\s+/g, " ").trim();
    if (!name) continue;
    trail.push({ name, ...(item.href ? { href: item.href } : {}) });
  }

  if (trail.length > 1) {
    trail[trail.length - 1] = { name: trail[trail.length - 1].name };
  }

  return trail;
};

/**
 * Shortens a long label in the middle rather than at the end, so the tail of a
 * technical post title (the version, the error, the tool name) stays readable.
 * The full label is still exposed via the `title` attribute and accessible name
 * on the rendered crumb.
 */
export const truncateBreadcrumbLabel = (label: string, maxLength = 64): string => {
  const clean = (label || "").replace(/\s+/g, " ").trim();
  if (maxLength <= 1 || clean.length <= maxLength) return clean;

  const available = maxLength - 1; // room for the ellipsis
  const headLength = Math.ceil(available * 0.65);
  const tailLength = available - headLength;
  const head = clean.slice(0, headLength).trimEnd();
  const tail = tailLength > 0 ? clean.slice(-tailLength).trimStart() : "";

  return `${head}…${tail}`;
};
