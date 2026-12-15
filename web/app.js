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

let currentUser = null;

function showError(el, message) {
  el.hidden = !message;
  el.textContent = message || "";
}

function setLoggedIn(user) {
  currentUser = user;
  whoami.textContent = user ? `@${user.username}` : "";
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
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

function renderFeed(tweets) {
  feed.innerHTML = "";
  if (!tweets.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No posts yet. Be the first.";
    feed.appendChild(empty);
    return;
  }
  tweets.forEach((tweet) => {
    const el = document.createElement("article");
    el.className = "tweet";
    el.innerHTML = `
      <div class="tweet-head">
        <span class="tweet-user">@${escapeHtml(tweet.username)}</span>
        <span class="tweet-time">${formatRelativeTime(tweet.created_at)}</span>
      </div>
      <p class="tweet-body"></p>
    `;
    el.querySelector(".tweet-body").textContent = tweet.body;
    feed.appendChild(el);
  });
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
  passwordInput.value = "";
  setLoggedIn(null);
});

tweetBody.addEventListener("input", () => {
  charCount.textContent = String(280 - tweetBody.value.length);
});

compose.addEventListener("submit", async (e) => {
  e.preventDefault();
  showError(composeError, "");
  try {
    await api("/api/tweets", {
      method: "POST",
      body: JSON.stringify({ body: tweetBody.value }),
    });
    tweetBody.value = "";
    charCount.textContent = "280";
    await loadFeed();
  } catch (err) {
    showError(composeError, err.message || "Could not post");
  }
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
