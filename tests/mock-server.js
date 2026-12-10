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
const makeEmbedFixturePost = (slug, title, content) => ({
    data: {
        ...singleCommunityPost.data,
        post: {
            ...singleCommunityPost.data.post,
            title,
            slug,
            content,
        },
    },
});

const embedFixturePosts = {
    'embed-consent-e2e-fixture': makeEmbedFixturePost(
        'embed-consent-e2e-fixture',
        'Mastering Embedded Media Without Ungated Cookies',
        '<h2>Video Walkthrough</h2>' +
            '<p>Watch the keyboard workflow demo below.</p>' +
            '<p><iframe width="560" height="315" src="https://www.youtube.com/embed/PUgwmeYPKR4?si=test123&amp;start=15" title="Redo Shortcut Walkthrough" frameborder="0" allowfullscreen></iframe></p>' +
            '<h2>Interactive Pen</h2>' +
            '<p><iframe height="300" src="https://codepen.io/keploy/embed/demo-pen" title="CodePen Demo"></iframe></p>' +
            '<iframe src="javascript:alert(1)"></iframe>' +
            '<h2>Code Sample</h2>' +
            '<pre><code class="language-javascript">console.log("embeds sanitized");</code></pre>',
    ),
    'embed-col-leading-fixture': makeEmbedFixturePost(
        'embed-col-leading-fixture',
        'Leading Column Tag Embed Sanitization Fixture',
        '<col><iframe width="560" height="315" src="https://www.youtube.com/embed/PUgwmeYPKR4" title="Leading Column Embed" allowfullscreen></iframe>' +
            '<h2>After Leading Column</h2><p>Body text remains intact.</p>',
    ),
    'embed-split-comment-fixture': makeEmbedFixturePost(
        'embed-split-comment-fixture',
        'Comment Split Embed Sanitization Fixture',
        '<h2>Comment Split</h2><p>Before comment.</p>' +
            '<!-- old <pre>x</pre> <iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe> -->' +
            '<p>After comment.</p>',
    ),
    'embed-split-textarea-fixture': makeEmbedFixturePost(
        'embed-split-textarea-fixture',
        'Textarea Split Embed Sanitization Fixture',
        '<h2>Textarea Split</h2>' +
            '<textarea><pre>x</pre><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe></textarea>' +
            '<p>After textarea.</p>',
    ),
    'embed-split-attr-fixture': makeEmbedFixturePost(
        'embed-split-attr-fixture',
        'Attribute Split Embed Sanitization Fixture',
        '<h2>Attribute Split</h2>' +
            '<p><a title="<pre>x</pre><iframe src=\'https://www.youtube.com/embed/PUgwmeYPKR4\'></iframe>">Link</a></p>' +
            '<p>After attribute.</p>',
    ),
    'embed-object-embed-fixture': makeEmbedFixturePost(
        'embed-object-embed-fixture',
        'Object and Embed Tag Sanitization Fixture',
        '<h2>Plugin Embeds</h2>' +
            '<p><object data="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html" width="560" height="315" title="Object Walkthrough"></object></p>' +
            '<p><embed src="https://codepen.io/keploy/embed/demo-pen" type="text/html" width="560" height="315"></p>' +
            '<object data="javascript:alert(1)"></object>' +
            '<embed src="javascript:alert(1)">',
    ),
    'embed-select-fixture': makeEmbedFixturePost(
        'embed-select-fixture',
        'Select Parser Differential Sanitization Fixture',
        '<h2>Select Embeds</h2>' +
            '<p>Before.</p>' +
            '<select><iframe width="560" height="315" src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4" title="Select Demo"></iframe></select>' +
            '<select><option selected>Pick<iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></option></select>' +
            '<select><div><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></div></select>' +
            '<table><tr><td><select><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></select></td></tr></table>' +
            '<select><button><selectedcontent></selectedcontent></button><option selected>v<iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></option></select>' +
            '<select><object data="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html"></object></select>' +
            '<select><embed src="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html"></select>' +
            '<p>After.</p>',
    ),
    'embed-rawtext-ssr-fixture': makeEmbedFixturePost(
        'embed-rawtext-ssr-fixture',
        'Rawtext SSR Post-Processor Sanitization Fixture',
        '<h2>Rawtext Elements</h2>' +
            '<p>Before.</p>' +
            '<p><textarea></p><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4" title="Textarea Demo"></iframe></textarea></p>' +
            '<p><xmp></p><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></xmp></p>' +
            '<p><noembed></p><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></noembed></p>' +
            '<p><noframes></p><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></noframes></p>' +
            '<textarea></div><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></textarea>' +
            '<p><textarea></p><object data="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html"></object></textarea></p>' +
            '<p><textarea></p><embed src="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html"></textarea></p>' +
            '<xmp>&lt;/xmp&gt;&lt;iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"&gt;&lt;/iframe&gt;</xmp>' +
            '<noembed>&lt;/noembed&gt;&lt;iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"&gt;&lt;/iframe&gt;</noembed>' +
            '<noframes>&lt;/noframes&gt;&lt;iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"&gt;&lt;/iframe&gt;</noframes>' +
            '<p>After.</p>',
    ),
    'embed-cross-sink-fixture': makeEmbedFixturePost(
        'embed-cross-sink-fixture',
        'Cross-Sink Split Sanitization Fixture',
        '<h2>Cross Sink</h2>' +
            '<p>Before.</p>' +
            '<textarea><pre></textarea><!--</pre><!-- </textarea><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe> -->' +
            '<style><pre></style><!--</pre><!-- </style><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe> -->' +
            '<noscript><pre></noscript><!--</pre><!-- </noscript><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe> -->' +
            '<p>After.</p>',
    ),
    'embed-stray-lt-paragraph-fixture': makeEmbedFixturePost(
        'embed-stray-lt-paragraph-fixture',
        'Stray Less-Than Orphan End-Tag Paragraph Fixture',
        '<h2>Stray Less-Than Paragraph</h2>' +
            '<p>Before.</p>' +
            '<p>a<</x>iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4" title="Demo"><</x>/iframe>b</p>' +
            '<p>c<</x>iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"><</x>/iframe>d</p>' +
            '<p>After.</p>',
    ),
    'embed-stray-lt-rawtext-fixture': makeEmbedFixturePost(
        'embed-stray-lt-rawtext-fixture',
        'Stray Less-Than Orphan End-Tag Rawtext Fixture',
        '<h2>Stray Less-Than Rawtext</h2>' +
            '<p>Before.</p>' +
            '<xmp><</x>/xmp><</x>iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"><</x>/iframe></xmp>' +
            '<noscript><</x>/noscript><</x>iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"><</x>/iframe></noscript>' +
            '<textarea><</x>/textarea><</x>iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"><</x>/iframe></textarea>' +
            '<p>After.</p>',
    ),
    'embed-stray-lt-plugins-fixture': makeEmbedFixturePost(
        'embed-stray-lt-plugins-fixture',
        'Stray Less-Than Orphan End-Tag Plugins Fixture',
        '<h2>Stray Less-Than Plugins</h2>' +
            '<p>Before.</p>' +
            '<p>a<</x>object data="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html"><</x>/object>b</p>' +
            '<p>c<</x>embed src="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html">d</p>' +
            '<p>After.</p>',
    ),
};

const embedSinkAuthorPostsResponse = {
    data: {
        posts: {
            edges: [
                {
                    node: {
                        title: 'Safe Card Title <iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe>',
                        excerpt: '<p>Safe excerpt <iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe><object data="https://www.youtube.com/embed/PUgwmeYPKR4"></object></p>',
                        slug: 'embed-consent-e2e-fixture',
                        date: '2024-06-15T10:00:00',
                        postId: 9901,
                        featuredImage: { node: { sourceUrl: '/blog/favicon/Group.png' } },
                        author: {
                            node: {
                                name: 'Embed Sink Author',
                                firstName: 'Embed',
                                lastName: 'Sink Author',
                                avatar: { url: '/blog/favicon/Group.png' },
                            },
                        },
                        ppmaAuthorName: 'Embed Sink Author',
                        categories: { edges: [{ node: { name: 'community' } }] },
                        seo: {
                            metaDesc: 'Author fixture for embed sink verification.',
                            title: 'Embed Sink Author',
                        },
                    },
                },
            ],
        },
    },
};

const embedSinkAuthorContentResponse = {
    data: {
        postBy: {
            content:
                '<div class="pp-multiple-authors-boxes-wrapper">' +
                '<div class="pp-author-boxes-avatar"><img src="/blog/favicon/Group.png" /></div>' +
                '<div class="pp-author-boxes-name"><a href="#">Embed Sink Author</a></div>' +
                '<div class="pp-author-boxes-description">Author bio with embed <iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></div>' +
                '</div>',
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
        const authorName = String(variables.authorName || '').toLowerCase();
        if (authorName === 'embed-sink-author' || authorName === 'embed sink author') {
            return embedSinkAuthorPostsResponse;
        }
        return authorPostsResponse;
    }

    if (query.includes('getContent') || query.includes('postBy')) {
        if (Number(variables.id || variables.postId) === 9901) {
            return embedSinkAuthorContentResponse;
        }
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
        if (embedFixturePosts[slug]) {
            return embedFixturePosts[slug];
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
