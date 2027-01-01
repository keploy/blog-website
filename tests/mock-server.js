const http = require('http');
const fs = require('fs');
const path = require('path');

const zlib = require('zlib');
/**
 * Batches the UI capture SDK posted to the ingest stub, in arrival order: only
 * those of browsers tests/e2e/UICapture.spec.ts marked (user agent containing
 * "uic-e2e-"), so the store stays small while every other test records too.
 */
const uiCaptureBatches = [];
/** Sessions whose first batch came from a marked browser: all their batches are kept. */
const uiCaptureSessions = new Set();
const PORT = 4000;
const MOCK_SERVER_DEBUG = process.env.MOCK_SERVER_DEBUG === 'true';

function loadFixture(name) {
    const filePath = path.join(__dirname, 'fixtures', name);
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

const technologyPosts = loadFixture('technology-posts.json');
const communityPosts = loadFixture('community-posts.json');
const singlePost = loadFixture('single-post.json');
const singleCommunityPost = loadFixture('single-community-post.json');

// Two WordPress YouTube embed blocks, for tests/e2e/YouTubeEmbed.spec.ts. Only
// reachable by its slug, so every other post page stays video-free.
const VIDEO_POST_SLUG = 'youtube-embed-post';
const youtubeEmbed = (id, query) =>
    '<figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube wp-embed-aspect-16-9 wp-has-aspect-ratio">' +
    `<div class="wp-block-embed__wrapper"><iframe title="Keploy demo ${id}" width="500" height="281" src="https://www.youtube.com/embed/${id}${query}" frameborder="0" allowfullscreen></iframe></div></figure>`;
const videoPost = {
    data: {
        ...singlePost.data,
        post: {
            ...singlePost.data.post,
            title: 'Keploy in Two Videos',
            slug: VIDEO_POST_SLUG,
            content:
                '<h2>Record</h2><p>Watch Keploy record real traffic.</p>' +
                youtubeEmbed('W6kh-TCUQH0', '?start=42&feature=oembed') +
                '<h2>Replay</h2><p>Then replay it as tests.</p>' +
                youtubeEmbed('Xc9wK2pLm3Q', '?feature=oembed'),
        },
    },
};

const communitySlugs = new Set(
    communityPosts.data.posts.edges.map(e => e.node.slug)
);
const searchSuccess = loadFixture('search-success-response.json');
const errorResponse = loadFixture('error-response.json');

const tagsResponse = {
    data: {
        tags: {
            edges: [
                { node: { name: 'testing' } },
                { node: { name: 'api' } },
                { node: { name: 'golang' } },
                { node: { name: 'javascript' } },
                { node: { name: 'devops' } },
                { node: { name: 'ci-cd' } },
                { node: { name: 'docker' } },
                { node: { name: 'kubernetes' } }
            ],
            pageInfo: {
                hasNextPage: false,
                endCursor: null
            }
        }
    }
};

const allAuthorsResponse = {
    data: {
        posts: {
            edges: [
                {
                    node: {
                        ppmaAuthorName: 'Tech Author One',
                        ppmaAuthorImage: '/blog/favicon/Group.png',
                        author: {
                            node: {
                                name: 'Tech Author One',
                                firstName: 'Tech',
                                lastName: 'Author One',
                                avatar: { url: '/blog/favicon/Group.png' }
                            }
                        }
                    }
                },
                {
                    node: {
                        ppmaAuthorName: 'Tech Author Two',
                        ppmaAuthorImage: '/blog/favicon/Group.png',
                        author: {
                            node: {
                                name: 'Tech Author Two',
                                firstName: 'Tech',
                                lastName: 'Author Two',
                                avatar: { url: '/blog/favicon/Group.png' }
                            }
                        }
                    }
                },
                {
                    node: {
                        ppmaAuthorName: 'DevOps Contributor',
                        ppmaAuthorImage: '/blog/favicon/Group.png',
                        author: {
                            node: {
                                name: 'DevOps Contributor',
                                firstName: 'DevOps',
                                lastName: 'Contributor',
                                avatar: { url: '/blog/favicon/Group.png' }
                            }
                        }
                    }
                }
            ],
            pageInfo: {
                hasNextPage: false,
                endCursor: null
            }
        }
    }
};

const authorPostsResponse = {
    data: {
        posts: {
            edges: [
                {
                    node: {
                        title: 'Understanding API Testing with Keploy',
                        excerpt: '<p>Learn how Keploy simplifies API testing.</p>',
                        slug: 'understanding-api-testing-with-keploy',
                        date: '2024-06-15T10:00:00',
                        postId: 2001,
                        featuredImage: { node: { sourceUrl: '/blog/favicon/Group.png' } },
                        author: {
                            node: {
                                name: 'Tech Author One',
                                firstName: 'Tech',
                                lastName: 'Author One',
                                avatar: { url: '/blog/favicon/Group.png' }
                            }
                        },
                        ppmaAuthorName: 'Tech Author One',
                        categories: { edges: [{ node: { name: 'technology' } }] },
                        seo: {
                            metaDesc: 'Learn how Keploy simplifies API testing.',
                            title: 'Understanding API Testing with Keploy'
                        }
                    }
                }
            ]
        }
    }
};

const postContentResponse = {
    data: {
        postBy: {
            content: '<h2>Introduction</h2><p>API testing is a critical part of software development.</p><h3>Getting Started</h3><p>Install Keploy to begin.</p><pre><code class="language-javascript">console.log("Hello Keploy");</code></pre><h2>Key Features</h2><p>Record and replay traffic.</p>'
        }
    }
};

const tagPostsResponse = {
    data: {
        posts: {
            edges: [
                {
                    node: {
                        title: 'Understanding API Testing with Keploy',
                        excerpt: '<p>Learn how Keploy simplifies API testing.</p>',
                        slug: 'understanding-api-testing-with-keploy',
                        date: '2024-06-15T10:00:00',
                        featuredImage: { node: { sourceUrl: '/blog/favicon/Group.png' } },
                        author: { node: { name: 'Tech Author One' } },
                        ppmaAuthorName: 'Tech Author One',
                        categories: { edges: [{ node: { name: 'technology' } }] }
                    }
                }
            ]
        }
    }
};

const reviewAuthorResponse = {
    data: {
        users: {
            edges: [{
                node: {
                    name: 'Mock Reviewer',
                    email: 'reviewer@mock.test',
                    avatar: { url: '/blog/favicon/Group.png' },
                    description: 'A mock reviewer for testing.'
                }
            }]
        }
    }
};

// Published by an account that is not in the byline, co-written, and only on
// the second page of PostAuthors, for tests/pages/AuthorDetailPage.spec.ts.
const coWrittenPost = {
    node: {
        ...technologyPosts.data.posts.edges[0].node,
        title: 'Co-written Post From a Shared Account',
        slug: 'co-written-post-from-a-shared-account',
        date: '2024-06-20T10:00:00',
        postId: 2099,
        author: { node: { name: 'Shared Account' } },
        ppmaAuthorName: 'Guest Writer, Tech Author Two'
    }
};
const bylinePosts = [...technologyPosts.data.posts.edges, ...communityPosts.data.posts.edges];

function handleGraphQL(body) {
    const query = body.query || '';
    const variables = body.variables || {};

    // lib/llms-txt.ts (the /blog/llms.txt route): every published post, in
    // two pages so the cursor is followed. tests/e2e/LlmsTxt.spec.ts.
    if (query.includes('LlmsTxtPosts')) {
        const llmsPost = (slug, category, date, title) => ({
            slug, title, date, excerpt: `<p>About ${title}</p>`,
            seo: { metaDesc: `${title} meta description` },
            categories: { nodes: [{ slug: category }] },
        });
        if (!variables.after) {
            return { data: { posts: {
                nodes: [
                    llmsPost('llms-tech-newest', 'technology', '2026-03-01T00:00:00', 'Newest Tech Post [Guide]'),
                    llmsPost('llms-community-post', 'community', '2026-02-01T00:00:00', 'Community Post'),
                ],
                pageInfo: { hasNextPage: true, endCursor: 'llms-page-2' },
            } } };
        }
        return { data: { posts: {
            nodes: [llmsPost('llms-tech-older', 'technology', '2026-01-01T00:00:00', 'Older Tech Post')],
            pageInfo: { hasNextPage: false, endCursor: null },
        } } };
    }

    if (query.includes('AllTags')) {
        return tagsResponse;
    }

    if (query.includes('tag: $tagName') || (query.includes('AllPosts') && variables.tagName)) {
        return tagPostsResponse;
    }

    if (query.includes('getAllAuthors')) {
        return allAuthorsResponse;
    }

    if (query.includes('PostsByAuthorName')) {
        return authorPostsResponse;
    }

    if (query.includes('query PostAuthors')) {
        const edges = variables.after ? [coWrittenPost] : bylinePosts;
        return { data: { posts: {
            pageInfo: { hasNextPage: !variables.after, endCursor: variables.after ? null : 'post-authors-page-2' },
            edges: edges.map(({ node }) => ({ node: { slug: node.slug, ppmaAuthorName: node.ppmaAuthorName } })),
        } } };
    }

    if (query.includes('query PostsBySlugs')) {
        const edges = [...bylinePosts, coWrittenPost].filter(({ node }) => variables.slugs.includes(node.slug));
        return { data: { posts: { edges } } };
    }

    if (query.includes('getContent') || query.includes('postBy')) {
        return postContentResponse;
    }

    if (query.includes('AuthorDetailsByName')) {
        return reviewAuthorResponse;
    }

    // getAllSlugsForCategory (lib/api.ts) — powers getStaticPaths on the post
    // pages, so without this branch the e2e build pre-renders zero posts and
    // silently falls back to on-demand rendering instead of exercising the
    // real path. Selects on the variable; the literal-category branches below
    // don't match because this query passes categoryName as $categoryName.
    if (query.includes('AllSlugsForCategory')) {
        return variables.categoryName === 'community' ? communityPosts : technologyPosts;
    }

    if (query.includes('AllPostsForCategory')) {
        if (variables.categoryName === 'community' || query.includes('categoryName: "community"')) {
            return communityPosts;
        }
        return technologyPosts;
    }

    if (query.includes('categoryName: "technology"')) {
        return technologyPosts;
    }

    if (query.includes('CommunityPosts') || query.includes('categoryName: "community"')) {
        return communityPosts;
    }

    if (query.includes('PostBySlug')) {
        const slug = variables.id || variables.slug || '';
        if (slug === VIDEO_POST_SLUG) {
            return videoPost;
        }
        if (communitySlugs.has(slug)) {
            return singleCommunityPost;
        }
        return singlePost;
    }

    if (query.includes('AllPostsForSearch')) {
        return searchSuccess;
    }

    if (query.includes('MorePosts') && variables.category === 'community') {
        return communityPosts;
    }

    if (query.includes('MorePosts')) {
        return technologyPosts;
    }

    if (query.includes('query Posts')) {
        return technologyPosts;
    }

    if (query.includes('PostsWithTags') || query.includes('PostsWithoutTags')) {
        return technologyPosts;
    }

    if (query.includes('PreviewPost')) {
        return { data: { post: { databaseId: 1, slug: 'mock-post', status: 'publish' } } };
    }

    if (query.includes('AllPosts')) {
        return technologyPosts;
    }

    if (MOCK_SERVER_DEBUG) {
        console.debug('[MockServer] Unmatched query:', query.substring(0, 100));
    }
    return { data: { posts: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } } } };
}

const server = http.createServer((req, res) => {

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Content-Encoding, X-API-Key');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    // Keploy UI capture ingest stub: the e2e build points the SDK here
    // (playwright.config.ts). Batches are kept in memory and read back by
    // tests/e2e/UICapture.spec.ts through GET /ui/v1/_received.
    if (req.method === 'GET' && req.url.startsWith('/ui/v1/_received')) {
        // ?ua=<marker>: every batch of each session whose user agent carries it.
        const marker = new URL(req.url, 'http://stub').searchParams.get('ua') || '';
        const sessions = new Set(
            uiCaptureBatches
                .filter((b) => marker && (b.body.metadata?.userAgent || '').includes(marker))
                .map((b) => b.body.sessionId)
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(uiCaptureBatches.filter((b) => sessions.has(b.body.sessionId))));
        return;
    }
    if (req.method === 'POST' && req.url.startsWith('/ui/v1/')) {
        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => {
            try {
                let raw = Buffer.concat(chunks);
                if (req.headers['content-encoding'] === 'gzip') raw = zlib.gunzipSync(raw);
                const body = raw.length ? JSON.parse(raw.toString('utf8')) : {};
                if (req.url === '/ui/v1/ingest') {
                    if ((body.metadata?.userAgent || '').includes('uic-e2e-')) uiCaptureSessions.add(body.sessionId);
                    if (uiCaptureSessions.has(body.sessionId)) {
                        uiCaptureBatches.push({ apiKey: req.headers['x-api-key'] || null, body });
                    }
                }
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: true, sessionId: body.sessionId }));
            } catch (err) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: String(err) }));
            }
        });
        return;
    }

    if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
    }

    if (req.method === 'POST' && req.url === '/graphql') {
        let rawBody = '';
        req.on('data', chunk => { rawBody += chunk; });
        req.on('end', () => {
            let body;
            try {
                body = JSON.parse(rawBody);
            } catch (err) {
                console.error('[MockServer] Invalid JSON body for /graphql. Next step: ensure the request payload is valid JSON with a GraphQL query string.');
                if (MOCK_SERVER_DEBUG) {
                    console.debug('[MockServer] Invalid JSON request context:', {
                        method: req.method,
                        url: req.url,
                        rawBody,
                    });
                    console.debug('[MockServer] Full error object:', err);
                }
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(errorResponse));
                return;
            }

            try {
                const response = handleGraphQL(body);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(response));
            } catch (err) {
                console.error('[MockServer] GraphQL request handling failed. Next step: verify query routing in handleGraphQL and fixture shape for this operation.');
                if (MOCK_SERVER_DEBUG) {
                    console.debug('[MockServer] Request handling context:', {
                        method: req.method,
                        url: req.url,
                        operationSnippet: String(body?.query || '').substring(0, 120),
                        variables: body?.variables || {},
                        rawBody,
                    });
                    console.debug('[MockServer] Full error object:', err);
                }
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(errorResponse));
            }
        });
        return;
    }

    res.writeHead(404);
    res.end('Not found');
});

server.listen(PORT, () => {
    console.log(`Mock GraphQL server running at http://localhost:${PORT}/graphql`);
});
