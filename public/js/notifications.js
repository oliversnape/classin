/**
 * Notifications page: lists alerts, opens linked course channels on click,
 * and allows marking notifications as read.
 */

document.addEventListener('DOMContentLoaded', async () => {
  const user = await initProtectedPage('notifications');
  if (!user) return;

  const listEl = document.getElementById('notifications-list');
  const errorEl = document.getElementById('notifications-error');

  async function loadNotifications() {
    errorEl.classList.add('hidden');
    try {
      const res = await apiFetch('/notifications');
      const data = await res.json();
      if (!res.ok) {
        errorEl.textContent = data.error || 'Could not load notifications.';
        errorEl.classList.remove('hidden');
        return;
      }

      const items = data.notifications || [];
      if (items.length === 0) {
        listEl.innerHTML = '<div class="empty-state">No notifications yet.</div>';
        return;
      }

      listEl.innerHTML = items
        .map((n) => {
          const msgHtml = n.course_id
            ? `<a href="/channel.html?courseId=${n.course_id}" class="notif-link notif-open" data-id="${n.id}" data-course-id="${n.course_id}" data-unread="${n.is_read ? '0' : '1'}">${escapeHtml(n.message)}</a>`
            : escapeHtml(n.message);

          return `
            <article class="notif-item ${n.is_read ? '' : 'notif-unread'}">
              <div>
                <p class="notif-message">${msgHtml}</p>
                <div class="notif-time">${escapeHtml(n.created_at)} &middot; ${n.is_read ? 'Read' : 'Unread'}</div>
              </div>
              ${
                n.is_read
                  ? ''
                  : `<button type="button" class="btn btn-secondary btn-sm mark-read-btn" data-id="${n.id}">Mark as read</button>`
              }
            </article>
          `;
        })
        .join('');

      document.querySelectorAll('.notif-open').forEach((link) => {
        link.addEventListener('click', async (e) => {
          const id = Number(link.getAttribute('data-id'));
          const courseId = Number(link.getAttribute('data-course-id'));
          const isUnread = link.getAttribute('data-unread') === '1';
          if (isUnread && id) {
            e.preventDefault();
            try {
              await apiFetch(`/notifications/${id}`, { method: 'PUT' });
            } catch {
              // Navigate even if mark-read fails
            }
            window.location.href = `/channel.html?courseId=${courseId}`;
          }
        });
      });

      document.querySelectorAll('.mark-read-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = Number(btn.getAttribute('data-id'));
          await markAsRead(id);
        });
      });
    } catch {
      errorEl.textContent = 'Server error while loading notifications.';
      errorEl.classList.remove('hidden');
    }
  }

  async function markAsRead(id) {
    errorEl.classList.add('hidden');
    try {
      const res = await apiFetch(`/notifications/${id}`, { method: 'PUT' });
      const data = await res.json();
      if (!res.ok) {
        errorEl.textContent = data.error || 'Could not mark notification as read.';
        errorEl.classList.remove('hidden');
        return;
      }
      await loadNotifications();
      await refreshNotificationBadge();
    } catch {
      errorEl.textContent = 'Server error while updating notification.';
      errorEl.classList.remove('hidden');
    }
  }

  await loadNotifications();
});
