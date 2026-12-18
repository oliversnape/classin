# Classin

Classin turns a teacher's or class representative's (CR) pasted class announcement into a dated event on every enrolled student's Kanban dashboard, with live in-app notifications.

## Setup Steps

1. Install dependencies:
   ```bash
   npm install
   ```
2. Seed (or reset) the SQLite database (`classin.db`):
   ```bash
   npm run reset
   ```
3. Start the Express server:
   ```bash
   npm start
   ```
4. Open [http://localhost:3000](http://localhost:3000) in your browser.

> **Windows PowerShell note:** If `npm` is blocked by execution policy (`npm.ps1 cannot be loaded`), run `npm.cmd install`, `npm.cmd run reset`, and `npm.cmd start`.

## Demo Accounts

All five accounts are enrolled in both demo courses (`CSE-301: Web Engineering` and `CSE-305: Database Systems`).

| Role | Name | Email | Password | Landing Page |
| :--- | :--- | :--- | :--- | :--- |
| Teacher | Dr. Rahman | `teacher@classin.demo` | `teacher123` | Courses (`/courses.html`) |
| CR | Nadia Karim | `cr@classin.demo` | `cr123` | Courses (`/courses.html`) |
| Student | Arafat Hasan | `arafat@classin.demo` | `student123` | Dashboard (`/dashboard.html`) |
| Student | Maya Chowdhury | `maya@classin.demo` | `student123` | Dashboard (`/dashboard.html`) |
| Student | Tariq Ahmed | `tariq@classin.demo` | `student123` | Dashboard (`/dashboard.html`) |

## File-by-File Explanation

- [`db.js`](db.js) — Opens `classin.db` using Node's built-in SQLite (`node:sqlite`), enables foreign keys, and creates all eight tables (`users`, `courses`, `enrollments`, `announcements`, `events`, `student_events`, `notifications`, `resources`).
- [`seed.js`](seed.js) — Clears all eight tables and inserts the 5 demo users (with `bcryptjs` hashed passwords), 2 courses, and 10 enrollments. It also removes uploaded files when resetting. Used by both `npm run seed` and `npm run reset`.
- [`parser.js`](parser.js) — Rule-based JavaScript announcement parser (`parseAnnouncement`). Extracts `type`, `title`, `date` (resolving next-occurrence year), `time` (including `"same time"`), `syllabus`, `links`, and update/cancel flags, and matches existing active events in the same course by title or syllabus chapter.
- [`test-parser.js`](test-parser.js) — Standalone verification script that runs the five scripted demo announcements through `parser.js` and prints `PASS` or `FAIL`.
- [`server.js`](server.js) — Express REST API and page-protection middleware. Manages session tokens (`Map` + `HttpOnly` cookie), role-based authorization (`requireAuth`, `requireRole`), and the REST routes (`POST /login`, `POST /logout`, `GET /me`, `GET /courses`, `GET /courses/:id/announcements`, `GET /courses/:id/resources`, `POST /courses/:id/resources`, `GET /resources/:id/file`, `DELETE /resources/:id`, `POST /announcements`, `POST /events`, `PUT /events/:id`, `DELETE /events/:id`, `GET /events`, `PUT /student-events/:id`, `GET /notifications`, `PUT /notifications/:id`). Resource uploads accept PDF files up to 10 MB and are stored under `uploads/`; uploaded files are Git-ignored and are not pushed to GitHub. The course teacher can delete any resource in the course, while a CR can delete only their own uploads. Enrolled students can list and download resources, and upload notifications link to the course channel.
- [`public/index.html`](public/index.html) & [`public/js/login.js`](public/js/login.js) — Login page with client-side validation and one-click demo account buttons.
- [`public/js/auth.js`](public/js/auth.js) — Shared Fetch API wrapper (`apiFetch`), top bar renderer (user pill + role tag + notification bell + Log out button), and 5-second notification polling.
- [`public/courses.html`](public/courses.html) & [`public/js/courses.js`](public/js/courses.js) — Displays courses taught (Teacher) or enrolled in (CR and Student).
- [`public/channel.html`](public/channel.html) & [`public/js/channel.js`](public/js/channel.js) — Displays the course announcement feed and downloadable resources, hides teacher/CR controls from students, supports uploading PDF resources with an optional event association and role-based resource deletion with confirmation, and renders the editable Review Card (`Publish`, `Update this event`, or `Cancel this event`) with required `title` and `date` validation.
- [`public/dashboard.html`](public/dashboard.html) & [`public/js/dashboard.js`](public/js/dashboard.js) — Student Kanban board (`Upcoming`, `Preparing`, `Done`) supporting drag-and-drop on desktop and tap buttons on mobile, plus cancelled-event badges and downloads for resources linked to an event.
- [`public/notifications.html`](public/notifications.html) & [`public/js/notifications.js`](public/js/notifications.js) — Lists event and resource alerts with unread highlights, `Mark as read` buttons, and links to the related course channel.
- [`public/css/style.css`](public/css/style.css) — Responsive stylesheet supporting desktop and 375px mobile layouts.

## Demo Script (Full Rehearsal)

Start fresh before presenting:
```bash
npm run reset
npm start
```

1. **Post 1 — Teacher (`teacher@classin.demo` / `teacher123`)**
   - Open **CSE-301: Web Engineering** and paste:
     `CT-2 will be held on Sunday, 27 Dec at 10:00 AM. Syllabus: Chapter 4 and 5.`
   - Click **Extract & Review**, inspect the review card (`CT`, `CT-2`, `27 Dec 2026`, `10:00 AM`, `Chapter 4 and 5`), and click **Publish**.
2. **Post 2 — Teacher (`teacher@classin.demo`)**
   - In the same channel, paste:
     `Slides for Chapter 4: https://example.com/ch4-slides`
   - Click **Extract & Review**. The review card matches `CT-2` by chapter (`Chapter 4`). Click **Update this event** to attach the link.
3. **Post 3 — CR (`cr@classin.demo` / `cr123`)**
   - Log out, log in as **Nadia Karim (CR)**, open **CSE-301**, and paste:
     `Assignment 1 due Thursday, 31 Dec, 11:59 PM. Submit on Teams.`
   - Click **Extract & Review**, optionally add `Submit on Teams` in Syllabus / Notes, and click **Publish**.
4. **Student Dashboard Check — Student (`arafat@classin.demo` / `student123`)**
   - Log out and log in as **Arafat Hasan (Student)**.
   - Show the notification bell unread badge and **Upcoming** cards (`CT-2` with the slides link, and `Assignment 1`).
   - Move `CT-2` to **Preparing** (drag on desktop or tap **Move to Preparing** on phone) and reload to show it persists for Arafat while other students stay in **Upcoming**.
5. **Post 4 — Teacher (`teacher@classin.demo`)**
   - Log back in as Teacher, open **CSE-301**, and paste:
     `CT-2 is shifted to Tuesday, 29 Dec, same time.`
   - Click **Extract & Review**, confirm the card says **Update this event** with `29 Dec 2026` and `10:00 AM`, and click **Update this event**.
6. **Post 5 (Cancel Path) — Teacher (`teacher@classin.demo`)**
   - In **CSE-301**, paste:
     `Assignment 1 is cancelled.`
   - Click **Extract & Review**, confirm it matches `Assignment 1`, and click **Cancel this event**.
7. **Student Verification — Student (`arafat@classin.demo`)**
   - Log in as Arafat: verify `CT-2` shows `29 Dec 2026 at 10:00 AM`, `Assignment 1` shows as **Cancelled**, open **Alerts**, and click **Mark as read** to see the unread badge drop.
