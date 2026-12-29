import { GetStaticProps } from "next";
import { getAllAuthors } from "../../lib/api";
import Layout from "../../components/layout";
import Header from "../../components/header";
import Container from "../../components/container";
import AuthorMapping from "../../components/AuthorMapping";
import { HOME_OG_IMAGE_URL } from "../../lib/constants";
import { Post } from "../../types/post";
import { getBreadcrumbListSchema, getCollectionPageSchema, SITE_URL } from "../../lib/structured-data";
import { sanitizeAuthorSlug } from "../../utils/sanitizeAuthorSlug";
import { REVALIDATE_CONTENT } from "../../lib/isr";
import { withFinalPostUrls } from "../../lib/normalize-content-links";
import Head from "next/head";
import { buildPageTitle } from "../../utils/seo";

// "Authors Page" is a SEMrush "title too short", and it only ever reached
// og:title: this route had no <Head><title> at all, and components/meta.tsx
// does not emit one, so /authors shipped an empty <title> — the same LIVE-11
// bug already fixed on /authors/{slug}.
const PAGE_TITLE = "Blog Authors & Contributors";

export default function Authors({
  AllAuthors: { edges },
  preview,
}: {
  AllAuthors: {
    edges: {
      node: { author: Post["author"]; ppmaAuthorName: Post["ppmaAuthorName"],ppmaAuthorImage: Post["ppmaAuthorImage"] };
    }[];
  };
  preview;
}) {
  const authorArray = Array.from(new Set(edges.map((item) => item.node)));

  return (
    <div className="bg-accent-1">
      <Head>
        <title>{buildPageTitle(PAGE_TITLE)}</title>
      </Head>
      <Layout
        preview={preview}
        featuredImage={HOME_OG_IMAGE_URL}
        Title={PAGE_TITLE}
        Description={`Meet the authors behind the Keploy blog — engineers, developers, and QA experts sharing insights on testing, automation, and software quality.`}
        structuredData={[
          getBreadcrumbListSchema([
            { name: "Home", url: SITE_URL },
            { name: "Authors", url: `${SITE_URL}/authors` },
          ]),
          getCollectionPageSchema({
            name: "Keploy Blog Authors",
            url: `${SITE_URL}/authors`,
            description:
              "Engineers, developers, and QA experts writing on the Keploy blog about testing, automation, and software quality.",
            // One entry per author, not per post.
            items: Array.from(
              new Map(
                authorArray
                  .filter((node) => typeof node.ppmaAuthorName === "string" && node.ppmaAuthorName)
                  .map((node) => [
                    sanitizeAuthorSlug(node.ppmaAuthorName),
                    {
                      url: `${SITE_URL}/authors/${sanitizeAuthorSlug(node.ppmaAuthorName)}`,
                      name: node.ppmaAuthorName,
                    },
                  ])
              ).values()
            ),
          }),
        ]}
        canonicalUrl={`${SITE_URL}/authors`}
      >
        <Header />
        <Container>
          <h1 className="bg-gradient-to-r ml-10 from-orange-200 to-orange-100 bg-[length:100%_20px] bg-no-repeat bg-left-bottom w-max mb-8 text-4xl heading1 md:text-4xl font-bold tracking-tighter leading-tight">
            AUTHORS
          </h1>
          {/* Visible intro prose so this archive isn't a bare grid — lifts the
              thin-content / low-text-to-HTML flag and gives AI engines context
              on who writes here. */}
          <p className="text-gray-600 max-w-3xl mb-10 ml-10">
            Meet the engineers, testers, and open-source contributors behind the
            Keploy blog. Each author shares hands-on experience across API
            testing, test automation, eBPF, and developer tooling — browse their
            profiles to explore everything they&apos;ve written.
          </p>
          <AuthorMapping AuthorArray={authorArray} />
        </Container>
      </Layout>
    </div>
  );
}

export const getStaticProps: GetStaticProps = async ({ preview = false }) => {
  const allAuthors = await getAllAuthors();
  // An author whose only posts redirect elsewhere has no author page (it 404s).
  // The slug and category are only needed for that check, so they don't ship.
  const edges = withFinalPostUrls(allAuthors?.edges || []).map(
    ({ node: { slug, categories, ...node } }) => ({ node })
  );
  const AllAuthors = { ...allAuthors, edges };
  return {
    props: { AllAuthors, preview },
    revalidate: REVALIDATE_CONTENT,
  };
};
