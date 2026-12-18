/**
 * Shared client-side authentication helper, API wrapper, and top bar renderer.
 */

function getStoredToken() {
  return localStorage.getItem('classin_token') || '';
}

function getStoredUser() {
  try {
    const raw = localStorage.getItem('classin_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveSession(token, user) {
  localStorage.setItem('classin_token', token);
  localStorage.setItem('classin_user', JSON.stringify(user));
}

function clearSession() {
  localStorage.removeItem('classin_token');
  localStorage.removeItem('classin_user');
}

async function apiFetch(url, options = {}) {
  const token = getStoredToken();
  const headers = {
    ...(options.headers || {})
  };

  if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'same-origin'
  });

  if (response.status === 401 && url !== '/login') {
    clearSession();
    window.location.href = '/login.html';
    throw new Error('Authentication required');
  }

  return response;
}

async function logoutUser() {
  try {
    await apiFetch('/logout', { method: 'POST' });
  } catch {
    // Ignore network error during logout cleanup
  }
  clearSession();
  window.location.href = '/login.html';
}

let notifPollTimer = null;

async function refreshNotificationBadge() {
  const badge = document.getElementById('notif-badge');
  if (!badge || !getStoredToken()) return;

  try {
    const res = await apiFetch('/notifications');
    if (!res.ok) return;
    const data = await res.json();
    const count = Number(data.unreadCount || 0);
    badge.textContent = count > 0 ? String(count) : '0';
    badge.classList.toggle('has-unread', count > 0);
  } catch {
    // Ignore transient polling failures
  }
}

function startNotificationPolling() {
  if (notifPollTimer) return;
  refreshNotificationBadge();
  notifPollTimer = setInterval(refreshNotificationBadge, 5000);
}

function renderTopBar(user, activePage) {
  const header = document.getElementById('topbar');
  if (!header) return;

  const navItems = [];
  if (user) {
    navItems.push({ href: '/courses.html', label: 'Courses', key: 'courses' });
    if (user.role === 'student' || user.role === 'cr') {
      navItems.push({ href: '/dashboard.html', label: 'Dashboard', key: 'dashboard' });
    }
  }

  const navHtml = navItems
    .map(
      (item) =>
        `<a href="${item.href}" class="${activePage === item.key ? 'active' : ''}">${item.label}</a>`
    )
    .join('');

  const bellHtml = user
    ? `
      <a href="/notifications.html" class="bell-link ${activePage === 'notifications' ? 'active' : ''}" title="Notifications">
        <span aria-hidden="true">&#128276;</span>
        <span>Alerts</span>
        <span id="notif-badge" class="notif-badge">0</span>
      </a>
    `
    : '';

  const rightHtml = user
    ? `
      ${bellHtml}
      <span class="user-pill" id="logged-in-user">
        ${escapeHtml(user.name)} <span class="role-tag">${escapeHtml(user.role)}</span>
      </span>
      <button type="button" class="btn btn-secondary" id="logout-btn">Log out</button>
    `
    : `<span class="user-pill" id="logged-in-user">Not logged in</span>`;

  header.innerHTML = `
    <div class="topbar-left">
      <a href="${user ? (user.role === 'student' ? '/dashboard.html' : '/courses.html') : '/login.html'}" class="brand">Classin</a>
      <nav class="nav-links">${navHtml}</nav>
    </div>
    <div class="topbar-right">${rightHtml}</div>
  `;

  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', logoutUser);
  }

  if (user) {
    startNotificationPolling();
  }
}

async function initProtectedPage(activePage) {
  try {
    const res = await apiFetch('/me');
    if (!res.ok) {
      clearSession();
      window.location.href = '/login.html';
      return null;
    }
    const data = await res.json();
    localStorage.setItem('classin_user', JSON.stringify(data.user));
    renderTopBar(data.user, activePage);
    return data.user;
  } catch {
    return null;
  }
}

async function initLoginTopBar() {
  let user = null;
  if (getStoredToken()) {
    try {
      const res = await fetch('/me', {
        headers: { Authorization: `Bearer ${getStoredToken()}` },
        credentials: 'same-origin'
      });
      if (res.ok) {
        const data = await res.json();
        user = data.user;
      } else {
        clearSession();
      }
    } catch {
      user = null;
    }
  }
  renderTopBar(user, 'login');
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text == null ? '' : String(text);
  return div.innerHTML;
}
