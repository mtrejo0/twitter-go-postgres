const authEl = document.getElementById("auth");
const appEl = document.getElementById("app");
const authForm = document.getElementById("auth-form");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const authError = document.getElementById("auth-error");
const registerBtn = document.getElementById("register-btn");
const logoutBtn = document.getElementById("logout-btn");
const whoami = document.getElementById("whoami");
const viewLabel = document.getElementById("view-label");
const compose = document.getElementById("compose");
const tweetBody = document.getElementById("tweet-body");
const charCount = document.getElementById("char-count");
const composeError = document.getElementById("compose-error");
const feed = document.getElementById("feed");
const quotePreview = document.getElementById("quote-preview");
const clearQuoteBtn = document.getElementById("clear-quote");
const homePanel = document.getElementById("home-panel");
const profilePanel = document.getElementById("profile-panel");
const searchPanel = document.getElementById("search-panel");
const profileHandle = document.getElementById("profile-handle");
const profileMeta = document.getElementById("profile-meta");
const profileStats = document.getElementById("profile-stats");
const profileFeed = document.getElementById("profile-feed");
const followBtn = document.getElementById("follow-btn");
const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");
const searchMeta = document.getElementById("search-meta");
const searchFeed = document.getElementById("search-feed");
const searchUsers = document.getElementById("search-users");
const homeSentinel = document.getElementById("home-sentinel");
const profileSentinel = document.getElementById("profile-sentinel");
const searchSentinel = document.getElementById("search-sentinel");

const PAGE_SIZE = 20;
const TOKEN_RE = /(@[A-Za-z0-9_-]{3,32}|#[A-Za-z0-9_]{1,50})/g;
const knownUsers = new Map(); // lower -> canonical username

let currentUser = null;
let quoteOf = null;
let openComments = new Set();
let currentView = "home";
let profileUsername = null;
let applyingHash = false;
let searchQuery = "";
let searchTotal = 0;
let activeProfile = null;

const homeState = { page: 0, hasMore: true, loading: false };
const profileState = { page: 0, hasMore: true, loading: false, username: null };
const searchState = { page: 0, hasMore: true, loading: false, kind: "posts" };

function parseHash() {
  const raw = (location.hash || "#home").replace(/^#/, "").replace(/^\/+/, "");
  if (!raw || raw === "home") return { view: "home" };
  if (raw === "profile") {
    return { view: "profile", username: currentUser?.username || null };
  }
  const userMatch = raw.match(/^(?:u|user|@)\/?([^/]+)$/i);
  if (userMatch) return { view: "profile", username: decodeURIComponent(userMatch[1]) };
  if (raw === "search") return { view: "search", query: "" };
  const searchMatch = raw.match(/^search(?:\/([^/]+))?$/i);
  if (searchMatch) {
    return {
      view: "search",
      query: searchMatch[1] ? decodeURIComponent(searchMatch[1]) : "",
    };
  }
  return { view: "home" };
}

function searchHash(query) {
  const q = (query || "").trim();
  return q ? `search/${encodeURIComponent(q)}` : "search";
}

function setHash(hash, { replace = false } = {}) {
  const next = hash.startsWith("#") ? hash : `#${hash}`;
  if (location.hash === next) return;
  applyingHash = true;
  if (replace) {
    history.replaceState(null, "", next);
  } else {
    location.hash = next;
  }
  applyingHash = false;
}

function showError(el, message) {
  el.hidden = !message;
  el.textContent = message || "";
}

function setLoggedIn(user) {
  currentUser = user;
  whoami.textContent = user ? `@${user.username}` : "@you";
  authEl.classList.toggle("hidden", !!user);
  appEl.classList.toggle("hidden", !user);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || res.statusText);
    err.status = res.status;
    throw err;
  }
  return data;
}

function formatRelativeTime(iso) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 5) return "now";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function formatJoined(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

function setQuote(tweet) {
  quoteOf = tweet
    ? { id: tweet.id, username: tweet.username, body: tweet.body || "" }
    : null;
  if (!quoteOf) {
    quotePreview.classList.add("hidden");
    quotePreview.innerHTML = "";
    clearQuoteBtn.classList.add("hidden");
    return;
  }
  quotePreview.classList.remove("hidden");
  clearQuoteBtn.classList.remove("hidden");
  quotePreview.innerHTML = `
    <span class="quote-preview-user">Quoting @${escapeHtml(quoteOf.username)}</span>
    <p class="quote-preview-body"></p>
  `;
  quotePreview.querySelector(".quote-preview-body").textContent = quoteOf.body || " ";
  setHash("home");
  showView("home");
  tweetBody.focus();
  compose.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderTweet(tweet, targetFeed) {
  const el = document.createElement("article");
  el.className = "tweet";
  el.dataset.id = String(tweet.id);

  const quotedHTML = tweet.quoted
    ? `<div class="quoted">
         <button type="button" class="quoted-user user-link" data-user="${escapeHtml(tweet.quoted.username)}">@${escapeHtml(tweet.quoted.username)}</button>
         <p class="quoted-body"></p>
       </div>`
    : "";

  const repostBanner = tweet.retweeted_by
    ? `<p class="repost-banner"><button type="button" class="user-link" data-user="${escapeHtml(tweet.retweeted_by)}">@${escapeHtml(tweet.retweeted_by)}</button> retweeted</p>`
    : "";

  el.innerHTML = `
    ${repostBanner}
    <div class="tweet-head">
      <button type="button" class="tweet-user user-link" data-user="${escapeHtml(tweet.username)}">@${escapeHtml(tweet.username)}</button>
      <span class="tweet-time">${formatRelativeTime(tweet.created_at)}</span>
    </div>
    <p class="tweet-body"></p>
    ${quotedHTML}
    <div class="tweet-actions">
      <button type="button" class="action-btn comment-btn">💬 <span>${tweet.comment_count}</span></button>
      <button type="button" class="action-btn retweet-btn ${tweet.retweeted_by_me ? "retweeted" : ""}">
        🔁 <span>${tweet.retweet_count}</span>
      </button>
      <button type="button" class="action-btn quote-btn">Quote</button>
      <button type="button" class="action-btn like-btn ${tweet.liked_by_me ? "liked" : ""}">
        ♥ <span>${tweet.like_count}</span>
      </button>
    </div>
    <div class="comments hidden"></div>
  `;

  fillRichText(el.querySelector(".tweet-body"), tweet.body || "");
  if (tweet.quoted) {
    fillRichText(el.querySelector(".quoted-body"), tweet.quoted.body || "");
  }

  el.querySelectorAll(".user-link").forEach((btn) => {
    btn.addEventListener("click", () => showProfile(btn.dataset.user));
  });
  wireEntityLinks(el);

  const commentsEl = el.querySelector(".comments");
  const likeBtn = el.querySelector(".like-btn");
  const retweetBtn = el.querySelector(".retweet-btn");
  const commentBtn = el.querySelector(".comment-btn");
  const quoteBtn = el.querySelector(".quote-btn");

  likeBtn.addEventListener("click", async () => {
    try {
      const res = await api(`/api/tweets/${tweet.id}/like`, { method: "POST" });
      likeBtn.classList.toggle("liked", res.liked);
      likeBtn.querySelector("span").textContent = String(res.like_count);
      tweet.liked_by_me = res.liked;
      tweet.like_count = res.like_count;
    } catch (err) {
      console.error(err);
    }
  });

  retweetBtn.addEventListener("click", async () => {
    try {
      const res = await api(`/api/tweets/${tweet.id}/retweet`, { method: "POST" });
      retweetBtn.classList.toggle("retweeted", res.retweeted);
      retweetBtn.querySelector("span").textContent = String(res.retweet_count);
      tweet.retweeted_by_me = res.retweeted;
      tweet.retweet_count = res.retweet_count;
      if (currentView === "home") await loadFeed({ reset: true });
      else if (currentView === "search" && searchQuery) await runSearch(searchQuery, { syncHash: false, reset: true });
      else if (profileUsername) await loadProfile(profileUsername, { syncHash: false, reset: true });
    } catch (err) {
      console.error(err);
    }
  });

  quoteBtn.addEventListener("click", () => setQuote(tweet));

  commentBtn.addEventListener("click", async () => {
    const open = !commentsEl.classList.contains("hidden");
    if (open) {
      commentsEl.classList.add("hidden");
      openComments.delete(tweet.id);
      return;
    }
    openComments.add(tweet.id);
    await renderComments(tweet, commentsEl, commentBtn);
  });

  if (openComments.has(tweet.id)) {
    renderComments(tweet, commentsEl, commentBtn).catch(console.error);
  }

  targetFeed.appendChild(el);
}

async function renderComments(tweet, commentsEl, commentBtn) {
  commentsEl.classList.remove("hidden");
  commentsEl.innerHTML = `<p class="empty">Loading…</p>`;
  try {
    const comments = await api(`/api/tweets/${tweet.id}/comments`);
    commentsEl.innerHTML = "";
    if (!comments.length) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = "No comments yet";
      commentsEl.appendChild(empty);
    } else {
      comments.forEach((c) => {
        const item = document.createElement("div");
        item.className = "comment";
        item.innerHTML = `
          <button type="button" class="comment-user user-link" data-user="${escapeHtml(c.username)}">@${escapeHtml(c.username)}</button>
          <p class="comment-body"></p>
        `;
        fillRichText(item.querySelector(".comment-body"), c.body);
        item.querySelector(".user-link").addEventListener("click", () => showProfile(c.username));
        wireEntityLinks(item);
        commentsEl.appendChild(item);
      });
    }

    const form = document.createElement("form");
    form.className = "comment-form";
    form.innerHTML = `
      <input name="body" maxlength="280" placeholder="Write a comment" required />
      <button type="submit" class="primary">Reply</button>
    `;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = form.querySelector("input");
      try {
        await api(`/api/tweets/${tweet.id}/comments`, {
          method: "POST",
          body: JSON.stringify({ body: input.value }),
        });
        tweet.comment_count += 1;
        commentBtn.querySelector("span").textContent = String(tweet.comment_count);
        input.value = "";
        await renderComments(tweet, commentsEl, commentBtn);
      } catch (err) {
        console.error(err);
      }
    });
    commentsEl.appendChild(form);
  } catch (err) {
    commentsEl.innerHTML = `<p class="error">${escapeHtml(err.message || "Failed to load comments")}</p>`;
  }
}

function renderFeedInto(container, tweets, emptyText, { append = false } = {}) {
  if (!append) container.innerHTML = "";
  if (!append && !tweets.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = emptyText;
    container.appendChild(empty);
    return;
  }
  tweets.forEach((tweet) => renderTweet(tweet, container));
  resolveMentionsIn(container).catch(console.error);
}

function setSentinel(el, { show, text }) {
  if (!el) return;
  el.hidden = !show;
  if (text) el.textContent = text;
}

async function resolveMentionsIn(root) {
  const names = new Set();
  root.querySelectorAll(".mention[data-user]").forEach((el) => {
    const name = el.dataset.user;
    if (name && !knownUsers.has(name.toLowerCase())) names.add(name);
  });
  if (!names.size) {
    markMentions(root);
    return;
  }
  const params = new URLSearchParams({ names: [...names].join(",") });
  const users = await api(`/api/users/lookup?${params}`);
  users.forEach((u) => knownUsers.set(u.username.toLowerCase(), u.username));
  // Also remember misses as empty so we don't refetch forever
  names.forEach((n) => {
    if (!knownUsers.has(n.toLowerCase())) knownUsers.set(n.toLowerCase(), "");
  });
  markMentions(root);
}

function markMentions(root) {
  root.querySelectorAll(".mention[data-user]").forEach((el) => {
    const key = el.dataset.user.toLowerCase();
    const canonical = knownUsers.get(key);
    if (canonical) {
      el.classList.remove("missing");
      el.dataset.user = canonical;
      el.textContent = `@${canonical}`;
    } else {
      el.classList.add("missing");
    }
  });
}

function fillRichText(el, text) {
  el.textContent = "";
  const parts = String(text || "").split(TOKEN_RE);
  parts.forEach((part) => {
    if (!part) return;
    if (part.startsWith("@") && part.length > 1) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mention missing";
      btn.dataset.user = part.slice(1);
      btn.textContent = part;
      el.appendChild(btn);
      return;
    }
    if (part.startsWith("#") && part.length > 1) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "hashtag";
      btn.dataset.tag = part.slice(1);
      btn.textContent = part;
      el.appendChild(btn);
      return;
    }
    el.appendChild(document.createTextNode(part));
  });
}

function wireEntityLinks(root) {
  root.querySelectorAll(".mention").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("missing")) return;
      showProfile(btn.dataset.user);
    });
  });
  root.querySelectorAll(".hashtag").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tag = btn.dataset.tag;
      if (!tag) return;
      setHash(searchHash(`#${tag}`));
      runSearch(`#${tag}`, { reset: true }).catch(console.error);
    });
  });
}

function renderUserResults(users) {
  searchUsers.innerHTML = "";
  if (!users.length) {
    searchUsers.hidden = true;
    return;
  }
  searchUsers.hidden = false;
  users.forEach((u) => {
    knownUsers.set(u.username.toLowerCase(), u.username);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "user-result";
    btn.innerHTML = `
      <span class="user-result-name">@${escapeHtml(u.username)}</span>
      <span class="user-result-meta">Joined ${formatJoined(u.created_at)}</span>
    `;
    btn.addEventListener("click", () => showProfile(u.username));
    searchUsers.appendChild(btn);
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function loadFeed({ reset = true } = {}) {
  if (homeState.loading) return;
  if (!reset && !homeState.hasMore) return;
  if (reset) {
    homeState.page = 0;
    homeState.hasMore = true;
  }
  homeState.loading = true;
  setSentinel(homeSentinel, { show: true, text: homeState.page === 0 ? "Loading…" : "Loading more…" });
  try {
    const nextPage = homeState.page + 1;
    const params = new URLSearchParams({ page: String(nextPage), limit: String(PAGE_SIZE) });
    const res = await api(`/api/tweets?${params}`);
    homeState.page = res.page;
    homeState.hasMore = res.has_more;
    renderFeedInto(feed, res.tweets, "No posts yet. Follow people or say something.", {
      append: nextPage > 1,
    });
    setSentinel(homeSentinel, {
      show: res.has_more,
      text: "Loading more…",
    });
  } finally {
    homeState.loading = false;
  }
}

function showView(view) {
  currentView = view;
  homePanel.classList.toggle("hidden", view !== "home");
  profilePanel.classList.toggle("hidden", view !== "profile");
  searchPanel.classList.toggle("hidden", view !== "search");
  viewLabel.textContent = view === "home" ? "Home" : view === "search" ? "Search" : "Profile";
  document.querySelectorAll(".nav-item[data-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === view);
  });
  if (view === "home") {
    whoami.textContent = currentUser ? `@${currentUser.username}` : "@you";
  } else if (view === "search") {
    whoami.textContent = "Find posts";
  }
}

function renderProfileStats(profile) {
  profileStats.innerHTML = `
    <span><strong>${profile.tweet_count}</strong> posts</span>
    <span><strong>${profile.retweet_count}</strong> retweets</span>
    <span><strong>${profile.follower_count}</strong> followers</span>
    <span><strong>${profile.following_count}</strong> following</span>
  `;
}

function renderFollowButton(profile) {
  if (!currentUser || profile.is_self) {
    followBtn.classList.add("hidden");
    return;
  }
  followBtn.classList.remove("hidden");
  followBtn.classList.toggle("following", profile.following);
  followBtn.textContent = profile.following ? "Following" : "Follow";
  followBtn.dataset.username = profile.username;
  followBtn.dataset.following = profile.following ? "1" : "0";
}

async function loadProfile(username, { syncHash = true, reset = true } = {}) {
  if (profileState.loading) return;
  if (!reset && (!profileState.hasMore || profileState.username !== username)) return;

  if (reset) {
    profileUsername = username;
    profileState.page = 0;
    profileState.hasMore = true;
    profileState.username = username;
    profileFeed.innerHTML = `<p class="empty">Loading…</p>`;
    setSentinel(profileSentinel, { show: true, text: "Loading…" });
  }

  profileState.loading = true;
  try {
    const nextPage = profileState.page + 1;
    const params = new URLSearchParams({ page: String(nextPage), limit: String(PAGE_SIZE) });
    const profile = await api(`/api/users/${encodeURIComponent(username)}?${params}`);
    if (reset || nextPage === 1) {
      activeProfile = profile;
      profileHandle.textContent = `@${profile.username}`;
      whoami.textContent = `@${profile.username}`;
      profileMeta.textContent = `Joined ${formatJoined(profile.created_at)}`;
      renderProfileStats(profile);
      renderFollowButton(profile);
      showView("profile");
      if (syncHash) {
        const own = currentUser && profile.username === currentUser.username;
        setHash(own ? "profile" : `u/${encodeURIComponent(profile.username)}`);
      }
    }
    profileState.page = profile.page;
    profileState.hasMore = profile.has_more;
    renderFeedInto(profileFeed, profile.tweets, "No posts yet.", { append: nextPage > 1 });
    setSentinel(profileSentinel, { show: profile.has_more, text: "Loading more…" });
  } finally {
    profileState.loading = false;
  }
}

async function showProfile(username) {
  if (!username) return;
  try {
    await loadProfile(username);
  } catch (err) {
    console.error(err);
  }
}

async function runSearch(query, { syncHash = true, reset = true } = {}) {
  if (searchState.loading) return;
  if (!reset && !searchState.hasMore) return;

  if (reset) {
    searchQuery = (query || "").trim();
    searchInput.value = searchQuery;
    searchState.page = 0;
    searchState.hasMore = true;
    searchState.kind = "posts";
    showView("search");
  }

  if (!searchQuery) {
    searchMeta.hidden = true;
    searchUsers.hidden = true;
    searchUsers.innerHTML = "";
    searchFeed.innerHTML = `<p class="empty">Search by text, @user, or #tag.</p>`;
    searchTotal = 0;
    setSentinel(searchSentinel, { show: false });
    if (syncHash) setHash("search");
    return;
  }

  searchState.loading = true;
  if (reset) {
    searchFeed.innerHTML = `<p class="empty">Searching…</p>`;
    searchUsers.hidden = true;
    searchUsers.innerHTML = "";
    setSentinel(searchSentinel, { show: true, text: "Loading…" });
  } else {
    setSentinel(searchSentinel, { show: true, text: "Loading more…" });
  }

  try {
    const nextPage = searchState.page + 1;
    const params = new URLSearchParams({
      q: searchQuery,
      page: String(nextPage),
      limit: String(PAGE_SIZE),
    });
    const res = await api(`/api/search?${params}`);
    searchTotal = res.total;
    searchState.page = res.page;
    searchState.hasMore = res.has_more;
    searchState.kind = res.kind;
    searchMeta.hidden = false;

    if (res.kind === "users") {
      searchMeta.textContent = res.total
        ? `${res.total} user${res.total === 1 ? "" : "s"} for “${res.query}”`
        : `No users for “${res.query}”`;
      if (reset || nextPage === 1) renderUserResults([]);
      appendUserResults(res.users || [], { replace: nextPage === 1 });
      if (nextPage === 1) searchFeed.innerHTML = "";
    } else {
      searchMeta.textContent = res.total
        ? `${res.total} result${res.total === 1 ? "" : "s"} for “${res.query}”`
        : `No results for “${res.query}”`;
      if (nextPage === 1) renderUserResults([]);
      renderFeedInto(searchFeed, res.tweets, "No matching posts.", { append: nextPage > 1 });
    }
    setSentinel(searchSentinel, { show: res.has_more, text: "Loading more…" });
    if (syncHash && reset) setHash(searchHash(searchQuery));
  } finally {
    searchState.loading = false;
  }
}

function appendUserResults(users, { replace = false } = {}) {
  if (replace) {
    searchUsers.innerHTML = "";
    if (!users.length) {
      searchUsers.hidden = true;
      return;
    }
  }
  if (!users.length && replace) {
    searchUsers.hidden = true;
    return;
  }
  if (users.length) searchUsers.hidden = false;
  users.forEach((u) => {
    knownUsers.set(u.username.toLowerCase(), u.username);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "user-result";
    btn.innerHTML = `
      <span class="user-result-name">@${escapeHtml(u.username)}</span>
      <span class="user-result-meta">Joined ${formatJoined(u.created_at)}</span>
    `;
    btn.addEventListener("click", () => showProfile(u.username));
    searchUsers.appendChild(btn);
  });
}

async function applyRouteFromHash() {
  if (!currentUser) return;
  const route = parseHash();
  if (route.view === "profile") {
    const username = route.username || currentUser.username;
    if (!username) return;
    await loadProfile(username, { syncHash: false, reset: true });
    return;
  }
  if (route.view === "search") {
    await runSearch(route.query || "", { syncHash: false, reset: true });
    return;
  }
  showView("home");
  await loadFeed({ reset: true });
}

authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  showError(authError, "");
  try {
    const user = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        username: usernameInput.value,
        password: passwordInput.value,
      }),
    });
    setLoggedIn(user);
    setHash("home", { replace: true });
    await applyRouteFromHash();
  } catch (err) {
    showError(authError, err.message || "Login failed");
  }
});

registerBtn.addEventListener("click", async () => {
  showError(authError, "");
  try {
    const user = await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        username: usernameInput.value,
        password: passwordInput.value,
      }),
    });
    setLoggedIn(user);
    setHash("home", { replace: true });
    await applyRouteFromHash();
  } catch (err) {
    showError(authError, err.message || "Could not sign up");
  }
});

logoutBtn.addEventListener("click", async () => {
  try {
    await api("/api/auth/logout", { method: "POST" });
  } catch (err) {
    console.error(err);
  }
  feed.innerHTML = "";
  profileFeed.innerHTML = "";
  searchFeed.innerHTML = "";
  searchUsers.innerHTML = "";
  openComments.clear();
  setQuote(null);
  profileUsername = null;
  activeProfile = null;
  searchQuery = "";
  homeState.page = 0;
  homeState.hasMore = true;
  profileState.page = 0;
  profileState.hasMore = true;
  searchState.page = 0;
  searchState.hasMore = true;
  setSentinel(homeSentinel, { show: false });
  setSentinel(profileSentinel, { show: false });
  setSentinel(searchSentinel, { show: false });
  passwordInput.value = "";
  setLoggedIn(null);
  setHash("home", { replace: true });
});

tweetBody.addEventListener("input", () => {
  charCount.textContent = String(280 - [...tweetBody.value].length);
});

clearQuoteBtn.addEventListener("click", () => setQuote(null));

compose.addEventListener("submit", async (e) => {
  e.preventDefault();
  showError(composeError, "");
  const payload = { body: tweetBody.value };
  if (quoteOf) payload.quote_of_id = quoteOf.id;
  try {
    await api("/api/tweets", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    tweetBody.value = "";
    charCount.textContent = "280";
    setQuote(null);
    await loadFeed({ reset: true });
  } catch (err) {
    showError(composeError, err.message || "Could not post");
  }
});

followBtn.addEventListener("click", async () => {
  const username = followBtn.dataset.username;
  if (!username || !activeProfile) return;
  followBtn.disabled = true;
  try {
    const res = await api(`/api/users/${encodeURIComponent(username)}/follow`, { method: "POST" });
    activeProfile.following = res.following;
    activeProfile.follower_count = res.follower_count;
    activeProfile.following_count = res.following_count;
    renderFollowButton(activeProfile);
    renderProfileStats(activeProfile);
  } catch (err) {
    console.error(err);
  } finally {
    followBtn.disabled = false;
  }
});

searchForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await runSearch(searchInput.value, { reset: true });
  } catch (err) {
    console.error(err);
  }
});

function setupInfiniteScroll() {
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting || !currentUser) return;
        if (entry.target === homeSentinel && currentView === "home") {
          loadFeed({ reset: false }).catch(console.error);
        } else if (entry.target === profileSentinel && currentView === "profile" && profileUsername) {
          loadProfile(profileUsername, { syncHash: false, reset: false }).catch(console.error);
        } else if (entry.target === searchSentinel && currentView === "search" && searchQuery) {
          runSearch(searchQuery, { syncHash: false, reset: false }).catch(console.error);
        }
      });
    },
    { root: null, rootMargin: "240px 0px", threshold: 0 }
  );
  [homeSentinel, profileSentinel, searchSentinel].forEach((el) => {
    if (el) observer.observe(el);
  });
}

document.querySelectorAll(".nav-item[data-view]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const view = btn.dataset.view;
    if (view === "home") setHash("home");
    else if (view === "search") setHash(searchHash(searchQuery));
    else if (view === "profile" && currentUser) setHash("profile");
    else return;
    window.scrollTo({ top: 0, behavior: "smooth" });
    try {
      await applyRouteFromHash();
    } catch (err) {
      console.error(err);
    }
  });
});

window.addEventListener("hashchange", () => {
  if (applyingHash || !currentUser) return;
  applyRouteFromHash().catch(console.error);
});

async function boot() {
  setupInfiniteScroll();
  try {
    const user = await api("/api/auth/me");
    setLoggedIn(user);
    if (!location.hash) setHash("home", { replace: true });
    await applyRouteFromHash();
  } catch (err) {
    setLoggedIn(null);
  }
}

boot().catch((err) => console.error(err));
