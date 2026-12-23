/**
 * Unit tests for the author-profile normaliser used by the card hover popup.
 *
 * Run via: `npm run test:unit`
 *
 * The WordPress author box (PublishPress Multiple Authors) is the only reliable
 * bio source for a display author: the native WP `author` is often the system
 * account that published the post, not the `ppmaAuthorName` shown on the card.
 * These tests pin the mapping from one GraphQL post node to the popup payload.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAuthorProfile } from "../../lib/author-profile";

const authorBox = (bio: string) =>
  `<div class="pp-author-boxes-avatar"><img src="https://img/a.png"/></div>` +
  `<p class="pp-author-boxes-description">${bio}</p>`;

test("buildAuthorProfile: pulls bio and avatar from the author box", () => {
  const profile = buildAuthorProfile("Jane Doe", {
    ppmaAuthorName: "Jane Doe",
    content: authorBox("Staff engineer. Writes about API testing."),
  });

  assert.equal(profile.name, "Jane Doe");
  assert.equal(profile.avatarUrl, "https://img/a.png");
  assert.equal(profile.bio, "Staff engineer. Writes about API testing.");
});

test("buildAuthorProfile: prefers ppmaAuthorImage over the author-box avatar", () => {
  const profile = buildAuthorProfile("Jane Doe", {
    ppmaAuthorName: "Jane Doe",
    ppmaAuthorImage: "https://img/ppma.jpg",
    content: authorBox("Bio."),
  });

  assert.equal(profile.avatarUrl, "https://img/ppma.jpg");
});

test("buildAuthorProfile: strips inline markup and decodes entities in the bio", () => {
  const profile = buildAuthorProfile("Jane Doe", {
    content: authorBox(
      'Engineer at <a href="https://keploy.io">Keploy</a> &amp; writer &#8212; APIs.',
    ),
  });

  assert.equal(profile.bio, "Engineer at Keploy & writer — APIs.");
});

test("buildAuthorProfile: falls back to the card author name", () => {
  const profile = buildAuthorProfile("Jane Doe", {
    ppmaAuthorName: "",
    content: authorBox("Bio."),
  });

  assert.equal(profile.name, "Jane Doe");
});

test("buildAuthorProfile: missing node -> name only", () => {
  assert.deepEqual(buildAuthorProfile("Jane Doe", null), {
    name: "Jane Doe",
    avatarUrl: "",
    bio: "",
  });
});
