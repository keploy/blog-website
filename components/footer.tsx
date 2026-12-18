import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { S3_ASSET_BASE } from "../lib/constants";
import {
  applyDoNotSellOrShare,
  OPEN_COOKIE_PREFERENCES_EVENT,
} from "../lib/cookie-consent";

// Served from S3 (see S3_ASSET_BASE) instead of static imports.
const sideBySideSvg = `${S3_ASSET_BASE}/images/sidebyside-transparent.svg`;
const CNCF = `${S3_ASSET_BASE}/images/cncf-landscape.webp`;
const GSA = `${S3_ASSET_BASE}/images/gsa.webp`;

export default function Footer() {
  const [dnssConfirmed, setDnssConfirmed] = useState(false);

  const handleDoNotSellOrShare = async () => {
    const { wasMarketingAllowed } = await applyDoNotSellOrShare();
    setDnssConfirmed(true);
    if (wasMarketingAllowed && typeof window !== "undefined") {
      window.location.reload();
    }
  };

  const sections = [
    {
      title: "Solutions",
      links: [
        { text: "API Testing", url: "https://keploy.io/api-testing" },
        {
          text: "Integration Testing",
          url: "https://keploy.io/integration-testing",
        },
        { text: "Unit Testing", url: "https://keploy.io/unit-test-generator" },
        {
          text: "VS Code Extension",
          url: "https://marketplace.visualstudio.com/items?itemName=Keploy.keployio",
        },
      ],
    },
    {
      title: "Developers",
      links: [
        { text: "Documentation", url: "https://keploy.io/docs/" },
        {
          text: "CLI Reference",
          url: "https://keploy.io/docs/running-keploy/cli-commands/",
        },
        { text: "Github", url: "https://github.com/keploy/" },
        {
          text: "Getting Started",
          url: "https://keploy.io/docs/server/installation/",
        },
      ],
    },
    {
      title: "Resources",
      links: [
        { text: "Integrations", url: "https://keploy.io/docs/ci-cd/github/" },
        { text: "Tech Blog", url: "https://keploy.io/blog/technology" },
        { text: "Community Blog", url: "https://keploy.io/blog/community" },
      ],
    },
    {
      title: "Company",
      links: [
        { text: "Career", url: "https://keploy.io/about#career" },
        { text: "Privacy", url: "https://keploy.io/legal/privacy-policy" },
        {
          text: "Cookie Policy",
          url: "https://keploy.io/legal/cookie-policy",
        },
      ],
    },
  ];
  return (
    <footer data-testid="site-footer" className="border-t border-gray-200 bg-white">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 my-20">
        <div className="flex flex-col  lg:flex-row gap-4 ">
          <div className="max-lg:ml-10">
            <div className="mr-4 shrink-0 w-52">
              <Link href="https://keploy.io/">
                <Image
                  src={sideBySideSvg}
                  alt="Keploy Logo"
                  width={100}
                  height={50}
                  className="h-[50px] w-[100px] mb-2"
                />
              </Link>
            </div>
            <div className="flex space-x-6 my-4">
              <Link
                target="_blank"
                rel="noopener noreferrer"
                className="text-gray-500 hover:text-gray-500 transition-colors"
                href="https://x.com/Keployio"
              >
                <span className="sr-only">Twitter</span>
                <svg
                  className="w-4 h-4 fill-current"
                  viewBox="0 0 20 20"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M 20.476562 0.00390625 L 24.464844 0.00390625 L 15.753906 10.167969 L 26 23.996094 L 17.976562 23.996094 L 11.691406 15.609375 L 4.503906 23.996094 L 0.511719 23.996094 L 9.828125 13.125 L 0 0.00390625 L 8.226562 0.00390625 L 13.90625 7.671875 Z M 19.078125 21.558594 L 21.285156 21.558594 L 7.027344 2.3125 L 4.65625 2.3125 Z M 19.078125 21.558594"
                    transform="scale(0.8)"
                  />
                </svg>
              </Link>
              <Link
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Follow Keploy on GitHub"
                className="text-gray-500 hover:text-gray-900 transition-colors"
                href="https://github.com/keploy"
              >
                <span className="sr-only">GitHub</span>
                <svg
                  className="w-4 h-4 fill-current"
                  viewBox="0 0 24 24"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
                </svg>
              </Link>
              <Link
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Follow Keploy on LinkedIn"
                className="text-gray-500 hover:text-gray-900 transition-colors"
                href="https://linkedin.com/company/keploy"
              >
                <span className="sr-only">LinkedIn</span>
                <svg
                  className="w-4 h-4 fill-current"
                  viewBox="0 0 24 24"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
                </svg>
              </Link>
              <Link
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Follow Keploy on YouTube"
                className="text-gray-500 hover:text-gray-900 transition-colors"
                href="https://youtube.com/@keploy"
              >
                <span className="sr-only">YouTube</span>
                <svg
                  className="w-4 h-4 fill-current"
                  viewBox="0 0 24 24"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path d="M23.498 6.186a2.997 2.997 0 0 0-2.11-2.123C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.388.518A2.997 2.997 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a2.997 2.997 0 0 0 2.11 2.123c1.883.518 9.388.518 9.388.518s7.505 0 9.388-.518a2.997 2.997 0 0 0 2.11-2.123C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                </svg>
              </Link>
              <Link
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Follow Keploy on Instagram"
                className="text-gray-500 hover:text-gray-900 transition-colors"
                href="https://www.instagram.com/keploy.io/"
              >
                <span className="sr-only">Instagram</span>
                <svg
                  className="w-4 h-4 fill-current"
                  viewBox="0 0 24 24"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
                </svg>
              </Link>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:gap-8 gap-y-10 max-lg:mt-10 lg:grid-cols-4 w-full ">
            {sections.map((section, index) => (
              <div key={index} className="lg:mt-4 max-lg:ml-10">
                <h3 className="font-medium text-gray-600">
                  {section?.title}
                </h3>
                <ul className="mt-4 space-y-3">
                  {section?.links?.map((link, linkIndex) => (
                    <li key={linkIndex}>
                      <Link
                        className="text-sm text-gray-500 hover:text-gray-900 transition-colors"
                        target="_blank"
                        href={link.url}
                      >
                        {link.text}
                      </Link>
                    </li>
                  ))}
                  {section?.title === "Company" && (
                    <>
                      <li>
                        <button
                          type="button"
                          data-testid="footer-cookie-settings"
                          onClick={() => {
                            if (typeof window !== "undefined") {
                              window.dispatchEvent(new Event(OPEN_COOKIE_PREFERENCES_EVENT));
                            }
                          }}
                          className="text-sm text-gray-500 hover:text-gray-900 transition-colors text-left"
                        >
                          Cookie settings
                        </button>
                      </li>
                      <li>
                        <button
                          type="button"
                          data-testid="footer-do-not-sell-share"
                          onClick={() => void handleDoNotSellOrShare()}
                          className="text-sm text-gray-500 hover:text-gray-900 transition-colors text-left"
                        >
                          Do Not Sell or Share My Personal Information
                        </button>
                        {dnssConfirmed && (
                          <p
                            role="status"
                            aria-live="polite"
                            data-testid="footer-do-not-sell-share-status"
                            className="mt-1 text-xs text-green-700"
                          >
                            Your opt-out preference has been saved.
                          </p>
                        )}
                      </li>
                    </>
                  )}
                </ul>
              </div>
            ))}
          </div>
          <div className="w-52 max-lg:mt-10 mt-4 max-lg:ml-10 shrink-0">
            <h6 className="text-primary-300 font-medium mb-2">
              Find us on CNCF Landscape
            </h6>
            <Link
              href="https://landscape.cncf.io/?item=app-definition-and-development--continuous-integration-delivery--keploy"
              target="_blank"
            >
              <Image
                width={200}
                height={100}
                src={CNCF}
                alt="CNCF Landscape"
                className="w-52"
              />
            </Link>
            <Link
              href="https://blog.google/intl/en-in/introducing-the-eighth-cohort-of-google-for-startups-accelerator-india/"
              target="_blank"
            >
              <Image
                width={200}
                height={100}
                src={GSA}
                alt="Google for Startups"
                className="w-52 py-2"
              />
            </Link>
          </div>
        </div>
        <div className="my-12 pt-8 border-t border-gray-200">
          <div className="flex flex-col-reverse md:flex-row md:items-center md:justify-between max-lg:ml-10">
             <p className="mt-8 text-sm text-gray-500 md:mt-0"> Copyright © {new Date().getFullYear()} Keploy Inc</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
