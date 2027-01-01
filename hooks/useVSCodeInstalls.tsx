import { useEffect, useState } from "react";

const MARKETPLACE_URL =
  "https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery";
const EXTENSION_ID = "Keploy.keployio";
const FALLBACK_INSTALLS = "540K";

type InstallsListener = (installs: string) => void;

// Module-level store shared by every Vscode counter on the page (desktop
// navigation and mobile menu). Without it each instance fetches on its own and
// the later-mounted mobile menu renders the hardcoded fallback until its own
// request resolves, so the two navigations can display different numbers.
let sharedInstalls: string | null = null;
let inFlightRequest: Promise<string | null> | null = null;
const listeners = new Set<InstallsListener>();

function publishInstalls(installs: string) {
  sharedInstalls = installs;
  listeners.forEach((listener) => listener(installs));
}

async function requestInstalls(): Promise<string | null> {
  try {
    const response = await fetch(MARKETPLACE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json;api-version=7.1-preview.1",
      },
      body: JSON.stringify({
        filters: [
          {
            criteria: [
              {
                filterType: 7,
                value: EXTENSION_ID,
              },
            ],
          },
        ],
        flags: 914,
      }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    const count = data.results[0]?.extensions[0]?.statistics?.find(
      (stat: { statisticName: string }) => stat.statisticName === "install"
    )?.value;
    if (typeof count !== "number" || count <= 0) return null;
    const formattedCount = formatInstallCount(count);
    publishInstalls(formattedCount);
    return formattedCount;
  } catch {
    return null;
  }
}

function loadInstalls(): Promise<string | null> {
  if (!inFlightRequest) {
    inFlightRequest = requestInstalls().finally(() => {
      inFlightRequest = null;
    });
  }
  return inFlightRequest;
}

export function useVSCodeInstalls(initialInstalls = FALLBACK_INSTALLS) {
  const [installs, setInstalls] = useState(sharedInstalls ?? initialInstalls);

  useEffect(() => {
    listeners.add(setInstalls);
    if (sharedInstalls) {
      setInstalls(sharedInstalls);
    } else {
      void loadInstalls();
    }
    return () => {
      listeners.delete(setInstalls);
    };
  }, []);

  return installs;
}

function formatInstallCount(count: number): string {
  if (count >= 1_000_000) {
    const millions = count / 1_000_000;
    return millions < 100
      ? `${(Math.round(millions * 10) / 10).toString().replace(/\.0$/, "")}M`
      : `${Math.round(millions)}M`;
  }
  if (count >= 100_000) {
    return `${Math.round(count / 1_000)}K`;
  }
  if (count >= 1_000) {
    return `${(Math.round((count / 1_000) * 10) / 10)
      .toString()
      .replace(/\.0$/, "")}K`;
  }
  return count.toString();
}
