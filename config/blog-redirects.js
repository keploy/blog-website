// Permanent redirects for the blog, relative to basePath (/blog).
// Shared by next.config.js and the post-body link normalizer so in-content
// links can point straight at the final URL instead of hopping through these.
const blogRedirects = [
  // ──────────────────────────────────────────────────────────
  // /community/:slug → /technology/:slug
  // These posts belong to "technology" in WordPress but had
  // stale /community/ URLs indexed or linked externally.
  // ──────────────────────────────────────────────────────────
  {
    source: '/community/bitbucket-self-hosting-running-ebpfprivileged-programs',
    destination: '/technology/bitbucket-self-hosting-running-ebpfprivileged-programs',
    permanent: true,
  },
  {
    source: '/community/building-a-cli-tool-in-go-with-cobra-and-viper',
    destination: '/technology/building-a-cli-tool-in-go-with-cobra-and-viper',
    permanent: true,
  },
  {
    source: '/community/create-stunning-parallax-animations-on-your-website',
    destination: '/technology/create-stunning-parallax-animations-on-your-website',
    permanent: true,
  },
  {
    source: '/community/gemini-pro-vs-openai-benchmark-ai-for-software-testing',
    destination: '/technology/gemini-pro-vs-openai-benchmark-ai-for-software-testing',
    permanent: true,
  },
  {
    source: '/community/how-to-use-covdata-for-better-code-coverage-in-go',
    destination: '/technology/how-to-use-covdata-for-better-code-coverage-in-go',
    permanent: true,
  },
  {
    source: '/community/integration-of-e2e-testing-in-a-cicd-pipeline',
    destination: '/technology/integration-of-e2e-testing-in-a-cicd-pipeline',
    permanent: true,
  },
  {
    source: '/community/mastering-nyc-enhance-javascript-typescript-test-coverage',
    destination: '/technology/mastering-nyc-enhance-javascript-typescript-test-coverage',
    permanent: true,
  },
  {
    source: '/community/migration-guide-from-restassured-to-keploy',
    destination: '/technology/migration-guide-from-restassured-to-keploy',
    permanent: true,
  },
  {
    source: '/community/protocol-parsing-guide',
    destination: '/technology/protocol-parsing-guide',
    permanent: true,
  },
  {
    source: '/community/revolutionising-unit-test-generation-with-llms',
    destination: '/technology/revolutionising-unit-test-generation-with-llms',
    permanent: true,
  },
  {
    source: '/community/scram-authentication-overcoming-mock-testing-challenges',
    destination: '/technology/scram-authentication-overcoming-mock-testing-challenges',
    permanent: true,
  },
  {
    source: '/community/secure-your-database-communications-with-ssl-in-docker-containers-learn-to-set-up-ssl-for-mongodb-and-postgresql-efficiently',
    destination: '/technology/secure-your-database-communications-with-ssl-in-docker-containers-learn-to-set-up-ssl-for-mongodb-and-postgresql-efficiently',
    permanent: true,
  },
  {
    source: '/community/using-tc-bpf-program-to-redirect-dns-traffic-in-docker-containers',
    destination: '/technology/using-tc-bpf-program-to-redirect-dns-traffic-in-docker-containers',
    permanent: true,
  },
  {
    source: '/community/decoding-network-traffic-telemetry-with-network-activity',
    destination: '/technology/decoding-network-traffic-telemetry-with-network-activity',
    permanent: true,
  },
  {
    source: '/community/efficient-dom-manipulation-with-the-virtual-dom-and-refs',
    destination: '/technology/efficient-dom-manipulation-with-the-virtual-dom-and-refs',
    permanent: true,
  },

  // ──────────────────────────────────────────────────────────
  // /technology/:slug → /community/:slug
  // These posts belong to "community" in WordPress but had
  // stale /technology/ URLs indexed or linked externally.
  // ──────────────────────────────────────────────────────────
  {
    source: '/technology/canary-testing-a-comprehensive-guide-for-developers',
    destination: '/community/canary-testing-a-comprehensive-guide-for-developers',
    permanent: true,
  },
  {
    source: '/technology/codium-vs-copilot-which-ai-coding-assistant-is-best-for-you',
    destination: '/community/codium-vs-copilot-which-ai-coding-assistant-is-best-for-you',
    permanent: true,
  },
  {
    source: '/technology/decoding-brd-a-devs-guide-to-functional-and-non-functional-requirements-in-testing',
    destination: '/community/decoding-brd-a-devs-guide-to-functional-and-non-functional-requirements-in-testing',
    permanent: true,
  },
  {
    source: '/technology/decoding-http2-traffic-is-hard-but-ebpf-can-help',
    destination: '/community/decoding-http2-traffic-is-hard-but-ebpf-can-help',
    permanent: true,
  },
  {
    source: '/technology/how-to-generate-test-cases-with-automation-tools',
    destination: '/community/how-to-generate-test-cases-with-automation-tools',
    permanent: true,
  },
  {
    source: '/technology/mock-vs-stub-vs-fake-understand-the-difference',
    destination: '/community/mock-vs-stub-vs-fake-understand-the-difference',
    permanent: true,
  },
  {
    source: '/technology/performance-testing-guide-to-ensure-your-software-performs-at-its-best',
    destination: '/community/performance-testing-guide-to-ensure-your-software-performs-at-its-best',
    permanent: true,
  },
  {
    source: '/technology/python-get-current-directory',
    destination: '/community/python-get-current-directory',
    permanent: true,
  },
  {
    source: '/technology/top-5-cypress-alternatives-for-web-testing-and-automation',
    destination: '/community/top-5-cypress-alternatives-for-web-testing-and-automation',
    permanent: true,
  },
  {
    source: '/technology/understanding-branch-coverage-in-software-testing',
    destination: '/community/understanding-branch-coverage-in-software-testing',
    permanent: true,
  },
  {
    source: '/technology/understanding-statement-coverage-in-software-testing',
    destination: '/community/understanding-statement-coverage-in-software-testing',
    permanent: true,
  },
  {
    source: '/technology/what-is-postgres-wire-protocol',
    destination: '/community/what-is-postgres-wire-protocol',
    permanent: true,
  },
  {
    source: '/technology/writing-test-cases-for-cron-jobs-testing',
    destination: '/community/writing-test-cases-for-cron-jobs-testing',
    permanent: true,
  },
  {
    source: '/technology/mastering-test-coverage-quality-over-quantity-in-software-testing',
    destination: '/community/mastering-test-coverage-quality-over-quantity-in-software-testing',
    permanent: true,
  },

  // ──────────────────────────────────────────────────────────
  // Broken backlink redirects
  // ──────────────────────────────────────────────────────────
  {
    source: '/community/end-to-end-testing-and-why-do-you-need-it',
    destination: '/community/end-to-end-testing-guide',
    permanent: true,
  },
  {
    source: '/community/rest-api-testing-guide',
    destination: '/community/api-testing-strategies',
    permanent: true,
  },
  {
    source: '/community/https-keploy-io-blog-community-cursor-vs-github-copilot',
    destination: '/community/codium-vs-copilot-which-ai-coding-assistant-is-best-for-you',
    permanent: true,
  },
  {
    source: '/community/software-development-tools-in-2025',
    destination: '/community/software-development-tools',
    permanent: true,
  },
  {
    source: '/community/guide-to-automated-testing-tools-in-2025',
    destination: '/community/automated-software-testing-tools',
    permanent: true,
  },
  {
    source: '/community/top-7-test-automation-tools-boost-your-software-testing-efficiency',
    destination: '/community/test-automation-tools',
    permanent: true,
  },
  {
    source: '/community/exploring-the-effectiveness-of-e2e-testing-in-comparison-with-integration-testing',
    destination: '/technology/integration-vs-e2e-testing-what-worked-for-me-as-a-charm',
    permanent: true,
  },
  {
    source: '/community/functional-testing-unveiling-types-and-real-world-applications',
    destination: '/community/functional-testing-an-in-depth-overview',
    permanent: true,
  },

  // ──────────────────────────────────────────────────────────
  // Dead slugs linked from post content (no post at that URL)
  // ──────────────────────────────────────────────────────────
  {
    source: '/community/rest-vs-graphql-whats-the-differenc',
    destination: '/community/rest-vs-graphql-whats-the-difference',
    permanent: true,
  },
  {
    source: '/community/automated-unit-testing',
    destination: '/community/what-is-unit-testing',
    permanent: true,
  },
  {
    source: '/community/importance-of-api-testing',
    destination: '/community/what-is-api-testing',
    permanent: true,
  },
  {
    source: '/community/test-automation',
    destination: '/community/what-is-test-automation',
    permanent: true,
  },
  {
    source: '/community/switching-from-jest-to-vitest',
    destination: '/community/migrate-from-jest-to-vitest',
    permanent: true,
  },
  {
    source: '/community/running-react-code-in-visual-studio-code-and-online-2',
    destination: '/community/running-react-code-in-visual-studio-code-and-online',
    permanent: true,
  },
  {
    source: '/technology/what-is-api-testing',
    destination: '/community/what-is-api-testing',
    permanent: true,
  },
  {
    source: '/technology/regression-testing-tools',
    destination: '/community/regression-testing-tools',
    permanent: true,
  },
  {
    source: '/community/understanding-the-different-levels-of-the-software-testing-pyramid',
    destination: '/community/testing-pyramid',
    permanent: true,
  },
  {
    source: '/technology/understanding-the-different-levels-of-the-software-testing-pyramid',
    destination: '/community/testing-pyramid',
    permanent: true,
  },

  // ──────────────────────────────────────────────────────────
  // Old and renamed slugs Search Console reports as 404 (14 Dec 2026)
  // ──────────────────────────────────────────────────────────
  {
    source: '/community/ai-revolutionizessoftware-qa-testing-frameworks',
    destination: '/community/ai-revolutionizes-software-qa-testing-frameworks',
    permanent: true,
  },
  {
    source: '/community/e2e-testing-strategies-handling-edge-cases-while-testing',
    destination: '/community/strategies-handling-edge-cases-e2e-tests',
    permanent: true,
  },
  {
    source: '/community/tracing-go-function-arguments-in-production',
    destination: '/community/using-ebpf-for-tracing-go-function-arguments-in-production',
    permanent: true,
  },
  {
    source: '/community/postman-alternative-11',
    destination: '/community/postman-alternative',
    permanent: true,
  },
  {
    source: '/community/devrel-at-keploy-experience',
    destination: '/community/devrel-at-keploy-experience-2',
    permanent: true,
  },
  {
    source: '/latency-testing-guide',
    destination: '/community/what-is-latency-testing',
    permanent: true,
  },
  {
    source: '/community/mastering-nodejs-backend-testing-with-mocha-and-chai',
    destination: '/community/mastering-node-js-backend-testing-with-mocha-and-chai',
    permanent: true,
  },
  {
    source: '/community/agile-testing-best-practices',
    destination: '/community/what-is-agile-testing',
    permanent: true,
  },
  {
    source: '/community/best-browser-for-mac-in-2025-top-picks-for-speed-privacy-and-features',
    destination: '/community/best-browser-for-mac-in-2025',
    permanent: true,
  },
  {
    source: '/community/access-control-testing',
    destination: '/community/access-control-testing-guide',
    permanent: true,
  },
  {
    source: '/community/why-developers-should-care-about-uat-building-user-loved-software',
    destination: '/community/why-developers-should-care-about-uat',
    permanent: true,
  },
  {
    source: '/community/software-deployment-in-2026',
    destination: '/community/software-deployment',
    permanent: true,
  },
  {
    source: '/community/20-powerful-rest-assured-alternatives-for-reliable-api-testing',
    destination: '/community/rest-assured-alternatives-for-api-testing',
    permanent: true,
  },
  {
    source: '/community/optimized-management-of-configuration-files-on-aws-s3-strategies-and-best-practices',
    destination: '/community/manage-config-files-on-aws-s3',
    permanent: true,
  },
  {
    source: '/community/ebpf-service-mesh-and-sidecar',
    destination: '/community/what-is-service-mesh',
    permanent: true,
  },
  {
    source: '/community/cypress-vs-selenium-which-testing-tool-is-right-for-',
    destination: '/community/cypress-vs-selenium-which-testing-tool-is-right-for-you',
    permanent: true,
  },
  {
    source: '/community/code-quality-with-automated-tools',
    destination: '/community/static-code-analysis',
    permanent: true,
  },
  {
    source: '/technology/code-quality-with-automated-tools',
    destination: '/community/static-code-analysis',
    permanent: true,
  },
]

module.exports = { blogRedirects }
