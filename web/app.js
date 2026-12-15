const authEl = document.getElementById("auth");
const appEl = document.getElementById("app");
const authForm = document.getElementById("auth-form");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const authError = document.getElementById("auth-error");
const registerBtn = document.getElementById("register-btn");
const logoutBtn = document.getElementById("logout-btn");
const whoami = document.getElementById("whoami");
const compose = document.getElementById("compose");
const tweetBody = document.getElementById("tweet-body");
const charCount = document.getElementById("char-count");
const composeError = document.getElementById("compose-error");
const feed = document.getElementById("feed");
const quotePreview = document.getElementById("quote-preview");
const clearQuoteBtn = document.getElementById("clear-quote");
const composeJump = document.getElementById("compose-jump");

let currentUser = null;
let quoteOf = null;
let openComments = new Set();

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
  tweetBody.focus();
  compose.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderTweet(tweet) {
  const el = document.createElement("article");
  el.className = "tweet";
  el.dataset.id = String(tweet.id);

  const quotedHTML = tweet.quoted
    ? `<div class="quoted">
         <span class="quoted-user">@${escapeHtml(tweet.quoted.username)}</span>
         <p class="quoted-body"></p>
       </div>`
    : "";

  const repostBanner = tweet.retweeted_by
    ? `<p class="repost-banner">@${escapeHtml(tweet.retweeted_by)} retweeted</p>`
    : "";

  el.innerHTML = `
    ${repostBanner}
    <div class="tweet-head">
      <span class="tweet-user">@${escapeHtml(tweet.username)}</span>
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

  el.querySelector(".tweet-body").textContent = tweet.body || "";
  if (tweet.quoted) {
    el.querySelector(".quoted-body").textContent = tweet.quoted.body || "";
  }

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
      await loadFeed();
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

  return el;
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
          <span class="comment-user">@${escapeHtml(c.username)}</span>
          <p class="comment-body"></p>
        `;
        item.querySelector(".comment-body").textContent = c.body;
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

function renderFeed(tweets) {
  feed.innerHTML = "";
  if (!tweets.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No posts yet. Say something.";
    feed.appendChild(empty);
    return;
  }
  tweets.forEach((tweet) => feed.appendChild(renderTweet(tweet)));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function loadFeed() {
  const tweets = await api("/api/tweets");
  renderFeed(tweets);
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
    await loadFeed();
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
    await loadFeed();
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
  openComments.clear();
  setQuote(null);
  passwordInput.value = "";
  setLoggedIn(null);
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
    await loadFeed();
  } catch (err) {
    showError(composeError, err.message || "Could not post");
  }
});

document.querySelector('[data-jump="top"]').addEventListener("click", () => {
  window.scrollTo({ top: 0, behavior: "smooth" });
});

composeJump.addEventListener("click", () => {
  compose.scrollIntoView({ behavior: "smooth", block: "start" });
  tweetBody.focus();
});

async function boot() {
  try {
    const user = await api("/api/auth/me");
    setLoggedIn(user);
    await loadFeed();
  } catch (err) {
    setLoggedIn(null);
  }
}

boot().catch((err) => console.error(err));
