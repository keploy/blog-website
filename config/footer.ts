// Mirrors config/footer.ts in the landing repo so both sites share one footer.
// Root-relative links point at the landing site; components/footer.tsx resolves them.
import { Github, Linkedin, Youtube, Slack, Twitter } from "lucide-react";

export interface FooterLink {
  title: string;
  href: string;
  /** Opens in a new tab. Defaults to true for absolute/external URLs. */
  external?: boolean;
}

export interface FooterColumn {
  title: string;
  links: FooterLink[];
}

export interface SocialLink {
  name: string;
  href: string;
  icon: React.FC<React.SVGProps<SVGSVGElement>>;
}

export interface ComplianceBadge {
  label: string;
  src: string;
}

/** Deep links into keploy.io/docs (verified live). */
export const documentationLinks: FooterLink[] = [
  { title: "Introduction", href: "https://keploy.io/docs/keploy-explained/introduction/" },
  { title: "Quickstart", href: "https://keploy.io/docs/quickstart/quickstart-filter/" },
  { title: "Installation", href: "https://keploy.io/docs/server/installation/" },
  { title: "Chrome Extension", href: "https://keploy.io/docs/running-keploy/api-testing-chrome-extension/" },
  { title: "API Test Generator", href: "https://keploy.io/docs/running-keploy/api-test-generator/" },
  { title: "CLI Commands", href: "https://keploy.io/docs/running-keploy/cli-commands/" },
  { title: "Configuration", href: "https://keploy.io/docs/running-keploy/configuration-file/" },
  { title: "Custom Mocks", href: "https://keploy.io/docs/running-keploy/custom-mocks/" },
  { title: "Test Coverage", href: "https://keploy.io/docs/quickstart/code-coverage/" },
  { title: "Kubernetes", href: "https://keploy.io/docs/quickstart/k8s-proxy/" },
  { title: "CI/CD (GitHub)", href: "https://keploy.io/docs/ci-cd/github/" },
];

/**
 * The footer's navigation columns (TestMu / LambdaTest scale) — surfaces the
 * whole site: products, solutions, a glossary "Learn" column, documentation
 * deep links, resources/reports, company, top comparison pages, and the latest
 * changelog releases. Rendered left-to-right across the grid.
 */
export const megaColumnsDocs: FooterColumn[] = [
  {
    title: "Products",
    links: [
      { title: "API Testing", href: "/api-testing" },
      { title: "Regression Testing", href: "/regression-testing" },
      { title: "Contract Testing", href: "/contract-testing" },
      { title: "Integration Testing", href: "/integration-testing" },
      { title: "Record & Replay", href: "/record-replay-testing" },
      { title: "Test Case Generator", href: "/test-case-generator" },
      { title: "Test Data Generator", href: "/test-data-generator" },
      { title: "Code Coverage", href: "/code-quality" },
    ],
  },
  {
    title: "Solutions",
    links: [
      { title: "CI/CD API Testing", href: "/ci-cd-api-testing" },
      { title: "E2E Testing", href: "/e2e-testing" },
      { title: "eBPF Testing", href: "/ebpf-testing" },
      { title: "Flaky Tests", href: "/flaky-tests" },
      { title: "AI Test Automation", href: "/ai-test-automation" },
      { title: "AI Code Generation", href: "/ai-code-generation" },
      { title: "Developer Productivity", href: "/developer-productivity" },
      { title: "Testing by Stack", href: "/testing" },
      { title: "SAP Migration", href: "/sap-migration" },
      { title: "Noise & Secret Mgmt", href: "/noise-secret-management" },
    ],
  },
  {
    title: "Learn",
    links: [
      { title: "What is API Testing", href: "/what-is-api-testing" },
      { title: "What is Integration Testing", href: "/what-is-integration-testing" },
      { title: "What is Regression Testing", href: "/blog/community/regression-testing-an-introductory-guide" },
      { title: "What is Test Automation", href: "/what-is-test-automation" },
      { title: "What is eBPF", href: "/what-is-ebpf" },
      { title: "Test Automation Guide", href: "/test-automation-guide" },
    ],
  },
  {
    title: "Documentation",
    links: documentationLinks,
  },
  {
    title: "Resources",
    links: [
      { title: "Blog", href: "https://keploy.io/blog" },
      // Blog-only links (not in landing's footer): the navbar has no search, tag or author links.
      { title: "Search the Blog", href: "https://keploy.io/blog/search", external: false },
      { title: "Blog Tags", href: "https://keploy.io/blog/tag", external: false },
      { title: "Blog Authors", href: "https://keploy.io/blog/authors", external: false },
      { title: "GitHub", href: "https://github.com/keploy" },
      { title: "Community (Slack)", href: "https://keploy.io/slack" },
      { title: "Tutorials", href: "https://www.youtube.com/playlist?list=PLuImHQnqnB_b3MbF1_873XeMhXkaZPpwV" },
      { title: "Migration Guide", href: "https://keploy.io/blog/technology/migration-guide-from-restassured-to-keploy" },
      { title: "G2 Reviews", href: "https://www.g2.com/products/keploy/reviews" },
      { title: "FAQ", href: "/faq" },
      { title: "SaaS API Testing", href: "/saas-api-testing" },
      { title: "AI Test Automation Trends", href: "/ai-for-test-automation-trends" },
      { title: "Healthcare API Security", href: "/healthcare-api-testing-security-report" },
    ],
  },
  {
    title: "Company",
    links: [
      { title: "About Us", href: "/about" },
      { title: "Careers", href: "/about#career" },
      { title: "Events", href: "/events" },
      { title: "GitTogether", href: "/gittogether" },
      { title: "Pricing", href: "/pricing" },
      { title: "Affiliates Program", href: "/affiliates-program" },
      { title: "OSS Sponsorship", href: "/oss-sponsorship" },
      { title: "Trust Center", href: "https://trust.keploy.io" },
    ],
  },
  {
    title: "Compare Pages",
    links: [
      { title: "Postman", href: "/compare/postman" },
      { title: "Swagger", href: "/compare/swagger" },
      { title: "SoapUI", href: "/compare/soapui" },
      { title: "Katalon", href: "/compare/katalon" },
      { title: "REST Assured", href: "/compare/rest-assured" },
      { title: "Insomnia", href: "/compare/insomnia" },
      { title: "BrowserStack", href: "/compare/browserstack" },
      { title: "LambdaTest", href: "/compare/lambdatest" },
      { title: "Testsigma", href: "/compare/testsigma" },
      { title: "Mockito", href: "/compare/mockito" },
      { title: "View all →", href: "/compare" },
    ],
  },
  {
    title: "Stack Testing",
    links: [
      { title: "MongoDB", href: "/testing/mongodb" },
      { title: "PostgreSQL", href: "/testing/postgresql" },
      { title: "MySQL", href: "/testing/mysql" },
      { title: "Redis", href: "/testing/redis" },
      { title: "Elasticsearch", href: "/testing/elasticsearch" },
      { title: "Kafka", href: "/testing/kafka" },
      { title: "RabbitMQ", href: "/testing/rabbitmq" },
      { title: "gRPC", href: "/testing/grpc" },
      { title: "Testing by stack →", href: "/testing" },
    ],
  },
  {
    title: "Changelog",
    links: [
      { title: "Self-Healing Tests", href: "/product-updates/self-healing-tests" },
      { title: "Traffic Recording", href: "/product-updates/traffic-recording" },
      { title: "Environment Replay", href: "/product-updates/environment-replay" },
      { title: "Intelligent Edge Testing", href: "/product-updates/intelligent-edge-testing" },
      { title: "Full API Flow Coverage", href: "/product-updates/full-api-flow-coverage" },
      { title: "View all →", href: "/product-updates" },
    ],
  },
];

export const socialLinks: SocialLink[] = [
  { name: "X", href: "https://x.com/keployio", icon: Twitter },
  { name: "GitHub", href: "https://github.com/keploy", icon: Github },
  { name: "LinkedIn", href: "https://www.linkedin.com/company/keploy", icon: Linkedin },
  { name: "YouTube", href: "https://www.youtube.com/@keploy", icon: Youtube },
  { name: "Slack", href: "https://keploy.io/slack", icon: Slack },
];

/** SOC 2 / ISO 27001 / GDPR / HIPAA — assets shared with the Trust section. */
export const complianceBadges: ComplianceBadge[] = [
  { label: "SOC 2 Type II", src: "https://keploy.io/images/landing-v2/trust-section/soc-1.webp" },
  { label: "ISO 27001", src: "https://keploy.io/images/landing-v2/trust-section/iso.png" },
  { label: "GDPR", src: "https://keploy.io/images/landing-v2/trust-section/gdpr-logo.png" },
  { label: "HIPAA", src: "https://keploy.io/images/landing-v2/trust-section/hipaa-logo.png" },
];

export const legalLinks: FooterLink[] = [
  { title: "Privacy Policy", href: "/legal/privacy-policy" },
  { title: "Terms of Service", href: "/legal/terms-of-service" },
  { title: "Cookie Policy", href: "/legal/cookie-policy" },
  { title: "Security", href: "/legal/security" },
  { title: "CCPA", href: "/legal/CCPA" },
  { title: "AUP", href: "/legal/aup" },
  { title: "DPA", href: "/legal/data-processing-addendum" },
  { title: "AI Terms", href: "/legal/ai-terms" },
];

export const footerSettings = {
  companyName: "Keploy",
  tagline: "Record real traffic, replay it as reliable tests.",
  trustCenterUrl: "https://trust.keploy.io",
  getStartedUrl: "https://app.keploy.io",
  bookDemoUrl: "https://calendar.app.google/cXVaj6hbMUjvmrnt9",
  headquarters: {
    line1: "850 New Burton Road, Suite 201",
    line2: "Dover, DE 19904, USA",
  },
};

/** Contact inboxes surfaced in the footer's bottom section. */
export const contactInquiries: { label: string; email: string }[] = [
  { label: "General inquiries", email: "hello@keploy.io" },
  { label: "Legal inquiries", email: "legal@keploy.io" },
  { label: "Support inquiries", email: "support@keploy.io" },
];
