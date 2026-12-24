const REPO_URL = "https://github.com/moeezs/kendall";
const LATEST_RELEASE_URL = "https://api.github.com/repos/moeezs/kendall/releases/latest";
const DOWNLOAD_NAME = "Kendall-macos-arm64.dmg";
const CACHE_KEY = "kendall-latest-release";
const ONE_HOUR = 60 * 60 * 1000;

function readCachedRelease() {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY));
    return cached && Date.now() - cached.savedAt < ONE_HOUR ? cached.release : null;
  } catch {
    return null;
  }
}

function cacheRelease(release) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ release, savedAt: Date.now() }));
  } catch {
    // Storage can be turned off. The page then asks GitHub on every visit.
  }
}

async function fetchRelease() {
  const response = await fetch(LATEST_RELEASE_URL);
  if (response.status === 404) return { exists: false };
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);

  const { tag_name, assets } = await response.json();
  const download = assets.find((asset) => asset.name === DOWNLOAD_NAME);
  return {
    exists: true,
    version: tag_name.replace(/^v/, ""),
    url: download?.browser_download_url,
    megabytes: download && Math.round(download.size / 1e6),
  };
}

function showRelease(release) {
  const links = findAll("[data-download]");
  const versionText = find("[data-version]");

  if (!release.exists) {
    links.forEach((link) => {
      link.textContent = "Coming soon";
      link.href = REPO_URL;
    });
    versionText.textContent = "Follow along on GitHub until the first release";
    return;
  }

  if (release.url?.startsWith(`${REPO_URL}/`)) links.forEach((link) => (link.href = release.url));
  const size = release.megabytes ? `, ${release.megabytes} MB` : "";
  versionText.textContent = `Version ${release.version} for Apple silicon${size}`;
}

async function updateDownloadLinks() {
  let release = readCachedRelease();
  if (!release) {
    release = await fetchRelease();
    cacheRelease(release);
  }
  showRelease(release);
}

updateDownloadLinks().catch((err) => console.warn("Couldn't check for the latest release:", err));
