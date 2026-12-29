import Head from "next/head";
import Layout from "../../components/layout";
import Header from "../../components/header";
import Container from "../../components/container";
import {
  getPostAuthors,
  getPostsBySlugs,
  getContent,
  getPostsByAuthorName,
} from "../../lib/api";
import { GetStaticPaths, GetStaticProps } from "next";
import PostByAuthorMapping from "../../components/postByAuthorMapping";
import { HOME_OG_IMAGE_URL } from "../../lib/constants";
import { sanitizeAuthorSlug } from "../../utils/sanitizeAuthorSlug";
import { bylineNameForSlug } from "../../utils/authorByline";
import {
  getBreadcrumbListSchema,
  getItemListSchema,
  getPersonSchema,
  getProfilePageSchema,
  SITE_URL,
} from "../../lib/structured-data";
import { extractAuthorBox } from "../../lib/author-box";
import { REVALIDATE_CONTENT, REVALIDATE_ERROR, REVALIDATE_NOT_FOUND } from "../../lib/isr";
import { normalizeContentLinks, withFinalPostUrls } from "../../lib/normalize-content-links";

export default function AuthorPage({ preview, filteredPosts, content, authorName }) {
  if (!filteredPosts || filteredPosts.length === 0) {
    return (
      <div>
        <p>No posts found for this author.</p>
      </div>
    );
  }

  const authorSlug = sanitizeAuthorSlug(authorName);
  const authorUrl = `${SITE_URL}/authors/${authorSlug}`;
  const pageTitle = `${authorName} — Keploy Blog Author`;
  const pageDescription = `Read all articles by ${authorName} on the Keploy blog — covering software testing, API development, automation, and engineering best practices.`;

  // Person JSON-LD for E-E-A-T author credibility (LIVE-11). AI models use
  // Person.url + sameAs to resolve author identity and weight the authority of
  // the pages they cite. The node shape (incl. the worksFor Organization
  // reference) is built by getPersonSchema in lib/structured-data.ts so it stays
  // consistent with every other JSON-LD payload.
  const authorMeta = extractAuthorBox(content);
  const authoredItems = filteredPosts.map(({ node }) => ({
    url: `${SITE_URL}/${node?.categories?.edges?.[0]?.node?.name === "community" ? "community" : "technology"}/${node.slug}`,
    name: node.title,
  }));

  // Person + ProfilePage schema is built centrally in lib/structured-data.ts so
  // the author's `#person` @id, worksFor affiliation, and node shape stay in sync
  // with the per-post author node that references it. The author's posts are
  // modeled as an ItemList so AI engines see the body of work.
  const personNode = getPersonSchema({
    name: authorName,
    url: authorUrl,
    image: authorMeta.avatarUrl,
    sameAs: authorMeta.linkedIn ? [authorMeta.linkedIn] : undefined,
    description: authorMeta.bio,
  });
  const profilePageSchema = getProfilePageSchema(personNode, authorUrl);
  const authoredWorksSchema = getItemListSchema(authoredItems, `Posts by ${authorName}`);

  return (
    <div className="bg-accent-1">
      {/*
        LIVE-11 fix. Previously the <title> tag was absent from author
        pages because components/meta.tsx does not emit a <title>, and
        this page never added one locally. Authors pages returned 200
        with empty <title></title>, which kills CTR and AI extraction
        signal.
      */}
      <Head>
        <title>{pageTitle}</title>
      </Head>
      <Layout
        preview={preview}
        featuredImage={HOME_OG_IMAGE_URL}
        Title={pageTitle}
        Description={pageDescription}
        structuredData={[
          getBreadcrumbListSchema([
            { name: "Home", url: SITE_URL },
            { name: "Authors", url: `${SITE_URL}/authors` },
            { name: authorName, url: authorUrl },
          ]),
          profilePageSchema,
          ...(authoredWorksSchema ? [authoredWorksSchema] : []),
        ]}
        canonicalUrl={authorUrl}
      >
        {/* Fonts self-hosted via next/font in _app.tsx */}
        <Header />
        <Container>
          <PostByAuthorMapping filteredPosts={filteredPosts} Content={content} authorName={authorName} />
        </Container>
      </Layout>
    </div>
  );
}
export const getStaticPaths: GetStaticPaths = async ({ }) => {
  try {
    const postAuthors = await getPostAuthors();
    const uniqueNames = new Set<string>();

    postAuthors.forEach((node) => {
      const authorName = node?.ppmaAuthorName;
      if (typeof authorName === "string" && authorName.trim().length > 0) {
        uniqueNames.add(authorName);
      }
    });

    const paths = Array.from(uniqueNames).map((name) => `/authors/${sanitizeAuthorSlug(name)}`);

    return {
      paths,
      fallback: "blocking",
    };
  } catch (error) {
    console.error("authors/[slug] getStaticPaths error:", error);
    return {
      paths: [],
      fallback: "blocking",
    };
  }
};

export const getStaticProps: GetStaticProps = async ({
  preview = false,
  params,
}) => {
  const slugParam = params?.slug;

  if (typeof slugParam !== "string" || slugParam.trim().length === 0) {
    return {
      notFound: true,
      revalidate: REVALIDATE_NOT_FOUND,
    };
  }

  const normalizedSlug = slugParam.toLowerCase();
  const slugWords = normalizedSlug.split(/[-_\s]+/).filter(Boolean);
  const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
  const titleCaseName = slugWords.map(capitalise).join(" ");
  const spacedLower = slugWords.join(" ");
  const hyphenLower = slugWords.join("-");
  const titleHyphen = slugWords.map(capitalise).join("-");

  const candidateAuthorNames = new Set<string>();
  candidateAuthorNames.add(slugParam);
  candidateAuthorNames.add(normalizedSlug);
  if (spacedLower) candidateAuthorNames.add(spacedLower);
  if (hyphenLower) candidateAuthorNames.add(hyphenLower);
  if (titleCaseName) candidateAuthorNames.add(titleCaseName);
  if (titleHyphen) candidateAuthorNames.add(titleHyphen);
  if (slugWords.length) {
    candidateAuthorNames.add(capitalise(slugWords[0]));
    candidateAuthorNames.add(slugWords[0]);
  }

  let filteredPosts = [];
  const wanted = sanitizeAuthorSlug(slugParam);

  // fetchAPI throws on GraphQL errors and on network failure, and every WP call
  // below is individually caught — which makes "WordPress is down" look
  // identical to "this author has no posts". They must not share a TTL: a
  // genuine 404 should stick, but an outage must self-heal in a minute rather
  // than pinning a real author page as a 404 for a day.
  let wordpressFailed = false;

  // Author URLs are built from the post byline (ppmaAuthorName), so match on
  // that first. WordPress's authorName filter only knows the account that
  // published the post, which is often not the credited writer.
  try {
    const slugs = (await getPostAuthors())
      .filter(({ ppmaAuthorName }) => bylineNameForSlug(ppmaAuthorName, wanted))
      .map(({ slug }) => slug);
    if (slugs.length) filteredPosts = (await getPostsBySlugs(slugs)).edges;
  } catch (error) {
    wordpressFailed = true;
    console.error("authors/[slug] byline lookup failed:", error);
  }

  // The account lookup below returns at most 10 posts and can mix bylines, so
  // it only runs when the byline list loaded and had nothing. After a failed
  // load the page 404s on the short error TTL and retries.
  if (!filteredPosts.length && !wordpressFailed) {
    for (const candidate of Array.from(candidateAuthorNames)) {
      if (!candidate) continue;
      try {
        const postsResponse = await getPostsByAuthorName(candidate);
        const edges = postsResponse?.edges || [];
        if (edges.length > 0) {
          filteredPosts = edges;
          break;
        }
      } catch (error) {
        wordpressFailed = true;
        console.error(`authors/[slug] failed to fetch posts for candidate "${candidate}":`, error);
      }
    }
  }

  filteredPosts = withFinalPostUrls(filteredPosts);

  // Return a proper 404 instead of rendering a page with empty content (soft 404)
  if (!filteredPosts.length) {
    return {
      notFound: true,
      revalidate: wordpressFailed ? REVALIDATE_ERROR : REVALIDATE_NOT_FOUND,
    };
  }

  // Name the page after the author it is for: the newest post can be co-written,
  // and its byline would give every co-author the combined title and canonical.
  const newestByline = filteredPosts[0]?.node?.ppmaAuthorName;
  const matchedName = bylineNameForSlug(newestByline, wanted);
  const authorName = matchedName || newestByline || "Keploy Author";

  // The author box is read from this post, so it has to be the author's own.
  const contentPost = matchedName
    ? filteredPosts.find(({ node }) => sanitizeAuthorSlug(node?.ppmaAuthorName) === wanted)
    : filteredPosts[0];

  let content = null;
  const postId = contentPost?.node?.postId;
  if (postId) {
    try {
      // Raw post HTML (only the author box is read from it) ships in the page
      // data, so its WordPress author-archive link is rewritten like a post's.
      content = normalizeContentLinks(await getContent(postId));
    } catch (error) {
      console.error(`authors/[slug] failed to fetch content for postId ${postId}:`, error);
    }
  }

  return {
    props: {
      preview,
      filteredPosts,
      content,
      authorName,
    },
    revalidate: REVALIDATE_CONTENT,
  };
};

