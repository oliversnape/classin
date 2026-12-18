/**
 * Course Channel page: displays announcements, teacher/CR paste box, inline edit,
 * teacher-only delete with confirmation, and editable review card.
 */

document.addEventListener('DOMContentLoaded', async () => {
  const user = await initProtectedPage('courses');
  if (!user) return;

  const params = new URLSearchParams(window.location.search);
  let courseId = Number(params.get('courseId'));

  const codeEl = document.getElementById('channel-code');
  const titleEl = document.getElementById('channel-title');
  const subtitleEl = document.getElementById('channel-subtitle');
  const errorEl = document.getElementById('channel-error');
  const feedEl = document.getElementById('announcement-feed');
  const resourceListEl = document.getElementById('resource-list');
  const resourcesErrorEl = document.getElementById('resources-error');

  const pasteSection = document.getElementById('paste-section');
  const pasteForm = document.getElementById('announcement-form');
  const rawTextInput = document.getElementById('raw-text');
  const pasteErrorEl = document.getElementById('paste-error');

  const reviewCard = document.getElementById('review-card');
  const reviewMatchBanner = document.getElementById('review-match-banner');
  const reviewErrorEl = document.getElementById('review-error');
  const reviewSuccessEl = document.getElementById('review-success');
  const reviewForm = document.getElementById('review-form');
  const reviewType = document.getElementById('review-type');
  const reviewTitle = document.getElementById('review-title');
  const reviewDate = document.getElementById('review-date');
  const reviewTime = document.getElementById('review-time');
  const reviewSyllabus = document.getElementById('review-syllabus');
  const reviewLinks = document.getElementById('review-links');
  const reviewSubmitBtn = document.getElementById('review-submit-btn');
  const reviewSaveTextBtn = document.getElementById('review-save-text-btn');
  const reviewDismissBtn = document.getElementById('review-dismiss-btn');

  const toggleUploadBtn = document.getElementById('toggle-upload-btn');
  const resourceSection = document.getElementById('resource-upload-section');
  const resourceForm = document.getElementById('resource-form');
  const resourceTitleInput = document.getElementById('resource-title');
  const resourceEventSelect = document.getElementById('resource-event');
  const resourceFileInput = document.getElementById('resource-file');
  const resourceErrorEl = document.getElementById('resource-error');
  const resourceSuccessEl = document.getElementById('resource-success');
  const cancelUploadBtn = document.getElementById('cancel-upload-btn');

  let activeReviewState = null;
  let announcementsCache = [];
  let resourceCache = [];

  function renderResource(resource) {
    const eventLabel = resource.event_title
      ? `<span class="resource-event">Linked to ${escapeHtml(resource.event_title)}</span>`
      : '';
    const canDelete = user.role === 'teacher' ||
      (user.role === 'cr' && Number(resource.uploaded_by) === Number(user.id));
    const actions = `
      <div class="resource-actions">
        <a class="btn btn-secondary btn-sm" href="/resources/${resource.id}/file">Download</a>
        ${canDelete ? `<button type="button" class="btn btn-danger btn-sm delete-resource-btn" data-id="${resource.id}">Delete</button>` : ''}
      </div>
    `;
    return `
      <article class="resource-item">
        <div>
          <strong>${escapeHtml(resource.title)}</strong>
          <div class="resource-meta">
            ${escapeHtml(resource.original_name)} &middot; ${formatFileSize(resource.size)}
            ${eventLabel}
          </div>
        </div>
        ${actions}
        <div class="resource-delete-slot" id="resource-slot-${resource.id}"></div>
      </article>
    `;
  }

  function openResourceDeleteConfirm(resource) {
    const slot = document.getElementById(`resource-slot-${resource.id}`);
    if (!slot) return;

    slot.innerHTML = `
      <div class="confirm-delete-box">
        <span>Delete this resource?</span>
        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
          <button type="button" class="btn btn-danger btn-sm confirm-resource-delete-btn">Delete</button>
          <button type="button" class="btn btn-secondary btn-sm cancel-resource-delete-btn">Cancel</button>
        </div>
        <div class="error-box hidden resource-delete-error" role="alert"></div>
      </div>
    `;

    const errorEl = slot.querySelector('.resource-delete-error');
    const confirmButton = slot.querySelector('.confirm-resource-delete-btn');
    slot.querySelector('.cancel-resource-delete-btn').addEventListener('click', () => {
      slot.innerHTML = '';
    });

    confirmButton.addEventListener('click', async () => {
      confirmButton.disabled = true;
      errorEl.classList.add('hidden');
      try {
        const res = await apiFetch(`/resources/${resource.id}`, { method: 'DELETE' });
        const data = await res.json();
        if (!res.ok) {
          errorEl.textContent = data.error || 'Could not delete resource.';
          errorEl.classList.remove('hidden');
          confirmButton.disabled = false;
          return;
        }
        await loadResources();
      } catch {
        errorEl.textContent = 'Server error while deleting resource.';
        errorEl.classList.remove('hidden');
        confirmButton.disabled = false;
      }
    });
  }

  function formatFileSize(size) {
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  async function loadResources() {
    resourcesErrorEl.classList.add('hidden');
    try {
      const res = await apiFetch(`/courses/${courseId}/resources`);
      const data = await res.json();
      if (!res.ok) {
        resourcesErrorEl.textContent = data.error || 'Could not load resources.';
        resourcesErrorEl.classList.remove('hidden');
        return;
      }

      const resources = data.resources || [];
      resourceCache = resources;
      resourceListEl.innerHTML = resources.length
        ? resources.map(renderResource).join('')
        : '<div class="empty-state">No resources have been uploaded for this course yet.</div>';
      resourceListEl.querySelectorAll('.delete-resource-btn').forEach((button) => {
        button.addEventListener('click', () => {
          const resourceId = Number(button.getAttribute('data-id'));
          const resource = resourceCache.find((item) => Number(item.id) === resourceId);
          if (resource) openResourceDeleteConfirm(resource);
        });
      });
    } catch {
      resourcesErrorEl.textContent = 'Server error while loading resources.';
      resourcesErrorEl.classList.remove('hidden');
    }
  }

  // Hide paste box and resource upload controls completely for students
  if (user.role === 'teacher' || user.role === 'cr') {
    pasteSection.classList.remove('hidden');
    toggleUploadBtn.classList.remove('hidden');
  } else {
    pasteSection.remove();
    toggleUploadBtn.remove();
    resourceSection.remove();
  }

  // Fallback to user's first course if ?courseId is missing
  if (!courseId) {
    try {
      const cRes = await apiFetch('/courses');
      const cData = await cRes.json();
      if (cRes.ok && cData.courses && cData.courses.length > 0) {
        courseId = cData.courses[0].id;
      }
    } catch {
      // Handled below
    }
  }

  if (!courseId) {
    errorEl.textContent = 'No course selected. Return to Courses to pick a channel.';
    errorEl.classList.remove('hidden');
    return;
  }

  function renderAnnouncementItem(a) {
    const canEdit = user.role === 'teacher' || user.role === 'cr';
    const canDelete = user.role === 'teacher';

    const editedHtml = a.edited_by && a.editor_name
      ? `<div class="announcement-edited">Edited by ${escapeHtml(a.editor_name)} &middot; ${escapeHtml(a.edited_at)}</div>`
      : '';

    const actionsHtml = canEdit || canDelete
      ? `
        <div class="announcement-actions">
          ${canEdit ? `<button type="button" class="btn btn-secondary btn-sm edit-ann-btn" data-id="${a.id}">Edit</button>` : ''}
          ${canDelete ? `<button type="button" class="btn btn-danger btn-sm delete-ann-btn" data-id="${a.id}">Delete</button>` : ''}
        </div>
      `
      : '';

    return `
      <article class="announcement-item" data-announcement-id="${a.id}">
        <div class="announcement-meta">
          <span>
            <strong>${escapeHtml(a.author_name)}</strong>
            <span class="role-tag">${escapeHtml(a.author_role)}</span>
          </span>
          <span>${escapeHtml(a.created_at)}</span>
        </div>
        <p class="announcement-text">${escapeHtml(a.raw_text)}</p>
        ${editedHtml}
        ${actionsHtml}
        <div class="announcement-slot" id="ann-slot-${a.id}"></div>
      </article>
    `;
  }

  function openEditBox(announcement) {
    const slot = document.getElementById(`ann-slot-${announcement.id}`);
    if (!slot) return;

    slot.innerHTML = `
      <div class="announcement-edit-box">
        <div class="error-box hidden" id="edit-err-${announcement.id}" role="alert"></div>
        <textarea rows="3" id="edit-text-${announcement.id}">${escapeHtml(announcement.raw_text)}</textarea>
        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
          <button type="button" class="btn btn-primary btn-sm save-edit-btn" data-id="${announcement.id}">Save</button>
          <button type="button" class="btn btn-secondary btn-sm cancel-edit-btn" data-id="${announcement.id}">Cancel</button>
        </div>
      </div>
    `;

    const errBox = document.getElementById(`edit-err-${announcement.id}`);
    const textarea = document.getElementById(`edit-text-${announcement.id}`);

    slot.querySelector('.cancel-edit-btn').addEventListener('click', () => {
      slot.innerHTML = '';
    });

    slot.querySelector('.save-edit-btn').addEventListener('click', async () => {
      errBox.classList.add('hidden');
      const newText = textarea.value.trim();
      if (!newText) {
        errBox.textContent = 'Announcement text cannot be empty.';
        errBox.classList.remove('hidden');
        return;
      }

      try {
        const res = await apiFetch(`/announcements/${announcement.id}`, {
          method: 'PUT',
          body: JSON.stringify({ raw_text: newText, preview: true })
        });
        const data = await res.json();
        if (!res.ok) {
          errBox.textContent = data.error || 'Could not parse edited announcement.';
          errBox.classList.remove('hidden');
          return;
        }

        slot.innerHTML = '';
        openReviewCard(data.announcement, data.draft, data.linkedEvent || data.matchedEvent, {
          isEdit: true,
          editedRawText: newText,
          linkedEvent: data.linkedEvent || null
        });
      } catch {
        errBox.textContent = 'Server error while parsing edited announcement.';
        errBox.classList.remove('hidden');
      }
    });
  }

  function openDeleteConfirm(announcement) {
    const slot = document.getElementById(`ann-slot-${announcement.id}`);
    if (!slot) return;

    slot.innerHTML = `
      <div class="confirm-delete-box">
        <span>Delete this announcement?</span>
        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
          <button type="button" class="btn btn-danger btn-sm confirm-delete-btn" data-id="${announcement.id}">Delete</button>
          <button type="button" class="btn btn-secondary btn-sm cancel-delete-btn" data-id="${announcement.id}">Cancel</button>
        </div>
      </div>
    `;

    slot.querySelector('.cancel-delete-btn').addEventListener('click', () => {
      slot.innerHTML = '';
    });

    slot.querySelector('.confirm-delete-btn').addEventListener('click', async () => {
      try {
        const res = await apiFetch(`/announcements/${announcement.id}`, {
          method: 'DELETE'
        });
        const data = await res.json();
        if (!res.ok) {
          errorEl.textContent = data.error || 'Could not delete announcement.';
          errorEl.classList.remove('hidden');
          return;
        }

        if (activeReviewState && activeReviewState.announcementId === announcement.id) {
          reviewCard.classList.add('hidden');
          activeReviewState = null;
        }
        await loadChannel();
      } catch {
        errorEl.textContent = 'Server error while deleting announcement.';
        errorEl.classList.remove('hidden');
      }
    });
  }

  async function loadChannel() {
    errorEl.classList.add('hidden');
    try {
      const res = await apiFetch(`/courses/${courseId}/announcements`);
      const data = await res.json();
      if (!res.ok) {
        errorEl.textContent = data.error || 'Could not load channel.';
        errorEl.classList.remove('hidden');
        return;
      }

      codeEl.textContent = data.course.code;
      titleEl.textContent = data.course.name;
      subtitleEl.textContent = `Instructor: ${data.course.teacher_name}`;

      // Populate optional event dropdown for resource uploads
      if (resourceEventSelect) {
        const previousVal = resourceEventSelect.value;
        const events = data.events || [];
        resourceEventSelect.innerHTML =
          '<option value="">None (general course resource)</option>' +
          events
            .map((ev) => `<option value="${ev.id}">${escapeHtml(ev.title)} (${escapeHtml(ev.date)})</option>`)
            .join('');
        if (previousVal) {
          resourceEventSelect.value = previousVal;
        }
      }

      await loadResources();
      announcementsCache = data.announcements || [];
      if (announcementsCache.length === 0) {
        feedEl.innerHTML = '<div class="empty-state">No announcements posted in this channel yet.</div>';
        return;
      }

      feedEl.innerHTML = announcementsCache.map(renderAnnouncementItem).join('');

      document.querySelectorAll('.edit-ann-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number(btn.getAttribute('data-id'));
          const target = announcementsCache.find((item) => item.id === id);
          if (target) openEditBox(target);
        });
      });

      document.querySelectorAll('.delete-ann-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number(btn.getAttribute('data-id'));
          const target = announcementsCache.find((item) => item.id === id);
          if (target) openDeleteConfirm(target);
        });
      });
    } catch {
      errorEl.textContent = 'Server error while loading announcements.';
      errorEl.classList.remove('hidden');
    }
  }

  function openReviewCard(announcement, draft, matchedEvent, editOptions = {}) {
    reviewErrorEl.classList.add('hidden');
    reviewSuccessEl.classList.add('hidden');

    const isEdit = Boolean(editOptions.isEdit);
    const linkedEvent = editOptions.linkedEvent || null;

    activeReviewState = {
      announcementId: announcement.id,
      draft,
      matchedEvent,
      isEdit,
      editedRawText: editOptions.editedRawText || announcement.raw_text,
      linkedEvent
    };

    if (matchedEvent) {
      reviewType.value = draft.type || matchedEvent.type || '';
      reviewTitle.value = isEdit ? (draft.title || matchedEvent.title || '') : (matchedEvent.title || draft.title || '');
      reviewDate.value = draft.date || matchedEvent.date || '';
      reviewTime.value = draft.time || matchedEvent.time || '';
      reviewSyllabus.value = draft.syllabus || matchedEvent.syllabus || '';

      const existingLinks = matchedEvent.links ? matchedEvent.links.split(',').map((s) => s.trim()).filter(Boolean) : [];
      if (draft.links && !existingLinks.includes(draft.links)) {
        existingLinks.push(draft.links);
      }
      reviewLinks.value = existingLinks.join(', ');

      reviewMatchBanner.classList.remove('hidden');
      if (draft.isCancel && !isEdit) {
        reviewMatchBanner.textContent = `Cancellation detected for existing event "${matchedEvent.title}".`;
        reviewSubmitBtn.textContent = 'Cancel this event';
        reviewSubmitBtn.className = 'btn btn-danger';
      } else if (linkedEvent) {
        reviewMatchBanner.textContent = `This announcement already created "${linkedEvent.title}". Review changes to update the announcement and linked event.`;
        reviewSubmitBtn.textContent = 'Update this event';
        reviewSubmitBtn.className = 'btn btn-primary';
      } else if (draft.isLinkOnly) {
        reviewMatchBanner.textContent = `Matched "${matchedEvent.title}" by syllabus chapter — attaching link.`;
        reviewSubmitBtn.textContent = 'Update this event';
        reviewSubmitBtn.className = 'btn btn-primary';
      } else {
        reviewMatchBanner.textContent = `Matched existing event "${matchedEvent.title}" — confirm changes to update.`;
        reviewSubmitBtn.textContent = 'Update this event';
        reviewSubmitBtn.className = 'btn btn-primary';
      }
      reviewSaveTextBtn.classList.add('hidden');
    } else {
      reviewType.value = draft.type || '';
      reviewTitle.value = draft.title || '';
      reviewDate.value = draft.date || '';
      reviewTime.value = draft.time || '';
      reviewSyllabus.value = draft.syllabus || '';
      reviewLinks.value = draft.links || '';

      if (isEdit) {
        reviewMatchBanner.textContent = 'Editing announcement text. Publish a new event from it or save the text change only.';
        reviewMatchBanner.classList.remove('hidden');
        reviewSaveTextBtn.classList.remove('hidden');
      } else {
        reviewMatchBanner.classList.add('hidden');
        reviewSaveTextBtn.classList.add('hidden');
      }
      reviewSubmitBtn.textContent = 'Publish';
      reviewSubmitBtn.className = 'btn btn-primary';
    }

    reviewCard.classList.remove('hidden');
    reviewCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  if (pasteForm) {
    pasteForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      pasteErrorEl.classList.add('hidden');

      const rawText = rawTextInput.value.trim();
      if (!rawText) {
        pasteErrorEl.textContent = 'Please paste an announcement before extracting.';
        pasteErrorEl.classList.remove('hidden');
        return;
      }

      try {
        const res = await apiFetch('/announcements', {
          method: 'POST',
          body: JSON.stringify({ course_id: courseId, raw_text: rawText })
        });
        const data = await res.json();
        if (!res.ok) {
          pasteErrorEl.textContent = data.error || 'Could not post announcement.';
          pasteErrorEl.classList.remove('hidden');
          return;
        }

        rawTextInput.value = '';
        await loadChannel();
        openReviewCard(data.announcement, data.draft, data.matchedEvent);
      } catch {
        pasteErrorEl.textContent = 'Server error while posting announcement.';
        pasteErrorEl.classList.remove('hidden');
      }
    });
  }

  // Save edited announcement text only (when no linked event exists)
  reviewSaveTextBtn.addEventListener('click', async () => {
    if (!activeReviewState || !activeReviewState.isEdit) return;
    reviewErrorEl.classList.add('hidden');
    reviewSuccessEl.classList.add('hidden');

    try {
      const res = await apiFetch(`/announcements/${activeReviewState.announcementId}`, {
        method: 'PUT',
        body: JSON.stringify({ raw_text: activeReviewState.editedRawText })
      });
      const data = await res.json();
      if (!res.ok) {
        reviewErrorEl.textContent = data.error || 'Could not update announcement.';
        reviewErrorEl.classList.remove('hidden');
        return;
      }

      reviewSuccessEl.textContent = data.message || 'Announcement updated.';
      reviewSuccessEl.classList.remove('hidden');
      await loadChannel();
      await refreshNotificationBadge();
    } catch {
      reviewErrorEl.textContent = 'Server error while updating announcement.';
      reviewErrorEl.classList.remove('hidden');
    }
  });

  reviewForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    reviewErrorEl.classList.add('hidden');
    reviewSuccessEl.classList.add('hidden');

    const title = reviewTitle.value.trim();
    const date = reviewDate.value.trim();

    if (!title || !date) {
      reviewErrorEl.textContent = 'Title and Date are required before publishing or updating.';
      reviewErrorEl.classList.remove('hidden');
      return;
    }

    if (!activeReviewState) return;

    const payload = {
      course_id: courseId,
      announcement_id: activeReviewState.announcementId,
      type: reviewType.value.trim() || 'Resource',
      title,
      date,
      time: reviewTime.value.trim(),
      syllabus: reviewSyllabus.value.trim(),
      links: reviewLinks.value.trim()
    };

    try {
      // Edit confirmation flow
      if (activeReviewState.isEdit) {
        const editRes = await apiFetch(`/announcements/${activeReviewState.announcementId}`, {
          method: 'PUT',
          body: JSON.stringify({
            raw_text: activeReviewState.editedRawText,
            event: activeReviewState.linkedEvent ? payload : undefined
          })
        });
        const editData = await editRes.json();
        if (!editRes.ok) {
          reviewErrorEl.textContent = editData.error || 'Could not save announcement edit.';
          reviewErrorEl.classList.remove('hidden');
          return;
        }

        // If the announcement didn't own an event yet, also publish or update the matched event
        if (!activeReviewState.linkedEvent) {
          if (activeReviewState.matchedEvent) {
            const putRes = await apiFetch(`/events/${activeReviewState.matchedEvent.id}`, {
              method: 'PUT',
              body: JSON.stringify(payload)
            });
            const putData = await putRes.json();
            if (!putRes.ok) {
              reviewErrorEl.textContent = putData.error || 'Could not update matched event.';
              reviewErrorEl.classList.remove('hidden');
              return;
            }
            reviewSuccessEl.textContent = putData.message || 'Announcement and event updated.';
          } else {
            const postRes = await apiFetch('/events', {
              method: 'POST',
              body: JSON.stringify(payload)
            });
            const postData = await postRes.json();
            if (!postRes.ok) {
              reviewErrorEl.textContent = postData.error || 'Could not publish event.';
              reviewErrorEl.classList.remove('hidden');
              return;
            }
            reviewSuccessEl.textContent = postData.message || 'Announcement updated and event published.';
          }
        } else {
          reviewSuccessEl.textContent = editData.message || 'Announcement and linked event updated.';
        }

        reviewSuccessEl.classList.remove('hidden');
        await loadChannel();
        await refreshNotificationBadge();
        return;
      }

      // New announcement publish / update / cancel flow
      let res;
      if (activeReviewState.matchedEvent && activeReviewState.draft.isCancel) {
        res = await apiFetch(`/events/${activeReviewState.matchedEvent.id}`, {
          method: 'DELETE'
        });
      } else if (activeReviewState.matchedEvent) {
        res = await apiFetch(`/events/${activeReviewState.matchedEvent.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
      } else {
        res = await apiFetch('/events', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
      }

      const data = await res.json();
      if (!res.ok) {
        reviewErrorEl.textContent = data.error || 'Could not save event.';
        reviewErrorEl.classList.remove('hidden');
        return;
      }

      reviewSuccessEl.textContent = data.message || 'Event saved successfully.';
      reviewSuccessEl.classList.remove('hidden');
      await loadChannel();
      await refreshNotificationBadge();
    } catch {
      reviewErrorEl.textContent = 'Server error while saving event.';
      reviewErrorEl.classList.remove('hidden');
    }
  });

  reviewDismissBtn.addEventListener('click', () => {
    reviewCard.classList.add('hidden');
    activeReviewState = null;
  });

  if (toggleUploadBtn && resourceSection && resourceForm) {
    toggleUploadBtn.addEventListener('click', () => {
      resourceErrorEl.classList.add('hidden');
      resourceSuccessEl.classList.add('hidden');
      resourceSection.classList.toggle('hidden');
    });

    cancelUploadBtn.addEventListener('click', () => {
      resourceSection.classList.add('hidden');
      resourceErrorEl.classList.add('hidden');
      resourceSuccessEl.classList.add('hidden');
    });

    resourceForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      resourceErrorEl.classList.add('hidden');
      resourceSuccessEl.classList.add('hidden');

      const title = resourceTitleInput.value.trim();
      const file = resourceFileInput.files && resourceFileInput.files[0];

      if (!title) {
        resourceErrorEl.textContent = 'Please enter a resource title.';
        resourceErrorEl.classList.remove('hidden');
        return;
      }
      if (!file) {
        resourceErrorEl.textContent = 'Please select a PDF file to upload.';
        resourceErrorEl.classList.remove('hidden');
        return;
      }

      const formData = new FormData();
      formData.append('title', title);
      if (resourceEventSelect.value) {
        formData.append('event_id', resourceEventSelect.value);
      }
      formData.append('file', file);

      try {
        const res = await apiFetch(`/courses/${courseId}/resources`, {
          method: 'POST',
          body: formData
        });
        const data = await res.json();
        if (!res.ok) {
          resourceErrorEl.textContent = data.error || 'Upload failed.';
          resourceErrorEl.classList.remove('hidden');
          return;
        }

        resourceSuccessEl.textContent = data.message || 'Resource uploaded successfully.';
        resourceSuccessEl.classList.remove('hidden');
        resourceForm.reset();
        await loadResources();
        await refreshNotificationBadge();
      } catch {
        resourceErrorEl.textContent = 'Server error while uploading resource.';
        resourceErrorEl.classList.remove('hidden');
      }
    });
  }

  await loadChannel();
});
