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
/** Real cross-origin OPTIONS/POST requests received on /public/newsletter. */
const newsletterRequests = [];
/** Real cross-origin OPTIONS/POST requests received on /blog-mql. */
const blogMqlRequests = [];
const NEWSLETTER_ALLOWED_ORIGINS = new Set(['http://localhost:3000', 'http://127.0.0.1:3000']);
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

function handleGraphQL(body) {
    const query = body.query || '';
    const variables = body.variables || {};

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

    // Local stub for Google reCAPTCHA Enterprise script so no-route E2E tests
    // never call Google over the network while still exercising real script loading.
    if (req.method === 'GET' && req.url.startsWith('/recaptcha/enterprise.js')) {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(
            'window.grecaptcha = window.grecaptcha || { enterprise: { ' +
            'ready: function(cb) { cb(); }, ' +
            'execute: function(_siteKey, opts) { ' +
            'window.__mockRecaptchaSeq = (window.__mockRecaptchaSeq || 0) + 1; ' +
            'return Promise.resolve("mock-enterprise-token-" + ((opts && opts.action) || "unknown") + "-" + window.__mockRecaptchaSeq); ' +
            '} } };'
        );
        return;
    }

    // Local stub for telemetry /blog-mql so E2E tests never send leads to
    // production telemetry.keploy.io while still exercising real CORS preflight.
    if (req.url === '/blog-mql/_received') {
        if (req.method === 'DELETE') {
            blogMqlRequests.length = 0;
            res.writeHead(204);
            res.end();
            return;
        }
        if (req.method === 'GET') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(blogMqlRequests));
            return;
        }
    }
    if (req.url === '/blog-mql') {
        const origin = req.headers.origin || '';
        const allowedOrigin = NEWSLETTER_ALLOWED_ORIGINS.has(origin) ? origin : '';
        res.setHeader('Vary', 'Origin');
        if (req.method === 'OPTIONS') {
            blogMqlRequests.push({
                method: 'OPTIONS',
                headers: { ...req.headers },
                hasCookie: Boolean(req.headers.cookie),
            });
            if (allowedOrigin) {
                res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
                res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
                res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
            }
            res.writeHead(204);
            res.end();
            return;
        }
        if (req.method === 'POST') {
            let rawBody = '';
            req.on('data', (chunk) => { rawBody += chunk; });
            req.on('end', () => {
                let parsed = {};
                try {
                    parsed = rawBody ? JSON.parse(rawBody) : {};
                } catch {
                    parsed = {};
                }
                blogMqlRequests.push({
                    method: 'POST',
                    headers: { ...req.headers },
                    hasCookie: Boolean(req.headers.cookie),
                    body: parsed,
                });
                if (allowedOrigin) {
                    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
                }
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: true }));
            });
            return;
        }
    }

    // Strict mirror of api-server's non-credentialed PublicNewsletterCORS:
    // exact Origin echo (never '*'), NO Access-Control-Allow-Credentials, and
    // ONLY Content-Type in Access-Control-Allow-Headers.
    if (req.url === '/public/newsletter/_received') {
        if (req.method === 'DELETE') {
            newsletterRequests.length = 0;
            res.writeHead(204);
            res.end();
            return;
        }
        if (req.method === 'GET') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(newsletterRequests));
            return;
        }
    }
    if (req.url === '/public/newsletter') {
        const origin = req.headers.origin || '';
        const allowedOrigin = NEWSLETTER_ALLOWED_ORIGINS.has(origin) ? origin : '';
        res.setHeader('Vary', 'Origin');
        if (req.method === 'OPTIONS') {
            newsletterRequests.push({
                method: 'OPTIONS',
                headers: { ...req.headers },
                hasCookie: Boolean(req.headers.cookie),
            });
            if (allowedOrigin) {
                res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
                res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
                res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
            }
            res.writeHead(200);
            res.end();
            return;
        }
        if (req.method === 'POST') {
            const chunks = [];
            req.on('data', (chunk) => chunks.push(chunk));
            req.on('end', () => {
                let body = {};
                try {
                    body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
                } catch {}
                newsletterRequests.push({
                    method: 'POST',
                    headers: { ...req.headers },
                    hasCookie: Boolean(req.headers.cookie),
                    body,
                });
                if (!allowedOrigin) {
                    res.writeHead(403, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'forbidden origin' }));
                    return;
                }
                res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ subscribed: true }));
            });
            return;
        }
    }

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
