# Mentorship — what it is and how to run it

Mentorship here is **plumbing, not a service**. You add real mentors; a student reads one
mentor's profile and sends a short message; you read it and answer. That is all.

What it deliberately does not do: take payment, schedule anything, chat, or video. Whatever
happens after you accept a request (a call, a WhatsApp, an email) happens off the platform and
is yours to arrange. The app never says a session is booked, because nothing books one.

What it does send: an in-app notification plus a push (existing `notify()` path) —

- to **every admin** when a student sends a request ("New mentor request"), names only;
- to **the student** when you change a request to accepted, declined or completed.

It sends **no email**. Do not tell students "we'll email you" anywhere. If you want to reach
a student off-platform, the request list gives you their email (admin only), and you can put
a line for them in `message_to_student` when you answer (see step 4).

Notifications use type `system` with `{ "mentor_request_id": "..." }` in `metadata`, because
`notifications.type` is an ENUM and production cannot take a new value without a migration.

## 0. One-time: create the tables

Production runs `DB_SYNC=none`. Run `docs/migrations/2026-10-mentorship.sql` against the
database first (it is additive and re-runnable), then deploy. It also needs the `app_settings`
table from the contests migration.

## 1. Get an admin token

```bash
API=https://<your-backend>/api
TOKEN=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"<admin email>","password":"<admin password>"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).tokens.access')
```

The token lasts `JWT_EXPIRES_IN` (1h by default); log in again when it expires.

## 2. Add the first mentor (while the flag is still off)

Only add people who have agreed to be listed. `experience` is free text **you** are
responsible for — the platform does not verify it. `exams` are ids from `exam_categories`
(`jee`, `neet`, `upsc`, ...); an unknown id is rejected. `photo_url`, if given, must be https.

```bash
curl -s -X POST $API/admin/mentors -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{
  "name": "Their real name",
  "headline": "One line, e.g. what they can help with",
  "bio": "A few sentences, in their words.",
  "exams": ["jee"],
  "languages": ["English", "Hindi"],
  "experience": "What you have confirmed with them"
}'
```

Edit or hide a mentor (partial update; send only what changes):

```bash
curl -s $API/admin/mentors -H "Authorization: Bearer $TOKEN"          # all mentors, incl. hidden, with ids
curl -s -X PUT $API/admin/mentors/<mentor id> -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"is_active": false}'        # hides them from students
```

Fields: `name`, `headline` (160), `bio` (3000), `exams`, `languages`, `experience` (200),
`photo_url`, `is_active`.

Or in SQL, if you prefer (`id` is any UUID):

```sql
INSERT INTO mentors (id, name, headline, bio, exams, languages, experience, is_active)
VALUES (UUID(), 'Their real name', 'One line', 'A few sentences', JSON_ARRAY('jee'), JSON_ARRAY('English','Hindi'), 'What you confirmed', 1);
```

## 3. Turn it on (and off)

```sql
INSERT INTO app_settings (`key`, `value`) VALUES ('mentorship_enabled', 'true')
  ON DUPLICATE KEY UPDATE `value` = 'true';
-- off again:
UPDATE app_settings SET `value` = 'false' WHERE `key` = 'mentorship_enabled';
```

It takes effect within a minute, no redeploy. A missing row, or a database that cannot be
read, means **off**. While off: `GET /api/mentors` returns `{ "mentors": [] }`, request
endpoints answer 403, `/api/user/dashboard` carries `mentorship_enabled: false` and the app
hides the Mentors entry points. The admin endpoints keep working.

The student empty state says "Mentors are being onboarded — we'll tell you when sessions
open." The way you keep that promise is one broadcast when you switch it on:

```bash
curl -s -X POST $API/admin/notifications/broadcast -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"title":"Mentors are open","body":"You can now send a request to a mentor from Home."}'
```

(That goes to every user; the broadcast endpoint takes an optional `user_filter.plan`.)

## 4. Handle requests

```bash
curl -s "$API/admin/mentor-requests?status=pending" -H "Authorization: Bearer $TOKEN"
```

Each row has `student` (`name`, `email`), `mentor`, the student's `message`, `status` and
your private `admin_note`. Answer one:

```bash
curl -s -X PUT $API/admin/mentor-requests/<request id> -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{
  "status": "accepted",
  "admin_note": "private, never shown to the student",
  "message_to_student": "Optional, max 300 chars. Added to the notification, e.g. \"Check your email on Saturday.\""
}'
```

`status` is one of `pending`, `accepted`, `declined`, `completed`. The student is notified
when the status **changes** to anything but `pending`; the response says `"notified": true`.
`admin_note` is stored for you only and never returned to students. Setting a request
back to `pending` re-opens that student's slot with that mentor.

Or in SQL (no notification is sent this way — use the API when the student should hear):

```sql
SELECT r.id, r.status, r.message, u.name, u.email, m.name AS mentor
FROM mentor_requests r JOIN users u ON u.id = r.user_id JOIN mentors m ON m.id = r.mentor_id
WHERE r.status = 'pending' ORDER BY r.created_at;
```

## Limits (so nobody can flood a mentor)

- One `pending` request per student per mentor, enforced by a unique index on
  `mentor_requests.pending_key` (the slot frees when you answer).
- At most 3 `pending` requests per student across all mentors. This one is checked in code,
  not by an index, so two simultaneous requests to *different* mentors could in principle
  slip a fourth through.
- Message: 10 to 500 characters after trimming.
- Students see only active mentors, and only: name, headline, bio, exams, languages,
  experience, photo. Never `is_active`, never request counts, never other students.
