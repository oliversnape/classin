# Classin

Classin turns a teacher's or class representative's (CR) pasted class announcement into a dated event on every enrolled student's Kanban dashboard, with in-app notifications.

## Setup Steps

1. Install dependencies:
   ```bash
   npm install
   ```
2. Seed the SQLite database (`classin.db`):
   ```bash
   npm run seed
   ```
3. Start the Express server:
   ```bash
   npm start
   ```
4. Open [http://localhost:3000](http://localhost:3000) in your browser.

## Demo Accounts

All users are enrolled in both demo courses (`CSE-301: Web Engineering` and `CSE-305: Database Systems`).

| Role | Name | Email | Password |
| :--- | :--- | :--- | :--- |
| Teacher | Dr. Rahman | `teacher@classin.demo` | `teacher123` |
| CR | Nadia Karim | `cr@classin.demo` | `cr123` |
| Student | Arafat Hasan | `arafat@classin.demo` | `student123` |
| Student | Maya Chowdhury | `maya@classin.demo` | `student123` |
| Student | Tariq Ahmed | `tariq@classin.demo` | `student123` |
