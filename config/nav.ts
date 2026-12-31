// Copied from the landing repo (config/nav.ts) so the blog navbar matches keploy.io.
// The blog runs under basePath /blog, so landing's relative links and images are
// made absolute to https://keploy.io here (next/link would otherwise add /blog).
// Its menu images are copied into public/images/landing-nav, the large SVGs as WebP
// because next/image serves SVGs at full size. next/image doesn't add
// basePath to string paths, so they are written with /blog.
import { FeaturedCardIcons } from "../components/navbar/icons";

import {
  BookOpen,
  Code,
  Terminal,
  Building,
  Server,
  Webhook,
  Puzzle,
  RefreshCcw,
  GanttChart,
  Database,
  FileCode2,
  GitBranch,
  Github,
  MessageSquare,
  Users,
  Zap,
  Trophy,
  BookMarked,
  Newspaper,
  PlayCircle,
  Library,
  GitFork,
  Coffee,
  Target,
} from "lucide-react";

const IntegrationTest = { src: "/blog/images/landing-nav/integration-test.webp", width: 1040, height: 509 };
const APITest = { src: "/blog/images/landing-nav/api-test.webp", width: 1040, height: 690 };
const DocsImg = { src: "/blog/images/landing-nav/doc.webp", width: 875, height: 998 };
const BlogImg = { src: "/blog/images/landing-nav/blogs.svg", width: 875, height: 998 };
const CodeCoverage = { src: "/blog/images/landing-nav/code-coverages.svg", width: 611, height: 810 };
const DeveloperProductivity = { src: "/blog/images/landing-nav/developer-productivity.svg", width: 611, height: 810 };
// Code Coverage card art. The file is named unit-testing.webp but shows a coverage gauge;
// code-coverages.svg is already used by the Code Quality card.
const CoverageGauge = { src: "/blog/images/landing-nav/unit-testing.webp", width: 1027, height: 775 };
const Cicd = { src: "/blog/images/landing-nav/ci-cd.svg", width: 611, height: 810 };
const AboutUs = "/blog/images/landing-nav/about-us.webp";
const Events = { src: "/blog/images/landing-nav/events.webp", width: 424, height: 468 };
const PartnerWithUs = { src: "/blog/images/landing-nav/partner-with-us.webp", width: 432, height: 228 };
const ContactUs = { src: "/blog/images/landing-nav/resource-1.svg", width: 583, height: 428 };
const CommunityBg = { src: "/blog/images/landing-nav/resource-2.webp", width: 583, height: 428 };
const SaasWhitePaper = { src: "/blog/images/landing-nav/resource-5.png", width: 540, height: 312 };

export const productsNav = {
  mainColumns: [
    {
      title: "Core Products",
      isClickable: false, // no landing page for this heading
      items: [
        {
          title: "Open Source Testing",
          href: "https://github.com/keploy/keploy",
          description: "Free self-hosted testing solution",
          icon: Terminal,
          iconColor: "text-green-600",
        },
        {
          title: "Enterprise Solution",
          href: "https://app.keploy.io",
          description: "Advanced features for teams",
          icon: Building,
          iconColor: "text-blue-600",
        },
      ],
    },
    {
      title: "Key Features",
      isClickable: false, // no landing page for this heading
      items: [
        {
          title: "API Recording & Replay",
          href: "https://keploy.io/docs/concepts/what-is-keploy/#step-1--record-unique-network-interactions-as-test-case",
          description: "Record and replay API calls",
          icon: Webhook,
          iconColor: "text-indigo-600",
        },
        {
          title: "Automatic Mocking",
          href: "https://keploy.io/docs/concepts/reference/glossary/mocks/#overcoming-the-challenges",
          description: "Smart dependency mocking",
          icon: Puzzle,
          iconColor: "text-orange-600",
        },
        {
          title: "CI/CD Integration",
          href: "https://keploy.io/docs/concepts/what-are-keploy-features/#-combined-test-coverage-in-cicd",
          description: "Seamless pipeline integration",
          icon: RefreshCcw,
          iconColor: "text-cyan-600",
        },
        {
          title: "Multi Purpose Mocks",
          href: "https://keploy.io/docs/concepts/what-are-keploy-features/#%EF%B8%8F-multi-purpose-mocks",
          description: "Flexible mock generation",
          icon: GanttChart,
          iconColor: "text-pink-600",
        },
      ],
    },
  ],
  featuredContent: {
    title: "Customer Stories",
    isClickable: true,
    href: "#0",
    quickLinksTitle: "Quick Resources",
    featuredCard: {
      title: "Maruti Suzuki: How Test Automation Reduced Release Cycles by 70%",
      logo: FeaturedCardIcons.client01,
      logoBg: "bg-blue-50",
      href: "https://www.g2.com/products/keploy/",
      target: "_blank"
    },
    links: [
      // {
      //   title: "Compare Plans",
      //   href: "#pricing",
      //   icon: Trophy,
      //   iconColor: "text-yellow-600",
      // },
      {
        title: "Read Tech Blogs",
        href: "https://keploy.io/blog",
        icon: BookMarked,
        iconColor: "text-emerald-600",
      },
      {
        title: "Schedule Demo",
        href: "https://calendar.app.google/cXVaj6hbMUjvmrnt9",
        icon: PlayCircle,
        iconColor: "text-red-600",
      },
    ],
  },
  cardContent:[
    {
      title: "Regression Testing",
      description: "Capture traffic, replay safely, and confirm responses before shipping.",
      href: "https://keploy.io/regression-testing",
      image: APITest, 
      fontColor: "text-primary/80",
    },
    {
      title: "Contract Testing",
      description: "Automatically create and validate API contracts",
      href: "https://keploy.io/contract-testing",
      image: "/blog/images/landing-nav/first-party/review-logos/contract-testing-nav.png",
      fontColor: "text-primary/80",
    },
    {
      title: "Integration Testing",
      description: "Open-source testing infrastructure for devs",
      href: "https://keploy.io/integration-testing",
      image: IntegrationTest,
      fontColor: "text-primary/80",
    },
    {
      title: "Digital Twin Sandboxing",
      description: "Gives you digital twins of live environments to test new code safely, securely and fast.",
      href: "https://keploy.io/api-testing",
      image: "/blog/images/landing-nav/first-party/review-logos/navbar-digitwin.png",
      fontColor: "text-primary/80",
    },
  ],
  footerLinks: [
    {
      title: "Test Case Generator",
      description: "Auto-generate test cases from real API traffic",
      href: "https://keploy.io/test-case-generator",
    },
    {
      title: "Test Data Generator",
      description: "Generate realistic, production-grade test data instantly",
      href: "https://keploy.io/test-data-generator",
    },
  ],
};
// changed 'keploy.io/test-data-generator' to '/test-data-generator'
export const solutionsNav = {
  mainColumns: [
    {
      title: "Testing Types",
      isClickable: false, // no landing page for this heading
      items: [
        {
          title: "Test Data Generation",
          href: "https://keploy.io/test-data-generator",
          description: "Generate realistic test data",
          icon: Database,
          iconColor: "text-blue-600",
        },
        {
          title: "Test Case Generation",
          href: "https://keploy.io/test-case-generator",
          description: "Auto-generate test cases",
          icon: FileCode2,
          iconColor: "text-purple-600",
        },
        {
          title: "Unit Testing",
          href: "https://keploy.io/unit-test-generator",
          description: "Automated unit tests",
          icon: Code,
          iconColor: "text-green-600",
        },
        {
          title: "Code Coverage",
          href: "https://keploy.io/code-coverage",
          description: "Comprehensive coverage analysis",
          icon: Server,
          iconColor: "text-indigo-600",
        },
      ],
    },
    {
      title: "Testing Methods",
      isClickable: false, // no landing page for this heading
      items: [
        {
          title: "CI Testing",
          href: "https://keploy.io/ci-cd-api-testing",
          description: "Continuous integration testing",
          icon: RefreshCcw,
          iconColor: "text-cyan-600",
        },
        {
          title: "Regression Testing",
          href: "https://keploy.io/regression-testing",
          description: "Automated regression tests",
          icon: GitBranch,
          iconColor: "text-orange-600",
        },
        {
          title: "API Testing",
          href: "https://keploy.io/api-testing",
          description: "End-to-end API testing",
          icon: Webhook,
          iconColor: "text-pink-600",
        },
        {
          title: "Contract Testing",
          href: "https://keploy.io/contract-testing",
          description: "API contract validation",
          icon: FileCode2,
          iconColor: "text-yellow-600",
        },
      ],
    },
  ],
  featuredContent: {
    title: "Success Stories",
    quickLinksTitle: "Integration Resources",
    isClickable: true,
    href: "https://www.g2.com/products/keploy/",
    target: "_blank",
    featuredCard: {
      title: "Maruti Suzuki",
      subtitle: "Achieving 87% API Test Coverage with Keploy",
      logo: FeaturedCardIcons.client01,
      logoBg: "bg-indigo-50",
      href: "https://www.g2.com/products/keploy/",
      target: "_blank"
    },
    links: [
      {
        title: "View All Integrations",
        href: "https://keploy.io/docs/ci-cd/github/",
        icon: Puzzle,
        iconColor: "text-violet-600",
      },
      // {
      //   title: "Integration Docs",
      //   href: "https://keploy.io/docs/ci-cd/github/",
      //   icon: BookOpen,
      //   iconColor: "text-emerald-600",
      // },
      // {
      //   title: "Request Integration",
      //   href: "https://keploy.io/integrations/request",
      //   icon: MessageSquare,
      //   iconColor: "text-blue-600",
      // },
    ],
  },
  cardContent:[
    {
      title: "Code Quality",
      href: "https://keploy.io/code-quality",
      image: CodeCoverage,
    },
    {
      title: "Code Coverage",
      href: "https://keploy.io/code-coverage",
      image: CoverageGauge,
    },
    {
      title: "Developer Productivity",
      href: "https://keploy.io/developer-productivity",
      image: DeveloperProductivity,
    },
    {
      title: "CI Pipelines",
      href: "https://keploy.io/docs/ci-cd/github/",
      image: Cicd,
    },
    {
      title: "SAP Migration",
      href: "https://keploy.io/sap-migration",
      image: "/blog/images/landing-nav/first-party/review-logos/sap-navbar.png",
    },
  ]
};

export const developersNav = {
  mainColumns: [
    {
      title: "Documentation",
      isClickable: true,
      href: "https://keploy.io/docs/",
      items: [
        {
          title: "Getting Started",
          href: "https://keploy.io/docs/",
          description: "Quick setup guide",
          icon: Zap,
          iconColor: "text-yellow-600",
        },
        {
          title: "API Reference",
          href: "https://keploy.io/docs/running-keploy/cli-commands/",
          description: "Detailed API documentation",
          icon: Code,
          iconColor: "text-purple-600",
        },
        {
          title: "Tutorials",
          href: "https://www.youtube.com/playlist?list=PLuImHQnqnB_b3MbF1_873XeMhXkaZPpwV",
          description: "Step-by-step guides",
          icon: BookOpen,
          iconColor: "text-blue-600",
        },
        {
          title: "FAQs",
          href: "https://keploy.io/faq",
          description: "Testing guidelines",
          icon: Trophy,
          iconColor: "text-green-600",
        },
      ],
    },
    {
      title: "Developer Resources",
      isClickable: false, // no landing page for this heading
      items: [
        // {
        //   title: "Integration Guides",
        //   href: "https://keploy.io/docs/ci-cd/github/",
        //   description: "Setup instructions",
        //   icon: Puzzle,
        //   iconColor: "text-indigo-600",
        // },
        {
          title: "Community Articles",
          href: "https://keploy.io/blog/community",
          description: "Developer stories",
          icon: Newspaper,
          iconColor: "text-orange-600",
        },
        {
          title: "Technical Blog",
          href: "https://keploy.io/blog/technology",
          description: "Deep dive articles",
          icon: BookMarked,
          iconColor: "text-pink-600",
        },
        {
          title: "GitHub",
          href: "https://github.com/keploy/keploy",
          description: "Open source code",
          icon: Github,
          iconColor: "text-gray-600",
        },
      ],
    },
  ],
  featuredContent: {
    title: "Featured Story",
    quickLinksTitle: "Community Links",
    isClickable: true,
    href: "https://keploy.io/case-studies",
    featuredCard: {
      title: "Finneva: How Automated Testing Enabled 3x Faster Development",
      logo: FeaturedCardIcons.client04,
      logoBg: "bg-gray-50",
      href: "https://www.g2.com/products/keploy/",
      target: "_blank"
    },
    links: [
      {
        title: "Slack",
        href: "https://keploy.io/slack",
        icon: MessageSquare,
        iconColor: "text-indigo-600",
      },
      {
        title: "Twitter",
        href: "https://twitter.com/keployio",
        icon: Library,
        iconColor: "text-violet-600",
      },
      {
        title: "Youtube",
        href: "https://www.youtube.com/@keploy",
        icon: MessageSquare,
        iconColor: "text-indigo-600",
      },
      {
        title: "Contribute",
        href: "https://keploy.io/docs/keploy-explained/contribution-guide/",
        icon: GitFork,
        iconColor: "text-emerald-600",
      },
    ],
  },
  cardContent:[
    {
      title: "Docs",
      href: "https://keploy.io/docs/",
      image: DocsImg,
      minHeight: "min-h-[200px]",
    },
    {
      title: "Technical Blog",
      href: "https://keploy.io/blog",
      image: BlogImg,
      minHeight: "min-h-[180px]",
    },
  ],
  developerStackedCards:[
    {
      title: "Community Stories",
      subtitle: "Insights and Stories",
      href: "https://www.g2.com/products/keploy/reviews",
      icon: "/blog/images/landing-nav/heart.svg",
      badge: "Badge",
    },
    {
      title: "Tutorials",
      subtitle: "Learning by Doing",
      href: "https://www.youtube.com/playlist?list=PLuImHQnqnB_b3MbF1_873XeMhXkaZPpwV",
      icon: "/blog/images/landing-nav/book.svg",
      badge: "Badge",
    },
    {
      title: "Migration Guide",
      subtitle: "Upgrade With Confidence",
      href: "https://keploy.io/blog/technology/migration-guide-from-restassured-to-keploy",
      icon: "/blog/images/landing-nav/user-manual.svg",
      badge: "Badge",
    },
  ]
};

export const resourcesNav = {
  mainColumns: [
    {
      title: "Company",
      isClickable: false, // no landing page for this heading
      items: [
        {
          title: "About Us",
          href: "https://keploy.io/about",
          description: "Our story and mission",
          icon: Users,
          iconColor: "text-blue-600",
        },
        // {
        //   title: "Contact",
        //   href: "https://keploy.io/contact",
        //   description: "Get in touch",
        //   icon: MessageSquare,
        //   iconColor: "text-green-600",
        // },
        {
          title: "Careers",
          href: "https://keploy.io/about#career",
          description: "Join our team",
          icon: Building,
          iconColor: "text-purple-600",
        },
        // {
        //   title: "Pricing",
        //   href: "#pricing",
        //   description: "Plans and packages",
        //   icon: Database,
        //   iconColor: "text-indigo-600",
        // },
      ],
    },
    {
      title: "Learning Center",
      isClickable: false, // no landing page for this heading
      items: [
        // {
        //   title: "Case Studies",
        //   href: "https://keploy.io/case-studies",
        //   description: "Customer success stories",
        //   icon: BookMarked,
        //   iconColor: "text-pink-600",
        // },
        {
          title: "Blog",
          href: "https://keploy.io/blog",
          description: "News and updates",
          icon: Newspaper,
          iconColor: "text-orange-600",
        },
        {
          title: "Events",
          href: "https://lu.ma/keploy",
          description: "Join us at events",
          icon: PlayCircle,
          iconColor: "text-red-600",
        },
        // {
        //   title: "Newsletter",
        //   href: "https://keploy.io/newsletter",
        //   description: "Stay updated",
        //   icon: Coffee,
        //   iconColor: "text-yellow-600",
        // },
      ],
    },
  ],
  featuredContent: {
    title: "Featured Content",
    quickLinksTitle: "Popular Resources",
    isClickable: true,
    href: "https://keploy.io/blog/technology/migration-guide-from-restassured-to-keploy",
    featuredCard: {
      title:
        "Migrating from RestAssured to Keploy",
      logo: FeaturedCardIcons.client02,
      href: "https://keploy.io/blog/technology/migration-guide-from-restassured-to-keploy",
      logoBg: "bg-gray-50",
    },
    links: [
      {
        title: "Latest Articles",
        href: "https://keploy.io/blog",
        icon: Newspaper,
        iconColor: "text-cyan-600",
      },
      {
        title: "Upcoming Events",
        href: "https://lu.ma/keploy",
        icon: PlayCircle,
        iconColor: "text-purple-600",
      },
      // {
      //   title: "Community",
      //   href: "https://keploy.io/community",
      //   icon: Users,
      //   iconColor: "text-green-600",
      // },
    ],
  },
  cardContent:[
    {
      title: "Career",
      href: "https://keploy.io/about",
      image: AboutUs,
      minHeight: "min-h-[200px]",
      fontColor: "text-white",
    },
    {
      title: "Partner With Us",
      href: "https://calendar.app.google/cXVaj6hbMUjvmrnt9",
      image: PartnerWithUs,
      minHeight: "min-h-[180px]",
      fontColor: "text-white",

    },
    {
      title: "Events",
      href: "https://keploy.io/events",
      image: Events,
      minHeight: "min-h-[180px]",
      fontColor: "text-white",
    },
  ],
  resourceStackedCards: [
    {
      title: "Contact Us",
      subtitle: "", 
      href: "https://calendar.app.google/cXVaj6hbMUjvmrnt9", 
      icon: "/blog/images/landing-nav/circle-arrow.svg", 
      backgroundImage: ContactUs,
      // badge: "Optional Badge", 
    },
    {
      title: "GitHub Community",
      subtitle: "", 
      href: "https://github.com/keploy", 
      icon: "/blog/images/landing-nav/circle-arrow.svg", 
      backgroundImage: CommunityBg,
      // badge: "Optional Badge", 
    },
    {
      title: "AI Testing Trends Report",
      subtitle: "", 
      href: "https://keploy.io/ai-for-test-automation-trends", 
      icon: "/blog/images/landing-nav/circle-arrow.svg", 
      backgroundImage: SaasWhitePaper,
      // badge: "Optional Badge", x
    },
    {
      title: "Affiliates Program",
      subtitle: "",
      href: "https://keploy.io/affiliates-program",
      icon: "/blog/images/landing-nav/circle-arrow.svg",
      backgroundImage: ContactUs,
      // badge: "Optional Badge", x
    },
  ],
  footerLinks: [
    {
      title: "SaaS API Testing Report",
      description: "API testing and security benchmarks for SaaS platforms",
      href: "https://keploy.io/saas-api-testing",
    },
    {
      title: "Healthcare API Security Report",
      description: "API testing and security benchmarks for healthcare platforms",
      href: "https://keploy.io/healthcare-api-testing-security-report",
    },
  ],
};

export const footerLinks = {
  solutions: [
    { title: "Test Generation", href: "https://keploy.io/test-case-generator" },
    { title: "API Testing", href: "https://keploy.io/api-testing" },
    { title: "Mock Generation", href: "https://keploy.io/test-data-generator" },
    { title: "CI/CD Integration", href: "https://keploy.io/docs/ci-cd/github/" },
  ],
  support: [
    { title: "Documentation", href: "https://keploy.io/docs/" },
    { title: "Help Center", href: "https://keploy.io/slack" },
    // { title: "Status", href: "https://keploy.io/status" },
    // { title: "Contact", href: "https://keploy.io/contact" },
  ],
  company: [
    { title: "About", href: "https://keploy.io/about" },
    { title: "Blog", href: "https://keploy.io/blog" },
    { title: "Careers", href: "https://keploy.io/about#career" },
    // { title: "Press", href: "https://keploy.io/press" },
  ],
  legal: [
    { title: "Privacy", href: "https://keploy.io/legal/privacy-policy" },
    // { title: "Terms", href: "https://keploy.io/terms" },
    // { title: "Security", href: "https://keploy.io/security" },
  ],
};


