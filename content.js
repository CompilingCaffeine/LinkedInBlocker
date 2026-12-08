(() => {
  "use strict";

  const FEED_PATH_REGEX = /^\/feed(?:\/|$)/i;
  const PROFILE_HREF_SELECTOR =
    'a[href*="/me"], a[href*="/in/"], a[href*="linkedin.com/me"], a[href*="linkedin.com/in/"]';
  const LINKEDIN_HOST_REGEX = /(^|\.)linkedin\.com$/i;
  const OVERLAY_ID = "li-feed-blocker-overlay";
  const STYLE_ID = "li-feed-blocker-style";
  const BLOCKED_CLASS = "li-feed-blocker-active";
  const DEFAULT_PROFILE_URL = "https://www.linkedin.com/in/lazareherzi/";
  const CAT_INDEX_PATH = "cats/index.json";

  const state = {
    isBlocked: false,
    lastPathname: "",
    overlay: null,
    profileLink: null,
    profileHref: DEFAULT_PROFILE_URL,
    scheduled: false,
    forceSyncRequested: false,
    catPhoto: null,
    catPhotos: null,
    lastCatPhoto: null
  };

  function isFeedPath(pathname = window.location.pathname) {
    return FEED_PATH_REGEX.test(pathname || "/");
  }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      html.${BLOCKED_CLASS},
      html.${BLOCKED_CLASS} body {
        overflow: hidden !important;
      }

      html.${BLOCKED_CLASS} body > :not(#${OVERLAY_ID}) {
        visibility: hidden !important;
      }

      #${OVERLAY_ID} {
        position: fixed;
        inset: 0;
        z-index: 2147483647;
        background: #f3f2ef;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        box-sizing: border-box;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, "Open Sans", "Helvetica Neue", sans-serif;
      }

      #${OVERLAY_ID} .li-feed-blocker-card {
        width: min(680px, 100%);
        background: #fff;
        border: 1px solid #d0d7de;
        border-radius: 12px;
        padding: 24px;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
      }

      #${OVERLAY_ID} h1 {
        margin: 0 0 8px;
        font-size: 24px;
        color: #1d2226;
      }

      #${OVERLAY_ID} p {
        margin: 0 0 16px;
        font-size: 16px;
        line-height: 1.5;
        color: #526a6e;
      }

      #${OVERLAY_ID} .li-feed-blocker-cat {
        display: block;
        width: 100%;
        max-height: 50vh;
        object-fit: contain;
        margin: 0 0 16px;
        border-radius: 8px;
        background: #f3f2ef;
      }

      #${OVERLAY_ID} .li-feed-blocker-cat[hidden] {
        display: none;
      }

      #${OVERLAY_ID} .li-feed-blocker-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
      }

      #${OVERLAY_ID} .li-feed-blocker-link {
        display: inline-block;
        padding: 10px 14px;
        border-radius: 999px;
        text-decoration: none;
        background: #0a66c2;
        color: #fff;
        font-weight: 600;
        border: 1px solid #0a66c2;
      }

      #${OVERLAY_ID} .li-feed-blocker-link--secondary {
        background: #fff;
        color: #0a66c2;
      }
    `;

    (document.head || document.documentElement).appendChild(style);
  }

  function createActionLink({ href, text, secondary = false }) {
    const link = document.createElement("a");
    link.href = href;
    link.textContent = text;
    link.className = "li-feed-blocker-link";

    if (secondary) {
      link.classList.add("li-feed-blocker-link--secondary");
    }

    return link;
  }

  function createOverlay() {
    const overlay = document.createElement("section");
    overlay.id = OVERLAY_ID;
    overlay.hidden = true;

    const card = document.createElement("div");
    card.className = "li-feed-blocker-card";

    const title = document.createElement("h1");
    title.textContent = "LinkedIn feed blocked";

    const text = document.createElement("p");
    text.textContent = "Your LinkedIn newsfeed is hidden by this extension. Jump straight to a page you actually meant to visit.";

    const catPhoto = document.createElement("img");
    catPhoto.className = "li-feed-blocker-cat";
    catPhoto.alt = "A random photo of my cat";
    catPhoto.hidden = true;
    catPhoto.addEventListener("error", () => {
      catPhoto.hidden = true;
    });
    state.catPhoto = catPhoto;

    const actions = document.createElement("div");
    actions.className = "li-feed-blocker-actions";

    const networkLink = createActionLink({
      href: "https://www.linkedin.com/mynetwork/",
      text: "Go to My Network"
    });

    const profileLink = createActionLink({
      href: DEFAULT_PROFILE_URL,
      text: "Go to My Profile",
      secondary: true
    });

    state.profileLink = profileLink;
    actions.append(networkLink, profileLink);
    card.append(title, text, catPhoto, actions);
    overlay.appendChild(card);
    return overlay;
  }

  function ensureOverlay() {
    if (state.overlay && state.overlay.isConnected) {
      return state.overlay;
    }

    const parent = document.body;
    if (!parent) {
      return null;
    }

    if (!state.overlay) {
      state.overlay = createOverlay();
    }

    parent.appendChild(state.overlay);
    return state.overlay;
  }

  function normalizeProfileUrl(rawHref) {
    if (!rawHref) {
      return null;
    }

    try {
      const url = new URL(rawHref, window.location.origin);
      if (!LINKEDIN_HOST_REGEX.test(url.hostname)) {
        return null;
      }

      if (/^\/me\/?$/i.test(url.pathname)) {
        url.search = "";
        url.hash = "";
        return url.href;
      }

      const match = url.pathname.match(/^\/(?:in|pub)\/[^/?#]+/i);
      if (!match) {
        return null;
      }

      url.pathname = `${match[0].replace(/\/$/, "")}/`;
      url.search = "";
      url.hash = "";
      return url.href;
    } catch (error) {
      return null;
    }
  }

  function scoreProfileLink(link, normalizedHref) {
    let score = 0;
    const label = [
      link.textContent,
      link.getAttribute("aria-label"),
      link.getAttribute("title")
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    if (normalizedHref === DEFAULT_PROFILE_URL) {
      score += 100;
    }

    if (label.includes("view profile")) {
      score += 60;
    }

    if (label.includes("profile")) {
      score += 30;
    }

    if (label.includes("me")) {
      score += 15;
    }

    if (link.closest("header, nav")) {
      score += 20;
    }

    if (link.closest('[class*="global-nav"], [data-test-global-nav], [id*="global-nav"]')) {
      score += 40;
    }

    if (link.querySelector("img")) {
      score += 10;
    }

    if (link.offsetParent !== null) {
      score += 5;
    }

    if (link.closest("main, article")) {
      score -= 10;
    }

    return score;
  }

  function resolveProfileUrl() {
    const candidates = document.querySelectorAll(PROFILE_HREF_SELECTOR);
    let bestHref = DEFAULT_PROFILE_URL;
    let bestScore = -Infinity;

    for (const link of candidates) {
      const normalizedHref = normalizeProfileUrl(link.getAttribute("href"));
      if (!normalizedHref) {
        continue;
      }

      const score = scoreProfileLink(link, normalizedHref);
      if (score > bestScore) {
        bestScore = score;
        bestHref = normalizedHref;
      }
    }

    return bestHref;
  }

  function updateProfileShortcut() {
    if (!state.profileLink) {
      return;
    }

    const nextHref = resolveProfileUrl();
    if (nextHref === state.profileHref) {
      return;
    }

    state.profileHref = nextHref;
    state.profileLink.href = nextHref;
  }

  // Photos live in the extension's cats/ folder; cats/index.json lists them
  // (regenerate it with scripts/update-cats.sh). If it is missing or empty,
  // the overlay simply shows no photo.
  function loadCatPhotos() {
    if (state.catPhotos) {
      return;
    }

    state.catPhotos = [];
    fetch(chrome.runtime.getURL(CAT_INDEX_PATH))
      .then((response) => (response.ok ? response.json() : []))
      .then((files) => {
        state.catPhotos = Array.isArray(files)
          ? files.filter((file) => typeof file === "string" && file)
          : [];
        if (state.isBlocked && state.catPhoto && state.catPhoto.hidden) {
          showRandomCatPhoto();
        }
      })
      .catch(() => {});
  }

  function showRandomCatPhoto() {
    const photos = state.catPhotos || [];
    if (!state.catPhoto || photos.length === 0) {
      return;
    }

    let file = photos[Math.floor(Math.random() * photos.length)];
    if (photos.length > 1 && file === state.lastCatPhoto) {
      // Avoid showing the same photo twice in a row.
      file = photos[(photos.indexOf(file) + 1) % photos.length];
    }

    state.lastCatPhoto = file;
    state.catPhoto.src = chrome.runtime.getURL(`cats/${encodeURIComponent(file)}`);
    state.catPhoto.hidden = false;
  }

  function showOverlay() {
    const root = document.documentElement;
    if (!root) {
      return;
    }

    root.classList.add(BLOCKED_CLASS);

    const overlay = ensureOverlay();
    if (!overlay) {
      return;
    }

    updateProfileShortcut();
    if (overlay.hidden) {
      // Pick a new photo each time the overlay appears, not on every re-sync.
      showRandomCatPhoto();
    }
    overlay.hidden = false;
  }

  function hideOverlay() {
    const root = document.documentElement;
    if (root) {
      root.classList.remove(BLOCKED_CLASS);
    }

    if (state.overlay) {
      state.overlay.hidden = true;
    }
  }

  function syncBlockState(force = false) {
    const pathname = window.location.pathname || "/";
    const shouldBlock = isFeedPath(pathname);
    const pathChanged = pathname !== state.lastPathname;

    state.lastPathname = pathname;

    if (!force && !pathChanged && shouldBlock === state.isBlocked) {
      if (shouldBlock) {
        updateProfileShortcut();
      }
      return;
    }

    state.isBlocked = shouldBlock;

    if (shouldBlock) {
      showOverlay();
      return;
    }

    hideOverlay();
  }

  function scheduleSync(force = false) {
    const shouldForce = force === true;
    state.forceSyncRequested = state.forceSyncRequested || shouldForce;
    if (state.scheduled) {
      return;
    }

    state.scheduled = true;
    requestAnimationFrame(() => {
      const shouldForce = state.forceSyncRequested;
      state.forceSyncRequested = false;
      state.scheduled = false;
      syncBlockState(shouldForce);
    });
  }

  if (isFeedPath()) {
    document.documentElement.classList.add(BLOCKED_CLASS);
  }

  ensureStyles();
  loadCatPhotos();

  // Chrome content scripts run in an "isolated world". 
  // Monkey-patching history.pushState here only patches it for this script, 
  // not for LinkedIn's main page scripts. 
  // Instead, we use a MutationObserver to detect DOM changes caused by SPA navigations.
  const observer = new MutationObserver(() => scheduleSync());
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true
  });

  window.addEventListener("popstate", () => scheduleSync());
  window.addEventListener("hashchange", () => scheduleSync());
  window.addEventListener("pageshow", () => scheduleSync(true));
  window.addEventListener("load", () => scheduleSync(true), { once: true });
  document.addEventListener("DOMContentLoaded", () => scheduleSync(true), { once: true });

  scheduleSync();
})();
