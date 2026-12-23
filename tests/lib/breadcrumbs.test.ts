/**
 * Unit tests for the visible breadcrumb helpers.
 *
 * Run via: `npm run test:unit`
 *
 * The trail feeds every blog page's navigation, so these pin the contract the
 * pages rely on: Home first, no empty crumb for a null WordPress title, and the
 * current page never linked to itself.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildBreadcrumbTrail,
  truncateBreadcrumbLabel,
} from "../../lib/breadcrumbs";

test("buildBreadcrumbTrail always starts at a linked Home", () => {
  const trail = buildBreadcrumbTrail([{ name: "Technology" }]);
  assert.deepEqual(trail[0], { name: "Home", href: "/" });
});

test("buildBreadcrumbTrail drops empty names and normalizes whitespace", () => {
  const trail = buildBreadcrumbTrail([
    { name: "  Tags  ", href: "/tag" },
    { name: "   " },
    { name: "" },
    { name: "C  Sharp" },
  ]);
  assert.deepEqual(trail, [
    { name: "Home", href: "/" },
    { name: "Tags", href: "/tag" },
    { name: "C Sharp" },
  ]);
});

test("buildBreadcrumbTrail does not link the current (last) crumb", () => {
  const trail = buildBreadcrumbTrail([
    { name: "Authors", href: "/authors" },
    { name: "Ada Lovelace", href: "/authors/ada-lovelace" },
  ]);
  assert.equal(trail[trail.length - 1].name, "Ada Lovelace");
  assert.equal(trail[trail.length - 1].href, undefined);
  assert.equal(trail[1].href, "/authors");
});

test("buildBreadcrumbTrail returns only Home when given nothing", () => {
  assert.deepEqual(buildBreadcrumbTrail(), [{ name: "Home", href: "/" }]);
});

test("truncateBreadcrumbLabel leaves short labels untouched", () => {
  assert.equal(truncateBreadcrumbLabel("API testing with Keploy"), "API testing with Keploy");
  assert.equal(truncateBreadcrumbLabel("  spaced   out  "), "spaced out");
  assert.equal(truncateBreadcrumbLabel(""), "");
});

test("truncateBreadcrumbLabel shortens long labels in the middle", () => {
  const label = "Writing reliable integration tests for gRPC services in Go";
  const truncated = truncateBreadcrumbLabel(label, 24);

  assert.ok(truncated.length <= 24, `expected <= 24 chars, got ${truncated.length}`);
  assert.ok(truncated.includes("…"));
  assert.ok(truncated.startsWith("Writing"));
  assert.ok(truncated.endsWith("in Go"));
});

test("truncateBreadcrumbLabel never exceeds the budget for edge sizes", () => {
  const label = "A very long technical post title that should be capped";
  for (const max of [2, 5, 10, 20, 64]) {
    const result = truncateBreadcrumbLabel(label, max);
    assert.ok(result.length <= Math.max(max, 1), `${max}: got ${result.length}`);
  }
});
