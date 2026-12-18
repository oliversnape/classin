const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { db, initSchema } = require('./db');

/**
 * Remove uploaded files from uploads/ while keeping the .gitkeep placeholder.
 */
function clearUploadsFolder() {
  const uploadsDir = path.join(__dirname, 'uploads');
  if (!fs.existsSync(uploadsDir)) return;

  for (const entry of fs.readdirSync(uploadsDir)) {
    if (entry === '.gitkeep') continue;
    const fullPath = path.join(uploadsDir, entry);
    if (fs.statSync(fullPath).isFile()) {
      fs.unlinkSync(fullPath);
    }
  }
}

/**
 * Reset all tables and insert demo accounts, courses, and enrollments.
 */
function seed() {
  initSchema();

  // Clear tables in reverse foreign-key dependency order
  db.exec(`
    DELETE FROM resources;
    DELETE FROM notifications;
    DELETE FROM student_events;
    DELETE FROM events;
    DELETE FROM announcements;
    DELETE FROM enrollments;
    DELETE FROM courses;
    DELETE FROM users;
    DELETE FROM sqlite_sequence;
  `);

  clearUploadsFolder();

  const demoUsers = [
    { name: 'Dr. Rahman', email: 'teacher@classin.demo', role: 'teacher', password: 'teacher123' },
    { name: 'Nadia Karim', email: 'cr@classin.demo', role: 'cr', password: 'cr123' },
    { name: 'Arafat Hasan', email: 'arafat@classin.demo', role: 'student', password: 'student123' },
    { name: 'Maya Chowdhury', email: 'maya@classin.demo', role: 'student', password: 'student123' },
    { name: 'Tariq Ahmed', email: 'tariq@classin.demo', role: 'student', password: 'student123' }
  ];

  const insertUser = db.prepare(
    'INSERT INTO users (name, email, role, password_hash) VALUES (?, ?, ?, ?)'
  );

  const insertedUsers = [];
  for (const u of demoUsers) {
    const hash = bcrypt.hashSync(u.password, 10);
    const info = insertUser.run(u.name, u.email, u.role, hash);
    insertedUsers.push({ id: Number(info.lastInsertRowid), ...u });
  }

  const teacher = insertedUsers.find((u) => u.role === 'teacher');

  const insertCourse = db.prepare(
    'INSERT INTO courses (code, name, teacher_id) VALUES (?, ?, ?)'
  );

  const c1 = insertCourse.run('CSE-301', 'Web Engineering', teacher.id);
  const c2 = insertCourse.run('CSE-305', 'Database Systems', teacher.id);
  const courseIds = [Number(c1.lastInsertRowid), Number(c2.lastInsertRowid)];

  const insertEnrollment = db.prepare(
    'INSERT INTO enrollments (user_id, course_id) VALUES (?, ?)'
  );

  for (const u of insertedUsers) {
    for (const courseId of courseIds) {
      insertEnrollment.run(u.id, courseId);
    }
  }

  console.log('Seed completed: 5 users, 2 courses, 10 enrollments.');
}

if (require.main === module) {
  seed();
}

module.exports = { seed };
