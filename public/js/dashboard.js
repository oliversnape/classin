/**
 * Student Dashboard: Kanban board with drag-and-drop (desktop) and move buttons (phone/tap).
 */

document.addEventListener('DOMContentLoaded', async () => {
  const user = await initProtectedPage('dashboard');
  if (!user) return;

  const errorEl = document.getElementById('dashboard-error');
  const emptyBannerEl = document.getElementById('dashboard-empty');
  const cols = {
    upcoming: document.getElementById('col-upcoming'),
    preparing: document.getElementById('col-preparing'),
    done: document.getElementById('col-done')
  };
  const counts = {
    upcoming: document.getElementById('count-upcoming'),
    preparing: document.getElementById('count-preparing'),
    done: document.getElementById('count-done')
  };

  let allEvents = [];
  let draggedEventId = null;

  function renderLinks(linksStr) {
    if (!linksStr) return '';
    const urls = linksStr
      .split(',')
      .map((s) => s.trim())
      .filter((u) => /^https?:\/\//i.test(u));
    if (urls.length === 0) return '';
    const linksHtml = urls
      .map((u) => `<a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer">${escapeHtml(u)}</a>`)
      .join('<br>');
    return `<div class="kanban-card-links"><strong>Links:</strong> ${linksHtml}</div>`;
  }

  function renderResources(resources) {
    if (!resources || resources.length === 0) return '';
    const resourceLinks = resources
      .map((resource) => `
        <li>
          <a href="/resources/${resource.id}/file">${escapeHtml(resource.title)}</a>
          <span>${escapeHtml(resource.original_name)}</span>
        </li>
      `)
      .join('');
    return `<div class="kanban-card-resources"><strong>Resources:</strong><ul>${resourceLinks}</ul></div>`;
  }

  function renderCard(ev) {
    const isCancelled = ev.event_status === 'cancelled';
    const otherColumns = [
      { key: 'upcoming', label: 'Upcoming' },
      { key: 'preparing', label: 'Preparing' },
      { key: 'done', label: 'Done' }
    ].filter((col) => col.key !== ev.board_status);

    const moveButtonsHtml = otherColumns
      .map(
        (col) =>
          `<button type="button" class="btn btn-secondary btn-sm move-btn" data-event-id="${ev.id}" data-status="${col.key}">Move to ${col.label}</button>`
      )
      .join('');

    return `
      <article class="kanban-card ${isCancelled ? 'is-cancelled' : ''}" draggable="true" data-event-id="${ev.id}">
        <div class="kanban-card-top">
          <span class="course-code">${escapeHtml(ev.course_code)}</span>
          <span>
            <span class="role-tag">${escapeHtml(ev.type)}</span>
            ${isCancelled ? '<span class="cancelled-pill">Cancelled</span>' : ''}
          </span>
        </div>
        <h3 class="kanban-card-title">${escapeHtml(ev.title)}</h3>
        <div class="kanban-card-meta">
          <strong>When:</strong> ${escapeHtml(ev.date)}${ev.time ? ` at ${escapeHtml(ev.time)}` : ''}
        </div>
        ${ev.syllabus ? `<div class="kanban-card-syllabus"><strong>Syllabus:</strong> ${escapeHtml(ev.syllabus)}</div>` : ''}
        ${renderLinks(ev.links)}
        ${renderResources(ev.resources)}
        <div class="kanban-move-row">${moveButtonsHtml}</div>
      </article>
    `;
  }

  function renderBoard() {
    if (emptyBannerEl) {
      emptyBannerEl.classList.toggle('hidden', allEvents.length > 0);
    }

    const grouped = { upcoming: [], preparing: [], done: [] };
    for (const ev of allEvents) {
      const bucket = grouped[ev.board_status] ? ev.board_status : 'upcoming';
      grouped[bucket].push(ev);
    }

    for (const status of ['upcoming', 'preparing', 'done']) {
      const list = grouped[status];
      counts[status].textContent = String(list.length);
      if (list.length === 0) {
        cols[status].innerHTML = '<div class="empty-state">No events here yet.</div>';
      } else {
        cols[status].innerHTML = list.map(renderCard).join('');
      }
    }

    // Bind drag-start on cards
    document.querySelectorAll('.kanban-card').forEach((card) => {
      card.addEventListener('dragstart', (e) => {
        draggedEventId = Number(card.getAttribute('data-event-id'));
        if (e.dataTransfer) {
          e.dataTransfer.setData('text/plain', String(draggedEventId));
        }
      });
    });

    // Bind move buttons for phone/tap
    document.querySelectorAll('.move-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const eventId = Number(btn.getAttribute('data-event-id'));
        const newStatus = btn.getAttribute('data-status');
        moveEvent(eventId, newStatus);
      });
    });
  }

  async function moveEvent(eventId, newStatus) {
    errorEl.classList.add('hidden');
    try {
      const res = await apiFetch(`/student-events/${eventId}`, {
        method: 'PUT',
        body: JSON.stringify({ status: newStatus })
      });
      const data = await res.json();
      if (!res.ok) {
        errorEl.textContent = data.error || 'Could not move event.';
        errorEl.classList.remove('hidden');
        return;
      }

      const target = allEvents.find((ev) => ev.id === eventId);
      if (target) {
        target.board_status = newStatus;
      }
      renderBoard();
    } catch {
      errorEl.textContent = 'Server error while updating card status.';
      errorEl.classList.remove('hidden');
    }
  }

  // Bind drop targets on columns
  document.querySelectorAll('.kanban-col').forEach((colEl) => {
    const status = colEl.getAttribute('data-status');

    colEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      colEl.classList.add('drag-over');
    });

    colEl.addEventListener('dragleave', () => {
      colEl.classList.remove('drag-over');
    });

    colEl.addEventListener('drop', (e) => {
      e.preventDefault();
      colEl.classList.remove('drag-over');
      const fallbackId = e.dataTransfer ? Number(e.dataTransfer.getData('text/plain')) : 0;
      const eventId = draggedEventId || fallbackId;
      draggedEventId = null;
      if (eventId) {
        moveEvent(eventId, status);
      }
    });
  });

  async function loadEvents() {
    errorEl.classList.add('hidden');
    try {
      const res = await apiFetch('/events');
      const data = await res.json();
      if (!res.ok) {
        errorEl.textContent = data.error || 'Could not load events.';
        errorEl.classList.remove('hidden');
        return;
      }
      allEvents = data.events || [];
      renderBoard();
    } catch {
      errorEl.textContent = 'Server error while loading your dashboard.';
      errorEl.classList.remove('hidden');
    }
  }

  await loadEvents();
});
