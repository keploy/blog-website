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
  {
    source: '/community/developers-guide-to-smoke-testing-ensuring-basic-functionality',
    destination: '/community/smoke-testing',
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

  // Old community.keploy.io slugs whose posts live on under a new slug.
  {
    source: '/community/understanding-the-components-of-apis',
    destination: '/community/understanding-the-components-of-apis-2',
    permanent: true,
  },
  {
    source: '/community/introduction-to-testing-with-mocha-and-keploy',
    destination: '/community/introduction-to-testing-with-mocha-keploy',
    permanent: true,
  },
  {
    source: '/community/frontend-test-automation-using-selenium',
    destination: '/community/how-to-do-frontend-test-automation-using-selenium',
    permanent: true,
  },
  {
    source: '/community/my-keploy-fellowship-journey',
    destination: '/community/my-keploy-api-fellowship-journey-2',
    permanent: true,
  },
  {
    source: '/community/api-vs-webhooks-make-a-github-webhook',
    destination: '/community/apis-vs-webhooks-make-a-github-webhook',
    permanent: true,
  },
  {
    source: '/community/record-and-replay-testing',
    destination: '/community/know-about-record-and-replay-testing',
    permanent: true,
  },
  {
    source: '/community/automated-testing-tools',
    destination: '/community/api-automation-testing-pynt-keploy',
    permanent: true,
  },
  {
    source: '/community/basis-of-postman-and-special-features',
    destination: '/community/postman-features-that-will-help-you-on-your-journey',
    permanent: true,
  },
  {
    source: '/community/building-rest-api-with-springboot-mongodb',
    destination: '/community/writing-a-potions-bank-rest-api-with-spring-boot-mongodb',
    permanent: true,
  },
  {
    source: '/community/testing-with-chatgpt-epic-wins-and-fails-api-testing',
    destination: '/community/testing-with-chatgpt-epic-wins-and-fails',
    permanent: true,
  },
  {
    source: '/community/test-scenarios-vs-test-cases',
    destination: '/community/understanding-the-difference-between-test-scenarios-and-test-cases',
    permanent: true,
  },
  {
    source: '/community/why-end-to-end-testing-is-often-ideal-choice',
    destination: '/community/why-more-end-to-end-testing-is-often-good-enough-for-less-stress',
    permanent: true,
  },
  {
    source: '/community/how-keploy-automates-e2e-testing',
    destination: '/community/what-problem-keploy-solves',
    permanent: true,
  },
  {
    source: '/community/testing-nirvana-unveiled-in-software-development',
    destination: '/community/testing-nirvana-unveiled-what-why-and-how-in-development',
    permanent: true,
  },
  {
    source: '/community/branch-coverage-in-software-testing',
    destination: '/community/understanding-branch-coverage-in-software-testing',
    permanent: true,
  },
  {
    source: '/community/how-to-choose-your-api-performance-testing-tool-a-guide-for-different-use-cases',
    destination: '/community/how-to-choose-your-api-performance-testing-tool-a-guide',
    permanent: true,
  },
  {
    source: '/community/bdd-testing-with-cucumber-js',
    destination: '/community/bdd-testing-with-cucumber',
    permanent: true,
  },
  {
    source: '/community/improving-code-quality-and-accelerating-development-the-continuous-testing-way',
    destination: '/community/understand-the-role-of-continuous-testing-in-ci-cd',
    permanent: true,
  },
  {
    source: '/community/writing-test-cases-for-cron-job-testing',
    destination: '/community/writing-test-cases-for-cron-jobs-testing',
    permanent: true,
  },
  {
    source: '/community/how-i-simulate-a-response-from-a-third-party',
    destination: '/community/how-i-simulated-a-response-from-a-third-party-app',
    permanent: true,
  },
  {
    source: '/community/how-to-write-comments-in-json',
    destination: '/community/4-ways-to-write-comments-in-json',
    permanent: true,
  },
  {
    source: '/community/what-is-api-integration-guide-need-and-best-practices',
    destination: '/community/api-integration-importance-and-best-practices',
    permanent: true,
  },
  {
    source: '/community/how-to-determine-if-a-key-is-present-in-a-javascript-object',
    destination: '/community/verify-if-a-key-is-present-in-a-js-object',
    permanent: true,
  },
  {
    source: '/community/developers-guide-to-smoke-testing-ensuring-basic-functionality',
    destination: '/community/smoke-testing',
    permanent: true,
  },
  {
    source: '/community/why-testing-matters-a-ultimate-guide-to-software-testing',
    destination: '/community/why-manual-testing-matters-a-ultimate-guide-to-software-testing',
    permanent: true,
  },
  {
    source: '/community/free-api-testing-tools',
    destination: '/community/api-testing-tools',
    permanent: true,
  },
  {
    source: '/community/best-ides-for-python-in-2024',
    destination: '/community/top-5-best-ides-to-use-for-python-in-2024',
    permanent: true,
  },
  {
    source: '/community/javascript-random-number-guide',
    destination: '/community/javascript-random-number',
    permanent: true,
  },
  {
    source: '/community/functional-testing',
    destination: '/community/functional-testing-an-in-depth-overview',
    permanent: true,
  },
  {
    source: '/community/finding-elements-in-a-list-using-python',
    destination: '/community/guide-finding-elements-in-a-list-using-python',
    permanent: true,
  },
  {
    source: '/community/how-to-exit-full-screen-on-mac-a-step-by-step-guide',
    destination: '/community/how-to-exit-full-screen-on-mac',
    permanent: true,
  },
  {
    source: '/community/why-a-test-strategy-is-critical-for-your-project-success',
    destination: '/community/a-test-strategy-is-critical-for-your-project-success',
    permanent: true,
  },
  {
    source: '/community/top-5-must-use-vs-code-extensions-for-developers-in-2024',
    destination: '/community/top-5-must-use-vs-code-extensions-for-developers-in-2025',
    permanent: true,
  },
  {
    source: '/community/how-to-resolve-the-cannot-use-import-statement-outside-a-module-error',
    destination: '/community/cannot-use-import-statement-outside-a-module',
    permanent: true,
  },
  {
    source: '/community/the-rise-of-no-code-api-testing-frameworks-tools-and-best-practices',
    destination: '/community/no-code-api-testing-tools',
    permanent: true,
  },
  {
    source: '/community/system-testing-vs-integration-testing-why-they-matter',
    destination: '/community/system-testing-vs-integration-testing',
    permanent: true,
  },
  {
    source: '/community/unit-testing-vs-end-to-end-testing-key-differences-best-tools',
    destination: '/community/unit-testing-vs-end-to-end-testing',
    permanent: true,
  },
  {
    source: '/community/what-is-test-planning-an-introduction-and-overview',
    destination: '/community/what-is-test-planning',
    permanent: true,
  },
  {
    source: '/community/ai-testing-and-prompt-engineering-optimizing-automation-and-accuracy',
    destination: '/community/ai-testing-prompt-engineering',
    permanent: true,
  },
  {
    source: '/community/docker-vs-podman',
    destination: '/community/podman-vs-docker',
    permanent: true,
  },
  {
    source: '/community/best-practices-and-tools-for-software-unit-testing',
    destination: '/community/tools-for-software-unit-testing',
    permanent: true,
  },
  {
    source: '/community/how-to-automate-test-case-generation-for-faster-api-testing',
    destination: '/community/test-case-generation-for-faster-api-testing',
    permanent: true,
  },
  {
    source: '/community/what-is-scripting-a-complete-guide-to-scripting-use-cases-and-benefits',
    destination: '/community/what-is-scripting',
    permanent: true,
  },
  {
    source: '/community/understanding-the-concept-of-software-egg-and-its-significance',
    destination: '/community/software-egg-explained',
    permanent: true,
  },
  {
    source: '/community/top-10-tips-and-tricks-for-macbook-with-touch-bar-users',
    destination: '/community/tips-macbook-with-touch-bar-users',
    permanent: true,
  },
  {
    source: '/community/the-evolution-of-testing-frameworks-how-ai-is-revolutionizing-software-quality-assurance',
    destination: '/community/ai-revolutionizes-software-qa-testing-frameworks',
    permanent: true,
  },
  {
    source: '/community/10-essential-unit-testing-best-practices-for-bug-free-code',
    destination: '/community/10-unit-testing-best-practices',
    permanent: true,
  },
  {
    source: '/community/boost-your-software-quality-with-assertion-testing-techniques',
    destination: '/community/assertion-testing-techniques',
    permanent: true,
  },
  {
    source: '/community/how-static-code-analysis-improves-code-quality-and-security',
    destination: '/community/static-code-analysis',
    permanent: true,
  },
  {
    source: '/community/efficient-software-development-with-the-best-ci-tools',
    destination: '/community/top-ci-tools-for-efficient-software-development',
    permanent: true,
  },
  {
    source: '/community/top-10-developer-communities-to-be-a-part-of-in-2025',
    destination: '/community/10-developer-communities-to-be-a-part-of-in-2025',
    permanent: true,
  },
  {
    source: '/community/alpha-vs-beta-testing-key-differences-and-best-practices',
    destination: '/community/alpha-vs-beta-testing',
    permanent: true,
  },
  {
    source: '/community/exploring-the-influence-of-openais-gpt-03-mini-on-technology',
    destination: '/community/impact-of-gpt-03-mini-on-tech',
    permanent: true,
  },
  {
    source: '/community/best-free-code-tester-tools-for-web-and-software-developers',
    destination: '/community/best-free-code-testing-tools-for-web-software-developers',
    permanent: true,
  },
  {
    source: '/community/ai-coding-tools-whats-working-whats-not-and-where-its-headed',
    destination: '/community/ai-coding-tools',
    permanent: true,
  },
  {
    source: '/community/vscode-vs-cursor-which-one-should-you-use-in-2025',
    destination: '/community/vscode-vs-cursor',
    permanent: true,
  },
  {
    source: '/community/inside-the-java-native-interface-jni',
    destination: '/community/java-native-interface',
    permanent: true,
  },
  {
    source: '/community/what-is-rapid-application-development-rad',
    destination: '/community/what-is-rapid-application-development',
    permanent: true,
  },
  {
    source: '/community/mcp-a2a-explained',
    destination: '/community/mastering-mcp-to-a2a',
    permanent: true,
  },
  {
    source: '/community/why-you-need-an-ai-code-checker',
    destination: '/community/ai-code-checker',
    permanent: true,
  },
  {
    source: '/community/testing-methodologies-in-software-testing-a-comprehensive-guide',
    destination: '/community/testing-methodologies-in-software-testing',
    permanent: true,
  },
  {
    source: '/community/defect-management-in-software-testing-process',
    destination: '/community/defect-management-in-software-testing',
    permanent: true,
  },
  {
    source: '/community/master-javascript-array-filter-method-complete-guide-with-examples',
    destination: '/community/javascript-array-filter-method-guide',
    permanent: true,
  },
  {
    source: '/community/react-developer-tools',
    destination: '/community/react-devtools-complete',
    permanent: true,
  },
  {
    source: '/community/data-driven-testing-a-comprehensive-guide',
    destination: '/community/data-driven-testing',
    permanent: true,
  },
  {
    source: '/community/monitor-api-calls-in-chrome-and-validate-flask-apis',
    destination: '/community/monitor-api-calls-chrome-validate-flask-apis',
    permanent: true,
  },
  {
    source: '/community/deepseek-v3-cursor-agent-mode-setup',
    destination: '/community/how-to-use-deepseek-v3-with-cursor-agent-mode',
    permanent: true,
  },
  {
    source: '/community/upload-files-amazon-s3-rest-api-guide',
    destination: '/community/how-to-upload-a-file-to-the-s3-aws-with-using-rest-api',
    permanent: true,
  },
  {
    source: '/community/mockito-spy-your-complete-guide-to-testing-with-real-objects',
    destination: '/community/mockito-spy-your-complete-guide-to-testing',
    permanent: true,
  },
]

module.exports = { blogRedirects }
