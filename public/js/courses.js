/**
 * Courses page: fetches and displays the user's course channels.
 */

document.addEventListener('DOMContentLoaded', async () => {
  const user = await initProtectedPage('courses');
  if (!user) return;

  const listEl = document.getElementById('courses-list');
  const errorEl = document.getElementById('courses-error');
  const subtitleEl = document.getElementById('courses-subtitle');

  subtitleEl.textContent =
    user.role === 'teacher'
      ? 'Courses you teach. Open a channel to post announcements and publish events.'
      : 'Courses you are enrolled in. Open a channel to read announcements.';

  try {
    const res = await apiFetch('/courses');
    const data = await res.json();

    if (!res.ok) {
      errorEl.textContent = data.error || 'Could not load courses.';
      errorEl.classList.remove('hidden');
      return;
    }

    const courses = data.courses || [];
    if (courses.length === 0) {
      listEl.innerHTML = '<div class="empty-state">No courses found for your account.</div>';
      return;
    }

    listEl.innerHTML = courses
      .map(
        (course) => `
          <article class="card course-card">
            <div>
              <div class="course-code">${escapeHtml(course.code)}</div>
              <h2 class="course-title">${escapeHtml(course.name)}</h2>
              <div class="course-meta">Instructor: ${escapeHtml(course.teacher_name)}</div>
            </div>
            <a class="btn btn-primary" href="/channel.html?courseId=${course.id}">Open Channel</a>
          </article>
        `
      )
      .join('');
  } catch {
    errorEl.textContent = 'Server error while loading courses.';
    errorEl.classList.remove('hidden');
  }
});
