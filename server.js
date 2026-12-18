const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { db } = require('./db');
const { parseAnnouncement } = require('./parser');

const app = express();
const PORT = process.env.PORT || 3000;
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Configure Multer disk storage with random filenames so collisions never happen
const resourceUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOADS_DIR),
    filename: (req, file, cb) => {
      cb(null, `${crypto.randomBytes(16).toString('hex')}.pdf`);
    }
  }),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (file.mimetype !== 'application/pdf' || ext !== '.pdf') {
      const err = new Error('Only PDF files (.pdf) are allowed.');
      err.statusCode = 400;
      return cb(err);
    }
    cb(null, true);
  }
});

/**
 * Verify a file on disk actually starts with the PDF magic header (%PDF-).
 */
function isRealPdfFile(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(5);
    const bytesRead = fs.readSync(fd, buf, 0, 5, 0);
    return bytesRead === 5 && buf.toString('ascii') === '%PDF-';
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      fs.closeSync(fd);
    }
  }
}

/**
 * Safely delete an uploaded file when server-side validation fails.
 */
function removeUploadedFile(file) {
  if (file && file.path && fs.existsSync(file.path)) {
    try {
      fs.unlinkSync(file.path);
    } catch {
      // Ignore cleanup failures
    }
  }
}

// In-memory session store: token -> { id, name, email, role }
const sessions = new Map();

app.use(express.json());
app.use(express.urlencoded({ extended: false }));

/**
 * Parse Cookie header into a key/value object without external dependencies.
 */
function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      cookies[key] = decodeURIComponent(val);
    }
  }
  return cookies;
}

/**
 * Extract the current authenticated user from Bearer header or session cookie.
 */
function getSession(req) {
  const authHeader = req.headers.authorization || '';
  let token = '';
  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req);
    token = cookies.classin_token || '';
  }

  if (!token || !sessions.has(token)) {
    return null;
  }
  return { token, user: sessions.get(token) };
}

/**
 * Require a valid session for API routes.
 */
function requireAuth(req, res, next) {
  const session = getSession(req);
  if (!session) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }
  req.token = session.token;
  req.user = session.user;
  next();
}

/**
 * Require one of the allowed user roles.
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: you do not have permission for this action.' });
    }
    next();
  };
}

/**
 * Map a role to its default landing page after login.
 */
function getHomeForRole(role) {
  if (role === 'student') {
    return '/dashboard.html';
  }
  return '/courses.html';
}

// Protect HTML pages so logged-out visitors cannot open any page except login
const protectedPages = new Set([
  '/courses.html',
  '/channel.html',
  '/dashboard.html',
  '/notifications.html'
]);

app.use((req, res, next) => {
  if (!protectedPages.has(req.path)) {
    return next();
  }

  const session = getSession(req);
  if (!session) {
    return res.redirect('/login.html');
  }

  // Teachers do not have a student Kanban board; send them to Courses
  if (req.path === '/dashboard.html' && session.user.role === 'teacher') {
    return res.redirect('/courses.html');
  }

  next();
});

// Serve login page at / and /login
app.get(['/', '/login', '/login.html'], (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Static assets under /public
app.use(express.static(path.join(__dirname, 'public')));

// POST /login - authenticate user, create session token, and return role
app.post('/login', (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    return res.status(400).json({ error: 'Please enter both email and password.' });
  }

  const user = db.prepare('SELECT id, name, email, role, password_hash FROM users WHERE lower(email) = ?').get(email);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const token = crypto.randomBytes(24).toString('hex');
  const sessionUser = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role
  };
  sessions.set(token, sessionUser);

  res.setHeader(
    'Set-Cookie',
    `classin_token=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax`
  );

  return res.json({
    token,
    role: user.role,
    redirectTo: getHomeForRole(user.role),
    user: sessionUser
  });
});

// POST /logout - invalidate session token and clear cookie
app.post('/logout', (req, res) => {
  const session = getSession(req);
  if (session) {
    sessions.delete(session.token);
  }
  res.setHeader('Set-Cookie', 'classin_token=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax');
  res.json({ ok: true });
});

// GET /me - return currently logged-in user for the header bar
app.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// GET /courses - teachers see courses they teach; CR and students see enrolled courses
app.get('/courses', requireAuth, (req, res) => {
  let courses;
  if (req.user.role === 'teacher') {
    courses = db.prepare(`
      SELECT c.id, c.code, c.name, c.teacher_id, u.name AS teacher_name
      FROM courses c
      JOIN users u ON u.id = c.teacher_id
      WHERE c.teacher_id = ?
      ORDER BY c.id
    `).all(req.user.id);
  } else {
    courses = db.prepare(`
      SELECT c.id, c.code, c.name, c.teacher_id, u.name AS teacher_name
      FROM courses c
      JOIN enrollments e ON e.course_id = c.id
      JOIN users u ON u.id = c.teacher_id
      WHERE e.user_id = ?
      ORDER BY c.id
    `).all(req.user.id);
  }
  res.json({ courses });
});

/**
 * Verify whether the current user teaches or is enrolled in the given course.
 */
function canAccessCourse(user, courseId) {
  const course = db
    .prepare(`
      SELECT c.id, c.code, c.name, c.teacher_id, u.name AS teacher_name
      FROM courses c
      JOIN users u ON u.id = c.teacher_id
      WHERE c.id = ?
    `)
    .get(courseId);

  if (!course) {
    return { status: 404, error: 'Course not found.' };
  }

  if (user.role === 'teacher') {
    if (course.teacher_id !== user.id) {
      return { status: 403, error: 'Forbidden: you do not teach this course.' };
    }
    return { course };
  }

  const enrolled = db
    .prepare('SELECT 1 FROM enrollments WHERE user_id = ? AND course_id = ?')
    .get(user.id, courseId);
  if (!enrolled) {
    return { status: 403, error: 'Forbidden: you are not enrolled in this course.' };
  }
  return { course };
}

/**
 * Fetch a single announcement with author and editor metadata.
 */
function fetchAnnouncementById(id) {
  return db.prepare(`
    SELECT a.id, a.course_id, a.posted_by, a.raw_text, a.created_at,
           a.edited_by, a.edited_at, a.is_deleted,
           u.name AS author_name, u.role AS author_role,
           eu.name AS editor_name, eu.role AS editor_role,
           (SELECT id FROM events WHERE announcement_id = a.id AND status = 'active' LIMIT 1) AS linked_event_id
    FROM announcements a
    JOIN users u ON u.id = a.posted_by
    LEFT JOIN users eu ON eu.id = a.edited_by
    WHERE a.id = ?
  `).get(id);
}

// GET /courses/:id/announcements - announcement feed for a course channel (excludes deleted)
app.get('/courses/:id/announcements', requireAuth, (req, res) => {
  const courseId = Number(req.params.id);
  if (!Number.isInteger(courseId) || courseId <= 0) {
    return res.status(400).json({ error: 'Invalid course ID.' });
  }

  const access = canAccessCourse(req.user, courseId);
  if (access.error) {
    return res.status(access.status).json({ error: access.error });
  }

  const announcements = db.prepare(`
    SELECT a.id, a.course_id, a.posted_by, a.raw_text, a.created_at,
           a.edited_by, a.edited_at, a.is_deleted,
           u.name AS author_name, u.role AS author_role,
           eu.name AS editor_name, eu.role AS editor_role,
           (SELECT id FROM events WHERE announcement_id = a.id AND status = 'active' LIMIT 1) AS linked_event_id
    FROM announcements a
    JOIN users u ON u.id = a.posted_by
    LEFT JOIN users eu ON eu.id = a.edited_by
    WHERE a.course_id = ? AND a.is_deleted = 0
    ORDER BY a.id DESC
  `).all(courseId);

  const events = db.prepare(`
    SELECT id, title, date, time, type, status
    FROM events
    WHERE course_id = ? AND status = 'active'
    ORDER BY id DESC
  `).all(courseId);

  res.json({ course: access.course, announcements, events });
});

// GET /courses/:id/resources - list resources for a course's enrolled users
app.get('/courses/:id/resources', requireAuth, (req, res) => {
  const courseId = Number(req.params.id);
  if (!Number.isInteger(courseId) || courseId <= 0) {
    return res.status(400).json({ error: 'Invalid course ID.' });
  }

  const access = canAccessCourse(req.user, courseId);
  if (access.error) {
    return res.status(access.status).json({ error: access.error });
  }

  const resources = db.prepare(`
    SELECT r.id, r.course_id, r.event_id, r.uploaded_by, r.title,
           r.original_name, r.size, r.created_at,
           u.name AS uploader_name, e.title AS event_title
    FROM resources r
    JOIN users u ON u.id = r.uploaded_by
    LEFT JOIN events e ON e.id = r.event_id
    WHERE r.course_id = ?
    ORDER BY r.id DESC
  `).all(courseId);

  res.json({ course: access.course, resources });
});

// Middleware to verify course ID and teacher/CR access before accepting file bytes
function requireCourseUploadAccess(req, res, next) {
  const courseId = Number(req.params.id);
  if (!Number.isInteger(courseId) || courseId <= 0) {
    return res.status(400).json({ error: 'Invalid course ID.' });
  }
  const access = canAccessCourse(req.user, courseId);
  if (access.error) {
    return res.status(access.status).json({ error: access.error });
  }
  req.courseId = courseId;
  req.course = access.course;
  next();
}

// POST /courses/:id/resources - upload a real PDF (<= 10 MB) for a course, teacher or CR only
app.post(
  '/courses/:id/resources',
  requireAuth,
  requireRole('teacher', 'cr'),
  requireCourseUploadAccess,
  (req, res) => {
    resourceUpload.single('file')(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'File is too large. Maximum allowed size is 10 MB.' });
        }
        return res.status(err.statusCode || 400).json({ error: err.message || 'File upload failed.' });
      }

      if (!req.file) {
        return res.status(400).json({ error: 'Please choose a PDF file to upload.' });
      }

      // Check the file's real magic bytes, not just extension or MIME header
      if (!isRealPdfFile(req.file.path)) {
        removeUploadedFile(req.file);
        return res.status(400).json({ error: 'Invalid file content: only real PDF files are allowed.' });
      }

      const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
      if (!title) {
        removeUploadedFile(req.file);
        return res.status(400).json({ error: 'Resource title is required.' });
      }

      let eventId = null;
      if (req.body.event_id !== undefined && req.body.event_id !== null && String(req.body.event_id).trim() !== '') {
        const parsedEventId = Number(req.body.event_id);
        if (!Number.isInteger(parsedEventId) || parsedEventId <= 0) {
          removeUploadedFile(req.file);
          return res.status(400).json({ error: 'Invalid event selection.' });
        }
        const eventRow = db
          .prepare("SELECT id FROM events WHERE id = ? AND course_id = ? AND status = 'active'")
          .get(parsedEventId, req.courseId);
        if (!eventRow) {
          removeUploadedFile(req.file);
          return res.status(400).json({ error: 'Selected event does not belong to this course.' });
        }
        eventId = parsedEventId;
      }

      const info = db
        .prepare(`
          INSERT INTO resources (course_id, event_id, uploaded_by, title, original_name, stored_name, size)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          req.courseId,
          eventId,
          req.user.id,
          title,
          req.file.originalname,
          req.file.filename,
          req.file.size
        );

      const resource = db.prepare('SELECT * FROM resources WHERE id = ?').get(Number(info.lastInsertRowid));
      notifyCourseStudents(
        req.courseId,
        null,
        `New resource: ${resource.title} in ${req.course.code}`
      );
      res.status(201).json({
        resource,
        message: `Uploaded "${resource.title}" (${resource.original_name}).`
      });
    });
  }
);

// GET /resources/:id/file - download a resource for its course's enrolled users
app.get('/resources/:id/file', requireAuth, (req, res) => {
  const resourceId = Number(req.params.id);
  if (!Number.isInteger(resourceId) || resourceId <= 0) {
    return res.status(400).json({ error: 'Invalid resource ID.' });
  }

  const resource = db.prepare('SELECT * FROM resources WHERE id = ?').get(resourceId);
  if (!resource) {
    return res.status(404).json({ error: 'Resource not found.' });
  }

  const access = canAccessCourse(req.user, resource.course_id);
  if (access.error) {
    return res.status(access.status).json({ error: access.error });
  }

  const storedName = path.basename(resource.stored_name);
  if (storedName !== resource.stored_name) {
    return res.status(404).json({ error: 'Resource file not found.' });
  }
  const filePath = path.join(UPLOADS_DIR, storedName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Resource file not found.' });
  }

  return res.download(filePath, resource.original_name, (err) => {
    if (!err || res.headersSent) return;
    if (err.code === 'ENOENT') {
      return res.status(404).json({ error: 'Resource file not found.' });
    }
    return res.status(500).json({ error: 'Could not download resource.' });
  });
});

// DELETE /resources/:id - allow the course teacher or the CR who uploaded it
app.delete('/resources/:id', requireAuth, (req, res) => {
  const resourceId = Number(req.params.id);
  if (!Number.isInteger(resourceId) || resourceId <= 0) {
    return res.status(400).json({ error: 'Invalid resource ID.' });
  }

  const resource = db.prepare(`
    SELECT r.*, c.teacher_id
    FROM resources r
    JOIN courses c ON c.id = r.course_id
    WHERE r.id = ?
  `).get(resourceId);
  if (!resource) {
    return res.status(404).json({ error: 'Resource not found.' });
  }

  const access = canAccessCourse(req.user, resource.course_id);
  if (access.error) {
    return res.status(access.status).json({ error: access.error });
  }
  if (req.user.role === 'cr' && resource.uploaded_by !== req.user.id) {
    return res.status(403).json({ error: 'CRs can delete only resources they uploaded.' });
  }
  if (req.user.role !== 'teacher' && req.user.role !== 'cr') {
    return res.status(403).json({ error: 'Forbidden: you cannot delete resources.' });
  }

  const storedName = path.basename(resource.stored_name);
  if (storedName !== resource.stored_name) {
    return res.status(500).json({ error: 'Resource file path is invalid.' });
  }

  try {
    fs.unlinkSync(path.join(UPLOADS_DIR, storedName));
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('Could not delete resource file:', err);
      return res.status(500).json({ error: 'Could not delete resource file.' });
    }
  }

  db.prepare('DELETE FROM resources WHERE id = ?').run(resourceId);
  return res.json({ ok: true, message: 'Resource deleted.' });
});

// POST /announcements - save announcement, run rule-based parser, return draft + match
app.post('/announcements', requireAuth, requireRole('teacher', 'cr'), (req, res) => {
  const courseId = Number(req.body.course_id || req.body.courseId);
  const rawText = typeof (req.body.raw_text ?? req.body.rawText) === 'string'
    ? (req.body.raw_text ?? req.body.rawText).trim()
    : '';

  if (!Number.isInteger(courseId) || courseId <= 0) {
    return res.status(400).json({ error: 'A valid course_id is required.' });
  }
  if (!rawText) {
    return res.status(400).json({ error: 'Announcement text cannot be empty.' });
  }

  const access = canAccessCourse(req.user, courseId);
  if (access.error) {
    return res.status(access.status).json({ error: access.error });
  }

  const info = db
    .prepare('INSERT INTO announcements (course_id, posted_by, raw_text) VALUES (?, ?, ?)')
    .run(courseId, req.user.id, rawText);

  const announcement = fetchAnnouncementById(Number(info.lastInsertRowid));
  const parsed = parseAnnouncement(rawText, { courseId });

  res.status(201).json({
    announcement,
    draft: {
      type: parsed.type,
      title: parsed.title,
      date: parsed.date,
      time: parsed.time,
      syllabus: parsed.syllabus,
      links: parsed.links,
      isUpdate: parsed.isUpdate,
      isCancel: parsed.isCancel,
      isLinkOnly: parsed.isLinkOnly,
      action: parsed.action
    },
    matchedEvent: parsed.matchedEvent || null
  });
});

// PUT /announcements/:id - preview re-parsed changes or confirm edit to announcement + linked event
app.put('/announcements/:id', requireAuth, requireRole('teacher', 'cr'), (req, res) => {
  const announcementId = Number(req.params.id);
  if (!Number.isInteger(announcementId) || announcementId <= 0) {
    return res.status(400).json({ error: 'Invalid announcement ID.' });
  }

  const existing = fetchAnnouncementById(announcementId);
  if (!existing || existing.is_deleted) {
    return res.status(404).json({ error: 'Announcement not found.' });
  }

  const access = canAccessCourse(req.user, existing.course_id);
  if (access.error) {
    return res.status(access.status).json({ error: access.error });
  }

  const rawText = typeof (req.body.raw_text ?? req.body.rawText) === 'string'
    ? (req.body.raw_text ?? req.body.rawText).trim()
    : '';
  if (!rawText) {
    return res.status(400).json({ error: 'Announcement text cannot be empty.' });
  }

  const parsed = parseAnnouncement(rawText, { courseId: existing.course_id });
  const linkedEvent = db
    .prepare("SELECT * FROM events WHERE announcement_id = ? AND status = 'active'")
    .get(announcementId) || null;
  const matchedEvent = linkedEvent || parsed.matchedEvent || null;

  const draft = {
    type: parsed.type,
    title: parsed.title,
    date: parsed.date,
    time: parsed.time,
    syllabus: parsed.syllabus,
    links: parsed.links,
    isUpdate: Boolean(linkedEvent) || parsed.isUpdate,
    isCancel: parsed.isCancel,
    isLinkOnly: parsed.isLinkOnly,
    action: linkedEvent ? 'update' : parsed.action
  };

  // Preview mode: return re-parsed draft and linked/matched event for review card
  if (req.body.preview === true) {
    return res.json({
      announcement: existing,
      draft,
      linkedEvent,
      matchedEvent
    });
  }

  // Confirm mode: validate event fields upfront if updating a linked event
  let nextEventVals = null;
  if (linkedEvent) {
    const incoming = req.body.event && typeof req.body.event === 'object' ? req.body.event : null;
    nextEventVals = {
      type: incoming
        ? (typeof incoming.type === 'string' && incoming.type.trim() ? incoming.type.trim() : linkedEvent.type)
        : (parsed.type || linkedEvent.type),
      title: incoming
        ? (typeof incoming.title === 'string' ? incoming.title.trim() : '')
        : (parsed.title || linkedEvent.title),
      date: incoming
        ? (typeof incoming.date === 'string' ? incoming.date.trim() : '')
        : (parsed.date || linkedEvent.date),
      time: incoming
        ? (typeof incoming.time === 'string' ? incoming.time.trim() : '')
        : (parsed.time || linkedEvent.time),
      syllabus: incoming
        ? (typeof incoming.syllabus === 'string' ? incoming.syllabus.trim() : '')
        : (parsed.syllabus || linkedEvent.syllabus),
      links: incoming
        ? (typeof incoming.links === 'string' ? incoming.links.trim() : '')
        : (parsed.links ? mergeLinks(linkedEvent.links, parsed.links) : linkedEvent.links)
    };

    if (!nextEventVals.title || !nextEventVals.date) {
      return res.status(400).json({ error: 'Title and date are required for the linked event.' });
    }
  }

  db.prepare(`
    UPDATE announcements
    SET raw_text = ?, edited_by = ?, edited_at = datetime('now')
    WHERE id = ?
  `).run(rawText, req.user.id, announcementId);

  // Notify course teacher only when edited by CR
  if (req.user.role === 'cr') {
    db.prepare(`
      INSERT INTO notifications (user_id, event_id, course_id, message, is_read)
      VALUES (?, ?, ?, ?, 0)
    `).run(
      access.course.teacher_id,
      linkedEvent ? linkedEvent.id : null,
      access.course.id,
      `${req.user.name} edited an announcement in ${access.course.code}`
    );
  }

  let updatedEvent = null;
  if (linkedEvent && nextEventVals) {
    const changes = buildEventChanges(linkedEvent, nextEventVals);
    if (changes.length > 0) {
      db.prepare(`
        UPDATE events
        SET type = ?, title = ?, date = ?, time = ?, syllabus = ?, links = ?
        WHERE id = ?
      `).run(
        nextEventVals.type,
        nextEventVals.title,
        nextEventVals.date,
        nextEventVals.time,
        nextEventVals.syllabus,
        nextEventVals.links,
        linkedEvent.id
      );

      updatedEvent = db.prepare('SELECT * FROM events WHERE id = ?').get(linkedEvent.id);
      notifyCourseStudents(
        access.course.id,
        linkedEvent.id,
        `${access.course.code}: ${updatedEvent.title} updated — ${changes.join('; ')}.`
      );
    } else {
      updatedEvent = linkedEvent;
    }
  }

  const updatedAnnouncement = fetchAnnouncementById(announcementId);
  res.json({
    announcement: updatedAnnouncement,
    event: updatedEvent,
    draft,
    linkedEvent,
    message: updatedEvent
      ? `Announcement and linked event "${updatedEvent.title}" updated.`
      : 'Announcement updated.'
  });
});

// DELETE /announcements/:id - teacher-only soft delete + cancel linked event and remove from boards
app.delete('/announcements/:id', requireAuth, requireRole('teacher'), (req, res) => {
  const announcementId = Number(req.params.id);
  if (!Number.isInteger(announcementId) || announcementId <= 0) {
    return res.status(400).json({ error: 'Invalid announcement ID.' });
  }

  const existing = fetchAnnouncementById(announcementId);
  if (!existing || existing.is_deleted) {
    return res.status(404).json({ error: 'Announcement not found.' });
  }

  const access = canAccessCourse(req.user, existing.course_id);
  if (access.error) {
    return res.status(access.status).json({ error: access.error });
  }

  db.prepare('UPDATE announcements SET is_deleted = 1 WHERE id = ?').run(announcementId);

  const createdEvents = db
    .prepare('SELECT * FROM events WHERE announcement_id = ?')
    .all(announcementId);

  for (const ev of createdEvents) {
    db.prepare("UPDATE events SET status = 'cancelled' WHERE id = ?").run(ev.id);
    db.prepare('DELETE FROM student_events WHERE event_id = ?').run(ev.id);
    notifyCourseStudents(
      existing.course_id,
      ev.id,
      `${access.course.code}: ${ev.title} (${ev.date}) has been cancelled.`
    );
  }

  res.json({
    ok: true,
    id: announcementId,
    cancelledEventIds: createdEvents.map((e) => e.id)
  });
});

/**
 * Return all student and CR user IDs enrolled in the given course.
 */
function getEnrolledStudentIds(courseId) {
  return db
    .prepare(`
      SELECT u.id
      FROM users u
      JOIN enrollments e ON e.user_id = u.id
      WHERE e.course_id = ? AND u.role IN ('student', 'cr')
    `)
    .all(courseId)
    .map((r) => r.id);
}

/**
 * Create a notification row for every enrolled student and CR in the course.
 */
function notifyCourseStudents(courseId, eventId, message) {
  const studentIds = getEnrolledStudentIds(courseId);
  const insertNotif = db.prepare(
    'INSERT INTO notifications (user_id, event_id, course_id, message, is_read) VALUES (?, ?, ?, ?, 0)'
  );
  for (const studentId of studentIds) {
    insertNotif.run(studentId, eventId, courseId, message);
  }
}

/**
 * Describe field-level differences between an existing event and proposed values.
 */
function buildEventChanges(existing, nextVals) {
  const changes = [];
  if (nextVals.title !== existing.title) {
    changes.push(`title changed from ${existing.title} to ${nextVals.title}`);
  }
  if (nextVals.date !== existing.date) {
    changes.push(`date changed from ${existing.date} to ${nextVals.date}`);
  }
  if (nextVals.time !== existing.time) {
    changes.push(`time changed from ${existing.time || 'unscheduled'} to ${nextVals.time || 'unscheduled'}`);
  }
  if (nextVals.syllabus !== existing.syllabus) {
    changes.push('syllabus updated');
  }
  if (nextVals.links !== existing.links) {
    changes.push(`link updated (${nextVals.links || 'none'})`);
  }
  return changes;
}

/**
 * Merge comma-separated links without duplicating URLs.
 */
function mergeLinks(existingLinks, incomingLinks) {
  const items = [];
  for (const src of [existingLinks, incomingLinks]) {
    if (!src) continue;
    for (const part of String(src).split(',')) {
      const trimmed = part.trim();
      if (trimmed && !items.includes(trimmed)) {
        items.push(trimmed);
      }
    }
  }
  return items.join(', ');
}

// POST /events - publish a reviewed event, create student_events and notifications
app.post('/events', requireAuth, requireRole('teacher', 'cr'), (req, res) => {
  const courseId = Number(req.body.course_id || req.body.courseId);
  const announcementId = req.body.announcement_id ? Number(req.body.announcement_id) : null;
  const type = typeof req.body.type === 'string' && req.body.type.trim() ? req.body.type.trim() : 'Resource';
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const date = typeof req.body.date === 'string' ? req.body.date.trim() : '';
  const time = typeof req.body.time === 'string' ? req.body.time.trim() : '';
  const syllabus = typeof req.body.syllabus === 'string' ? req.body.syllabus.trim() : '';
  const links = typeof req.body.links === 'string' ? req.body.links.trim() : '';

  if (!Number.isInteger(courseId) || courseId <= 0) {
    return res.status(400).json({ error: 'A valid course_id is required.' });
  }
  if (!title || !date) {
    return res.status(400).json({ error: 'Title and date are required.' });
  }

  const access = canAccessCourse(req.user, courseId);
  if (access.error) {
    return res.status(access.status).json({ error: access.error });
  }

  // If this is a link-only Resource post matching an existing event chapter, attach link instead of creating duplicate
  if (type === 'Resource' && links) {
    const chapterMatch = (syllabus || title).match(/\bchapter\s+(\d+)\b/i);
    if (chapterMatch) {
      const chapterRegex = new RegExp(`\\bchapter\\b[^.]*\\b${chapterMatch[1]}\\b`, 'i');
      const existingEvents = db
        .prepare("SELECT * FROM events WHERE course_id = ? AND status = 'active'")
        .all(courseId);
      const target = existingEvents.find((ev) => ev.syllabus && chapterRegex.test(ev.syllabus));
      if (target) {
        const mergedLinks = mergeLinks(target.links, links);
        db.prepare('UPDATE events SET links = ? WHERE id = ?').run(mergedLinks, target.id);
        const updated = db.prepare('SELECT * FROM events WHERE id = ?').get(target.id);
        notifyCourseStudents(
          courseId,
          target.id,
          `${access.course.code}: Resource link added to ${target.title} (${links}).`
        );
        return res.json({
          event: updated,
          message: `Link attached to ${target.title} and students notified.`
        });
      }
    }
  }

  const info = db
    .prepare(`
      INSERT INTO events (course_id, announcement_id, type, title, date, time, syllabus, links, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')
    `)
    .run(courseId, announcementId, type, title, date, time, syllabus, links);

  const eventId = Number(info.lastInsertRowid);
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);

  const studentIds = getEnrolledStudentIds(courseId);
  const insertStudentEvent = db.prepare(
    "INSERT OR IGNORE INTO student_events (user_id, event_id, status) VALUES (?, ?, 'upcoming')"
  );
  for (const studentId of studentIds) {
    insertStudentEvent.run(studentId, eventId);
  }

  const timePart = time ? ` at ${time}` : '';
  notifyCourseStudents(
    courseId,
    eventId,
    `${access.course.code}: New ${type} "${title}" scheduled for ${date}${timePart}.`
  );

  res.status(201).json({
    event,
    message: `Published "${title}" to all enrolled students.`
  });
});

// PUT /events/:id - update an existing event and notify enrolled students of what changed
app.put('/events/:id', requireAuth, requireRole('teacher', 'cr'), (req, res) => {
  const eventId = Number(req.params.id);
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return res.status(400).json({ error: 'Invalid event ID.' });
  }

  const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
  if (!existing) {
    return res.status(404).json({ error: 'Event not found.' });
  }

  const access = canAccessCourse(req.user, existing.course_id);
  if (access.error) {
    return res.status(access.status).json({ error: access.error });
  }

  const type = typeof req.body.type === 'string' && req.body.type.trim() ? req.body.type.trim() : existing.type;
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : existing.title;
  const date = typeof req.body.date === 'string' ? req.body.date.trim() : existing.date;
  const time = typeof req.body.time === 'string' ? req.body.time.trim() : existing.time;
  const syllabus = typeof req.body.syllabus === 'string' ? req.body.syllabus.trim() : existing.syllabus;
  const links = typeof req.body.links === 'string' ? mergeLinks(existing.links, req.body.links.trim()) : existing.links;

  if (!title || !date) {
    return res.status(400).json({ error: 'Title and date are required.' });
  }

  const changes = buildEventChanges(existing, { type, title, date, time, syllabus, links });

  db.prepare(`
    UPDATE events
    SET type = ?, title = ?, date = ?, time = ?, syllabus = ?, links = ?
    WHERE id = ?
  `).run(type, title, date, time, syllabus, links, eventId);

  const updated = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
  const summary = changes.length > 0 ? changes.join('; ') : 'details updated';
  notifyCourseStudents(
    existing.course_id,
    eventId,
    `${access.course.code}: ${updated.title} updated — ${summary}.`
  );

  res.json({
    event: updated,
    message: `Updated "${updated.title}" and notified students.`
  });
});

// DELETE /events/:id - mark event cancelled and notify enrolled students
app.delete('/events/:id', requireAuth, requireRole('teacher', 'cr'), (req, res) => {
  const eventId = Number(req.params.id);
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return res.status(400).json({ error: 'Invalid event ID.' });
  }

  const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
  if (!existing) {
    return res.status(404).json({ error: 'Event not found.' });
  }

  const access = canAccessCourse(req.user, existing.course_id);
  if (access.error) {
    return res.status(access.status).json({ error: access.error });
  }

  db.prepare("UPDATE events SET status = 'cancelled' WHERE id = ?").run(eventId);
  const cancelled = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);

  notifyCourseStudents(
    existing.course_id,
    eventId,
    `${access.course.code}: ${existing.title} (${existing.date}) has been cancelled.`
  );

  res.json({
    event: cancelled,
    message: `Cancelled "${existing.title}" and notified students.`
  });
});

// GET /events - student's events with per-student Kanban board status
app.get('/events', requireAuth, requireRole('student', 'cr'), (req, res) => {
  const events = db.prepare(`
    SELECT e.id, e.course_id, e.announcement_id, e.type, e.title, e.date, e.time,
           e.syllabus, e.links, e.status AS event_status,
           se.status AS board_status,
           c.code AS course_code, c.name AS course_name
    FROM student_events se
    JOIN events e ON e.id = se.event_id
    JOIN courses c ON c.id = e.course_id
    WHERE se.user_id = ?
    ORDER BY e.id DESC
  `).all(req.user.id);

  const resourcesByEvent = new Map();
  if (events.length > 0) {
    const placeholders = events.map(() => '?').join(', ');
    const resources = db.prepare(`
      SELECT id, event_id, title, original_name, size
      FROM resources
      WHERE event_id IN (${placeholders})
      ORDER BY id
    `).all(...events.map((event) => event.id));
    for (const resource of resources) {
      if (!resourcesByEvent.has(resource.event_id)) {
        resourcesByEvent.set(resource.event_id, []);
      }
      resourcesByEvent.get(resource.event_id).push(resource);
    }
  }

  res.json({
    events: events.map((event) => ({
      ...event,
      resources: resourcesByEvent.get(event.id) || []
    }))
  });
});

// PUT /student-events/:id - move a card between upcoming, preparing, and done
app.put('/student-events/:id', requireAuth, requireRole('student', 'cr'), (req, res) => {
  const eventId = Number(req.params.id);
  const status = typeof req.body.status === 'string' ? req.body.status.trim() : '';

  if (!Number.isInteger(eventId) || eventId <= 0) {
    return res.status(400).json({ error: 'Invalid event ID.' });
  }
  if (!['upcoming', 'preparing', 'done'].includes(status)) {
    return res.status(400).json({ error: 'Status must be upcoming, preparing, or done.' });
  }

  const existing = db
    .prepare('SELECT * FROM student_events WHERE user_id = ? AND event_id = ?')
    .get(req.user.id, eventId);
  if (!existing) {
    return res.status(404).json({ error: 'Student event not found.' });
  }

  db.prepare('UPDATE student_events SET status = ? WHERE user_id = ? AND event_id = ?')
    .run(status, req.user.id, eventId);

  res.json({ user_id: req.user.id, event_id: eventId, status });
});

// GET /notifications - list notifications and unread count for logged-in user
app.get('/notifications', requireAuth, (req, res) => {
  const notifications = db.prepare(`
    SELECT n.id, n.user_id, n.event_id, n.message, n.is_read, n.created_at,
           e.title AS event_title, e.status AS event_status,
           COALESCE(n.course_id, e.course_id) AS course_id
    FROM notifications n
    LEFT JOIN events e ON e.id = n.event_id
    WHERE n.user_id = ?
    ORDER BY n.id DESC
  `).all(req.user.id);

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;
  res.json({ notifications, unreadCount });
});

// PUT /notifications/:id - mark a single notification as read
app.put('/notifications/:id', requireAuth, (req, res) => {
  const notifId = Number(req.params.id);
  if (!Number.isInteger(notifId) || notifId <= 0) {
    return res.status(400).json({ error: 'Invalid notification ID.' });
  }

  const existing = db
    .prepare('SELECT * FROM notifications WHERE id = ? AND user_id = ?')
    .get(notifId, req.user.id);
  if (!existing) {
    return res.status(404).json({ error: 'Notification not found.' });
  }

  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
    .run(notifId, req.user.id);

  const updated = db.prepare('SELECT * FROM notifications WHERE id = ?').get(notifId);
  const unreadRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(req.user.id);

  res.json({ notification: updated, unreadCount: unreadRow.cnt });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Classin server running at http://localhost:${PORT}`);
  });
}

module.exports = { app, sessions };
