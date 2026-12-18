const path = require('path');
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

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

// Basic role-checked endpoint stubs for Chunk 1 verification (expanded in Chunks 2 & 3)
app.get('/courses', requireAuth, (req, res) => {
  let courses;
  if (req.user.role === 'teacher') {
    courses = db.prepare('SELECT id, code, name, teacher_id FROM courses WHERE teacher_id = ? ORDER BY id').all(req.user.id);
  } else {
    courses = db.prepare(`
      SELECT c.id, c.code, c.name, c.teacher_id
      FROM courses c
      JOIN enrollments e ON e.course_id = c.id
      WHERE e.user_id = ?
      ORDER BY c.id
    `).all(req.user.id);
  }
  res.json({ courses });
});

app.get('/events', requireAuth, requireRole('student', 'cr'), (req, res) => {
  res.json({ events: [] });
});

app.post('/announcements', requireAuth, requireRole('teacher', 'cr'), (req, res) => {
  res.status(501).json({ error: 'Announcement posting is implemented in Chunk 2.' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Classin server running at http://localhost:${PORT}`);
  });
}

module.exports = { app, sessions };
