import { useRouter } from "next/router";
import ErrorPage from "next/error";
import Head from "next/head";
import { getRedirectSlug, hasRedirect } from "../../config/redirect";
import { GetStaticPaths, GetStaticProps } from "next";
import Container from "../../components/container";
import MoreStories from "../../components/more-stories";
import Header from "../../components/header";
import PostHeader from "../../components/post-header";
import SectionSeparator from "../../components/section-separator";
import Layout from "../../components/layout";
import PostTitle from "../../components/post-title";
import Tag from "../../components/tag";
import {
  getAllSlugsForCategory,
  getMoreStoriesForSlugs,
  getPostAndMorePosts,
  getReviewAuthors,
} from "../../lib/api";
import ContainerSlug from "../../components/containerSlug";
import { useEffect, useMemo, useRef } from "react";
import { useScroll, useSpringValue } from "@react-spring/web";
import { REVALIDATE_CONTENT, REVALIDATE_ERROR, REVALIDATE_NOT_FOUND, REVALIDATE_VIDEO_RETRY } from "../../lib/isr";
import { calculateReadingTime } from "../../utils/calculateReadingTime";
import { AUTHOR_AVATAR_PLACEHOLDER, resolveAuthorAvatar } from "../../lib/constants";
import dynamic from "next/dynamic";
import "./styles.module.css"
import {
  getBlogPostingSchema,
  getBreadcrumbListSchema,
  getFAQPageSchema,
  getSoftwareSourceCodeSchema,
  getVideoObjectSchema,
  getDefinedTermSetSchema,
  SITE_URL,
} from "../../lib/structured-data";
import { sanitizeTitle, getSafeDescription, buildPageTitle } from "../../utils/seo";
import { extractAuthorBio } from "../../lib/author-box";
import { getHowToSchema } from "../../lib/howToSchema";
import { detectCodeLanguages, countWords, extractFaqs } from "../../utils/contentSchema";
import { getTooltipsForSlug } from "../../config/keyword-tooltips";

const PostBody = dynamic(() => import("../../components/post-body"));
// Server-only: used in getStaticProps, so Next strips the modal copy from the client bundle.
import { getContentModalsForSlug } from "../../config/content-modals";
import { isMangledSlug, normalizeContentLinks, resolveRenamedPath } from "../../lib/normalize-content-links";
import { hasVideoSchemaFields } from "../../lib/youtube";
import { getPostVideos } from "../../lib/youtube-server";

// Apply all HTML transformations in one synchronous pass so the
// transformed content is available at render time (SSR-friendly) and
// no useEffect/setState round-trip is needed:
//   1. Wrap every <table> in <div class="overflow-x-auto"> so wide
//      tables scroll horizontally on narrow screens instead of
//      breaking the page layout.
//   2. Rewrite /wp/author/<slug>/ links to /blog/authors/<ppma-name>/
//      so clicking an author link in an embedded post stays inside
//      the blog app and uses the PublishPress author slug.
const transformPostContent = (content: string, ppmaAuthorName: string) => {
  if (!content) return "";
  return content
    .replace(
      /<table[^>]*>[\s\S]*?<\/table>/gm,
      (table) => `<div class="overflow-x-auto">${table}</div>`,
    )
    .replace(
      /https:\/\/keploy\.io\/wp\/author\/[^\/]+\//g,
      `/blog/authors/${ppmaAuthorName}/`,
    );
};

export default function Post({ post, posts, reviewAuthorDetails, preview, contentModals, videos }) {
  const router = useRouter();
  const { slug } = router.query;
  const morePosts = posts?.edges;
  const time = 5 + calculateReadingTime(post?.content);

  // Reviewer data — computed synchronously at render time so the reviewer
  // name appears in the SSR HTML payload (not just after client hydration).
  // Previously this was a useEffect that set state, which meant AI crawlers
  // saw the literal placeholder "Reviewer" string in the initial HTML.
  // Author mismatch + reviewer bugs reported 2026-04-14.
  const reviewerIndex = post?.ppmaAuthorName === "Neha" ? 1 : 0;
  const reviewerNode =
    reviewAuthorDetails && reviewAuthorDetails.length > 0
      ? reviewAuthorDetails[reviewerIndex]?.edges?.[0]?.node
      : null;
  const postBodyReviewerAuthor = reviewerIndex;
  const reviewAuthorName = reviewerNode?.name || "";
  const reviewAuthorImageUrl = reviewerNode?.avatar?.url || "";
  const reviewAuthorDescription = reviewerNode?.description || "";

  // Writer avatar — source of truth is post.ppmaAuthorImage from the
  // PublishPress Multiple Authors plugin. Fall back to a safe placeholder
  // only if that field is genuinely missing. Previously this was extracted
  // from post.content via regex inside a useEffect which meant the SSR
  // HTML used the /blog/images/author.webp placeholder even when the real
  // image was available in the data.
  // resolveAuthorAvatar rejects junk ppmaAuthorImage values ("imag1", "image",
  // "n/a", empty) that would otherwise 400 the next/image optimizer and render a
  // broken byline avatar; a real URL passes through unchanged (and it falls back
  // to the S3 AUTHOR_AVATAR_PLACEHOLDER when missing).
  const writerAvatarUrl = resolveAuthorAvatar(post?.ppmaAuthorImage);
  // For JSON-LD only: a genuine author photo (absolute URL) or nothing — never
  // the placeholder or a junk value, either of which would be invalid in schema.
  const rawPpmaImage = (post?.ppmaAuthorImage ?? "").trim();
  const ppmaSchemaImage = /^https?:\/\//i.test(rawPpmaImage) ? rawPpmaImage : undefined;

  // Writer description — pulled synchronously from the author box in the post
  // content so the real bio is in the SSR HTML (no state, no effect).
  // realWriterBio is the actual author-box bio (or undefined); it feeds the
  // schema's "real bio only" guard so the generic UI fallback never enters JSON-LD.
  const realWriterBio = extractAuthorBio(post?.content);
  const blogWriterDescription = realWriterBio ?? "An author for Keploy's blog.";

  // Back-compat alias: other parts of this component previously used
  // avatarImgSrc. Keep the name so references below continue to work.
  const avatarImgSrc = writerAvatarUrl;

  const blogwriter = [
    {
      name: post?.ppmaAuthorName || "Author",
      ImageUrl: writerAvatarUrl,
      description: blogWriterDescription,
    },
  ];
  const blogreviewer = [
    {
      // Only fall back to the generic "Reviewer" placeholder when we
      // genuinely have no reviewer data. When the data is present the
      // real name renders server-side and reaches AI crawlers.
      name: reviewAuthorName || "Reviewer",
      ImageUrl: reviewAuthorImageUrl || AUTHOR_AVATAR_PLACEHOLDER,
      description: reviewAuthorDescription || "A Reviewer for keploy's blog",
    },
  ];

  const postBodyRef = useRef<HTMLDivElement>();
  const readProgress = useSpringValue(0);
  useScroll({
    onChange(v) {
      const topOffset = postBodyRef.current?.offsetTop || 0;
      const clientHeight = postBodyRef.current?.clientHeight || 0;
      if (v.value.scrollY < topOffset) v.value.scrollY = 0;
      else if (
        v.value.scrollY > topOffset &&
        v.value.scrollY < clientHeight + topOffset
      ) {
        v.value.scrollY = ((v.value.scrollY - topOffset) / clientHeight) * 100;
      } else {
        v.value.scrollY = 100;
      }
      readProgress.set(v.value.scrollY);
    },
  });
  // Table-wrap + author-link rewrite are applied synchronously via
  // transformPostContent() at the PostBody call site below. No
  // useState/useEffect is needed — the transformation is a pure
  // string function so computing it at render time keeps the SSR
  // HTML correct without an extra re-render round-trip.

  useEffect(() => {
    if (!router.isFallback && !post?.slug) {
      router.push("/404"); // Redirect to 404 page if slug is not available
    }
  }, [router, router.isFallback, post]);

  const safeTitle = sanitizeTitle(post?.title);
  const safeDescription = getSafeDescription(router.isFallback, post?.seo?.metaDesc, safeTitle);

  const postUrl = post?.slug ? `${SITE_URL}/community/${post.slug}` : `${SITE_URL}/community`;
  // These scan the full post HTML; memoize so the passes run once on hydration
  // and never again on the frequent re-renders this page triggers (scroll
  // progress, router state) — see PR review #5.
  const { codeLanguages, wordCount, faqs } = useMemo(
    () => ({
      codeLanguages: detectCodeLanguages(post?.content),
      wordCount: countWords(post?.content),
      faqs: extractFaqs(post?.content),
    }),
    [post?.content],
  );
  const tooltipTerms = post?.slug ? getTooltipsForSlug(post.slug) : [];
  const schemaVideos = (videos || []).filter(hasVideoSchemaFields);
  const structuredData = [];
  if (post?.slug) {
    structuredData.push(
      getBreadcrumbListSchema([
        { name: "Home", url: SITE_URL },
        { name: "Community", url: `${SITE_URL}/community` },
        { name: safeTitle || "Post", url: postUrl },
      ]),
      getBlogPostingSchema({
        title: safeTitle || "Keploy Blog Post",
        url: postUrl,
        datePublished: post?.date,
        dateModified: post?.modified,
        description: safeDescription,
        imageUrl: post?.featuredImage?.node?.sourceUrl,
        authorName: post?.ppmaAuthorName,
        // LIVE-22: use PublishPress author image, not the /blog/images/author.webp
        // placeholder. The schema generator also filters the placeholder.
        authorImage: ppmaSchemaImage,
        // E-E-A-T author bio → Person.description. Only the real extracted bio;
        // the generic "An author for Keploy's blog." fallback is never emitted
        // into schema (the "never fabricate" rule from the A1/AI1 schema work).
        authorDescription: realWriterBio,
        articleSection: post?.categories?.edges?.[0]?.node?.name || "Community",
        // LIVE-22: emit reviewedBy Person schema when reviewer data is
        // present. The schema generator skips the emit when the reviewer
        // is "Reviewer" (placeholder) or equals the author (self-review).
        // Populate dependencies from the post's actual code languages.
        dependencies: codeLanguages.length ? codeLanguages : undefined,
        // Voice-assistant spoken summary: title + section headings.
        speakableSelectors: ["h1", "h2"],
        // Developer-intent content signals (serialized from existing UI data).
        wordCount,
        readingTimeMinutes: time,
        keywords: [
          ...(post?.categories?.edges?.map((e) => e?.node?.name).filter(Boolean) || []),
          ...codeLanguages,
        ],
        reviewerName: reviewAuthorName || undefined,
        reviewerImage: reviewAuthorImageUrl || undefined,
        reviewerDescription: reviewAuthorDescription || undefined,
        videoCount: schemaVideos.length,
      }),
    );
    const howTo = getHowToSchema(post, postUrl, safeTitle, safeDescription);
    if (howTo) {
      structuredData.push(howTo);
    }
    // FAQPage only when the post has an explicit "FAQ" / "Frequently Asked
    // Questions" section with ≥2 clean Q&A pairs (see utils/contentSchema
    // extractFaqs). Marker-gated so we never scrape stray "?" headings or
    // flatten code/tables into answers. Linked to the post WebPage via @id.
    if (faqs.length) {
      structuredData.push(getFAQPageSchema(faqs, postUrl));
    }
    schemaVideos.forEach((v, i) => structuredData.push(getVideoObjectSchema(v, postUrl, i)));
    for (const language of codeLanguages) {
      structuredData.push(
        getSoftwareSourceCodeSchema({ language, url: postUrl, name: `${safeTitle} — ${language} example` }),
      );
    }
    if (tooltipTerms.length) {
      structuredData.push(
        getDefinedTermSetSchema({
          name: `${safeTitle} — glossary`,
          url: postUrl,
          terms: tooltipTerms.map((t) => ({ term: t.keyword, description: t.heading })),
        }),
      );
    }
  } else {
    structuredData.push(
      getBreadcrumbListSchema([
        { name: "Home", url: SITE_URL },
        { name: "Community", url: `${SITE_URL}/community` },
      ]),
    );
  }

  return (
    <Layout
      preview={preview}
      featuredImage={post?.featuredImage?.node?.sourceUrl || ""}
      Title={post?.seo?.title || "Loading..."}
      Description={safeDescription}
      structuredData={structuredData}
      canonicalUrl={!router.isFallback && post?.slug ? postUrl : undefined}
      ogType="article"
      publishedDate={post?.date}
    >
      <Header readProgress={readProgress} />
      <Container>
        <div className="-mt-16 md:-mt-20">
        {router.isFallback ? (
          <PostTitle>Loading…</PostTitle>
        ) : (
          <>
            <article>
              <Head>
                <title>{buildPageTitle(post?.title)}</title>
                {/* Fonts self-hosted via next/font in _app.tsx */}
              </Head>
              <PostHeader
                title={post?.title || "Loading..."}
                coverImage={post?.featuredImage}
                date={post?.date || ""}
                author={post?.ppmaAuthorName || ""}
                categories={post?.categories || []}
                BlogWriter={blogwriter}
                BlogReviewer={blogreviewer}
                TimeToRead={time}
                tags={post?.tags}
              />
            </article>
          </>
        )}
        </div>
      </Container>
      {/* DM Sans wrapper — scoped to blog article content only */}
      <div style={{ fontFamily: 'var(--font-dm-sans), sans-serif' }}>
        <ContainerSlug>
          {/* PostBody component placed outside the Container */}
          <div ref={postBodyRef}>
            <PostBody
              content={transformPostContent(
                post?.content,
                post?.ppmaAuthorName,
              )}
              authorName={post?.ppmaAuthorName || ""}
              authorImageUrl={avatarImgSrc || AUTHOR_AVATAR_PLACEHOLDER}
              authorDescription={blogWriterDescription || "An author for keploy's blog."}
              ReviewAuthorDetails={
                reviewAuthorDetails &&
                reviewAuthorDetails?.length > 0 &&
                reviewAuthorDetails[postBodyReviewerAuthor]
              }
              slug={slug}
              contentModals={contentModals}
              videos={videos}
              categories={post?.categories}
            />
          </div>
        </ContainerSlug>
        <Container>
          <article>
            <footer>
              {/* {post?.tags?.edges?.length > 0 && <Tag tags={post?.tags} />} */}
            </footer>
            <SectionSeparator />
            {morePosts?.length > 0 && (
              <MoreStories isIndex={false} posts={morePosts} isCommunity={true} showSearch={true} />
            )}
          </article>
        </Container>
      </div> {/* end DM Sans wrapper */}
    </Layout>
  );
}

export const getStaticProps: GetStaticProps = async ({
  params,
  preview = false,
  previewData,
}) => {
  const slug = params?.slug;

  if (typeof slug !== "string") {
    return {
      notFound: true,
      revalidate: REVALIDATE_NOT_FOUND,
    };
  }

  const redirectSlug = getRedirectSlug(slug);
  if (redirectSlug) {
    return {
      redirect: {
        destination: `/community/${redirectSlug}`,
        permanent: true,
      },
    };
  }

  try {
    const data = await getPostAndMorePosts(slug, preview, previewData);

    if (!data?.post) {
      return {
        notFound: true,
        revalidate: REVALIDATE_NOT_FOUND,
      };
    }

    // A mangled link would render the post as a duplicate; send it to the
    // post's final URL. Only for junk-suffixed slugs, never a prerendered path.
    if (data.post.slug && isMangledSlug(String(slug), data.post.slug)) {
      return {
        redirect: {
          destination: resolveRenamedPath(`/blog/community/${data.post.slug}`).replace(/^\/blog/, ""),
          permanent: true,
        },
      };
    }

    // Validate that this post belongs to the "community" category.
    // Without this check, posts from "technology" are also accessible at
    // /community/SLUG (duplicate content). If the post is not in the
    // "community" category, redirect to the correct category URL.
    const postCategories = data.post?.categories?.edges?.map(
      (edge: { node: { name: string } }) => edge.node.name.toLowerCase()
    ) || [];
    if (!postCategories.includes("community")) {
      // Post belongs to a different category — 301 redirect to preserve SEO signals.
      // This only runs at ISR runtime (fallback: "blocking"), not during next build,
      // because getStaticPaths only returns paths from the community category query.
      const correctCategory = postCategories.find((c: string) =>
        ['community', 'technology'].includes(c)
      );
      if (correctCategory) {
        return {
          redirect: {
            destination: `/${correctCategory}/${data.post.slug}`,
            permanent: true,
          },
        };
      }
      return {
        notFound: true,
        revalidate: REVALIDATE_NOT_FOUND,
      };
    }

    const moreStories = await getMoreStoriesForSlugs(data.post?.tags, data.post?.slug);
    // Same two records for every post — memoized in lib/api so a build makes
    // this request twice in total instead of twice per post.
    const authorDetails = await getReviewAuthors();

    const { videos, retrySoon } = await getPostVideos(data.post?.content, {
      // modifiedGmt has no offset in WPGraphQL; `modified` is site-local time.
      modified: data.post?.modifiedGmt ? `${data.post.modifiedGmt}Z` : data.post?.modified,
    });
    return {
      props: {
        preview,
        // Old-host links also live in the page data, so rewrite them here too.
        post: { ...data.post, content: normalizeContentLinks(data.post.content) },
        posts: moreStories?.communityMoreStories || { edges: [] },
        reviewAuthorDetails: authorDetails,
        contentModals: getContentModalsForSlug(data.post?.slug || slug),
        videos,
      },
      revalidate: retrySoon ? REVALIDATE_VIDEO_RETRY : REVALIDATE_CONTENT,
    };
  } catch (error) {
    console.error("community/[slug] getStaticProps error:", error);
    // WordPress failed, the post may well exist — retry soon rather than
    // pinning a real post as a 404 for a day.
    return {
      notFound: true,
      revalidate: REVALIDATE_ERROR,
    };
  }
};

export const getStaticPaths: GetStaticPaths = async () => {
  // getAllPostsForCommunity is capped at `first: 22`, so using it here left
  // most posts un-prerendered and rendering on demand. Paginate for the full set.
  const slugs = await getAllSlugsForCategory("community");

  return {
    // Slugs with a configured redirect must NOT be pre-rendered. getStaticProps
    // returns `redirect` for them, and Next.js rejects that during prerendering
    // ("`redirect` can not be returned from getStaticProps during prerendering").
    // They were previously never hit at build time only because getStaticPaths
    // was capped at 22 paths and happened to miss them. These URLs are already
    // 301'd at the edge by vercel.json, so they never reach a function anyway.
    paths: slugs.filter((slug) => !hasRedirect(slug)).map((slug) => `/community/${slug}`),
    // 'blocking' rather than true: `true` served an empty skeleton with a 200
    // for any unknown slug (soft 404 for crawlers) before resolving. 'blocking'
    // returns the correct status on the first request. Real posts are all
    // pre-rendered above, so this path is only hit by new posts and bad URLs.
    fallback: "blocking",
  };
};
