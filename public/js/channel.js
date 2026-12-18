/**
 * Course Channel page: displays announcements, teacher/CR paste box, and editable review card.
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
  const reviewDismissBtn = document.getElementById('review-dismiss-btn');

  let activeReviewState = null;

  // Hide paste box completely for students
  if (user.role === 'teacher' || user.role === 'cr') {
    pasteSection.classList.remove('hidden');
  } else {
    pasteSection.remove();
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

      const list = data.announcements || [];
      if (list.length === 0) {
        feedEl.innerHTML = '<div class="empty-state">No announcements posted in this channel yet.</div>';
        return;
      }

      feedEl.innerHTML = list
        .map(
          (a) => `
            <article class="announcement-item">
              <div class="announcement-meta">
                <span>
                  <strong>${escapeHtml(a.author_name)}</strong>
                  <span class="role-tag">${escapeHtml(a.author_role)}</span>
                </span>
                <span>${escapeHtml(a.created_at)}</span>
              </div>
              <p class="announcement-text">${escapeHtml(a.raw_text)}</p>
            </article>
          `
        )
        .join('');
    } catch {
      errorEl.textContent = 'Server error while loading announcements.';
      errorEl.classList.remove('hidden');
    }
  }

  function openReviewCard(announcement, draft, matchedEvent) {
    reviewErrorEl.classList.add('hidden');
    reviewSuccessEl.classList.add('hidden');

    activeReviewState = {
      announcementId: announcement.id,
      draft,
      matchedEvent
    };

    if (matchedEvent) {
      reviewType.value = matchedEvent.type || draft.type || '';
      reviewTitle.value = matchedEvent.title || draft.title || '';
      reviewDate.value = draft.date || matchedEvent.date || '';
      reviewTime.value = draft.time || matchedEvent.time || '';
      reviewSyllabus.value = draft.syllabus || matchedEvent.syllabus || '';

      // Merge existing links with newly parsed link
      const existingLinks = matchedEvent.links ? matchedEvent.links.split(',').map((s) => s.trim()).filter(Boolean) : [];
      if (draft.links && !existingLinks.includes(draft.links)) {
        existingLinks.push(draft.links);
      }
      reviewLinks.value = existingLinks.join(', ');

      reviewMatchBanner.classList.remove('hidden');
      if (draft.isCancel) {
        reviewMatchBanner.textContent = `Cancellation detected for existing event "${matchedEvent.title}".`;
        reviewSubmitBtn.textContent = 'Cancel this event';
        reviewSubmitBtn.className = 'btn btn-danger';
      } else if (draft.isLinkOnly) {
        reviewMatchBanner.textContent = `Matched "${matchedEvent.title}" by syllabus chapter — attaching link.`;
        reviewSubmitBtn.textContent = 'Update this event';
        reviewSubmitBtn.className = 'btn btn-primary';
      } else {
        reviewMatchBanner.textContent = `Matched existing event "${matchedEvent.title}" — confirm changes to update.`;
        reviewSubmitBtn.textContent = 'Update this event';
        reviewSubmitBtn.className = 'btn btn-primary';
      }
    } else {
      reviewType.value = draft.type || '';
      reviewTitle.value = draft.title || '';
      reviewDate.value = draft.date || '';
      reviewTime.value = draft.time || '';
      reviewSyllabus.value = draft.syllabus || '';
      reviewLinks.value = draft.links || '';

      reviewMatchBanner.classList.add('hidden');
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

      if (res.status === 404 || res.status === 501) {
        reviewSuccessEl.textContent = 'Validation passed! Event publishing and updates will be connected in Chunk 3.';
        reviewSuccessEl.classList.remove('hidden');
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        reviewErrorEl.textContent = data.error || 'Could not save event.';
        reviewErrorEl.classList.remove('hidden');
        return;
      }

      reviewSuccessEl.textContent = data.message || 'Event saved successfully.';
      reviewSuccessEl.classList.remove('hidden');
    } catch {
      reviewErrorEl.textContent = 'Server error while saving event.';
      reviewErrorEl.classList.remove('hidden');
    }
  });

  reviewDismissBtn.addEventListener('click', () => {
    reviewCard.classList.add('hidden');
    activeReviewState = null;
  });

  await loadChannel();
});
