import { useEffect, useState } from "react";

export const REPO_URL = "https://github.com/moeezs/kendall";
const LATEST_RELEASE_URL = "https://api.github.com/repos/moeezs/kendall/releases/latest";
const DOWNLOAD_NAME = "Kendall-macos-arm64.dmg";
const CACHE_KEY = "kendall-latest-release";
const ONE_HOUR = 60 * 60 * 1000;

export type Release = { label: string; url: string; note: string };
type Asset = { name: string; size: number; browser_download_url: string };

const UNKNOWN_RELEASE: Release = {
  label: "Download for Mac",
  url: `${REPO_URL}/releases/latest`,
  note: "For Macs with Apple silicon",
};

const NO_RELEASE: Release = {
  label: "Coming soon",
  url: REPO_URL,
  note: "Follow along on GitHub until the first release",
};

function readCache(): Release | undefined {
  try {
    const { info, savedAt } = JSON.parse(localStorage.getItem(CACHE_KEY)!);
    if (Date.now() - savedAt < ONE_HOUR) return info;
  } catch {
    // Nothing is saved yet, or storage is turned off.
  }
}

function saveCache(info: Release) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ info, savedAt: Date.now() }));
  } catch {
    // Storage can be turned off. The page then asks GitHub on every visit.
  }
}

async function fetchRelease(signal: AbortSignal): Promise<Release> {
  const response = await fetch(LATEST_RELEASE_URL, { signal });
  if (response.status === 404) return NO_RELEASE;
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);

  const { tag_name, assets } = await response.json();
  const download = assets.find((asset: Asset) => asset.name === DOWNLOAD_NAME);
  const isOurs = download?.browser_download_url.startsWith(`${REPO_URL}/`);
  const size = download ? `, ${Math.round(download.size / 1e6)} MB` : "";
  return {
    label: UNKNOWN_RELEASE.label,
    url: isOurs ? download.browser_download_url : UNKNOWN_RELEASE.url,
    note: `Version ${tag_name.replace(/^v/, "")} for Apple silicon${size}`,
  };
}

export function useRelease() {
  const [release, setRelease] = useState(() => readCache() ?? UNKNOWN_RELEASE);

  useEffect(() => {
    if (readCache()) return;
    const controller = new AbortController();
    fetchRelease(controller.signal)
      .then((latest) => {
        saveCache(latest);
        setRelease(latest);
      })
      .catch((err) => {
        if (!controller.signal.aborted) console.warn("Couldn't check for the latest release:", err);
      });
    return () => controller.abort();
  }, []);

  return release;
}
