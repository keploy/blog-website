import Link from "next/link";
import { ChevronRight } from "lucide-react";
import {
  BreadcrumbItem,
  buildBreadcrumbTrail,
  truncateBreadcrumbLabel,
} from "../lib/breadcrumbs";

type BreadcrumbsProps = {
  items: BreadcrumbItem[];
  className?: string;
  /** Character budget before a crumb label is shortened in the middle. */
  maxLabelLength?: number;
};

/**
 * Visible counterpart to the BreadcrumbList JSON-LD already emitted by each
 * page. Renders nothing for a single crumb (a lone "Home" is a no-op).
 */
export default function Breadcrumbs({
  items,
  className = "",
  maxLabelLength = 64,
}: BreadcrumbsProps) {
  const trail = buildBreadcrumbTrail(items);
  if (trail.length < 2) return null;

  return (
    <nav
      aria-label="Breadcrumb"
      data-testid="breadcrumbs"
      className={className}
    >
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-gray-500 sm:text-sm">
        {trail.map((item, index) => {
          const isLast = index === trail.length - 1;

          return (
            <li
              key={`${item.name}-${index}`}
              className="inline-flex min-w-0 items-center gap-x-1.5"
            >
              {index > 0 && (
                <ChevronRight
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-gray-400"
                />
              )}
              {isLast ? (
                <span
                  aria-current="page"
                  title={item.name}
                  className="max-w-[14rem] truncate font-medium text-gray-700 sm:max-w-xs md:max-w-md lg:max-w-xl"
                >
                  {/* Middle-truncated visually; the full title stays the accessible name. */}
                  <span aria-hidden="true">
                    {truncateBreadcrumbLabel(item.name, maxLabelLength)}
                  </span>
                  <span className="sr-only">{item.name}</span>
                </span>
              ) : (
                <Link
                  href={item.href || "/"}
                  className="whitespace-nowrap rounded transition-colors hover:text-orange-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-2"
                >
                  {item.name}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
