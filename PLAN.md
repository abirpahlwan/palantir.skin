# Plan: optional registration with a stored name

Status: **planned, not implemented**. Current build uses anonymous device-ID guest sessions only.

## Goal

Let people optionally give their guest session a name so results feel personal, without making registration a gate. Every feature must keep working exactly as it does for a guest who never registers.

## Current state

- `guest_sessions` in D1 is keyed by `device_id` (UUID in localStorage, sent as `X-Device-Id`).
- `scans`, `ad_unlocks` and `usage_date` are owned by the Worker.
- The browser calls `/api/session`, `/api/scan`, `/api/ad-unlock`.

## Design decisions

1. **Registration is naming a guest session, not creating credentials.** Phase 1 has no email, password or OTP. A name is attached to the existing device row.
2. **Guest first, upgrade later.** No screen can require a name. The prompt is skippable and dismissible.
3. **One device = one guest row.** Registering does not reset the daily scan counter.
4. **The name is private.** It is shown only to that device; it is never displayed to other users or used in rankings.

## Data model

Add a separate table rather than widening the usage table, so the usage counters stay simple and a future real account can be linked later:

```sql
-- d1/002-registration.sql
create table if not exists users (
  device_id text primary key references guest_sessions(device_id) on delete cascade,
  name text not null,
  created_at text not null default (datetime('now')),
  updated_at text not null default (datetime('now'))
);
```

Rules for `name`:
- Trim whitespace, require 1–60 characters.
- Reject control characters; allow letters, numbers, spaces, `-`, `'`, `.` and Unicode letters.
- Store as plain text; escape on display. Never inject it into HTML.

## API additions

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/profile` | GET | `{ registered: boolean, name: string \| null }` |
| `/api/register` | POST | `{ name }` — create or replace the name for this device |
| `/api/profile` | DELETE | Remove the name, keep the guest usage row |

All endpoints use the same device identity as the existing API and return the same `{ error }` JSON shape on failure.

## UX flow

1. On the result screen, add a low-emphasis link: **"Add my name (optional)"**.
2. Tapping it opens a small modal: name input, a one-line privacy note, **Save** and **Skip**.
3. After saving, the intro header shows `Hi, <name>`; otherwise it stays as today.
4. A **"Edit"** or **"Remove"** action lives in the same modal once registered.
5. The daily-limit and ad modal copy stays identical for registered and unregistered users.

## Implementation phases

- [ ] **Phase 0 — harden identity.** Replace raw `X-Device-Id` with a signed, HttpOnly cookie (HMAC using a Worker secret). Without this, anyone with a UUID can read or edit another device's name and counters. Use `crypto.subtle` in the Worker.
- [ ] **Phase 1 — schema.** Add `d1/002-registration.sql` and apply it locally and remotely.
- [ ] **Phase 2 — Worker.** Add the three endpoints, input validation and a small rate limit on `/api/register` (for example 10 writes per device per hour using D1 or Workers KV).
- [ ] **Phase 3 — client.** Extend `js/guest-session.js` with `getProfile`, `register` and `deleteProfile`; add the modal markup in `index.html` and styles in `styles.css`.
- [ ] **Phase 4 — privacy lifecycle.** Add an explicit "delete my data" action that removes the name and the guest row. Decide a retention window for anonymous rows (for example 90 days of inactivity) and implement it with a Workers cron trigger.
- [ ] **Phase 5 — real accounts (separate decision).** If cross-device access is wanted later, add email/OTP auth, a `user_id` column, and a migration that attaches an existing device row to the new account. Do not start here.

## Open questions

- Is a name shown anywhere besides this device? Current plan: no.
- Maximum length and character policy: 1–60, Unicode letters allowed.
- Should registering grant extra scans? Current plan: no.
- Should a name be searchable or exported? Current plan: no.
- Do we need a consent checkbox, or is the inline privacy note enough for a first name?

## Out of scope

- Email/password accounts, social login, password reset.
- Leaderboards or any public display of names or skin-tone results.
- Storing the photo. Photos remain processed locally and are never uploaded.
