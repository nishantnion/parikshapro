# Production schema changes

Production runs `DB_SYNC=none`, so a model added or changed in code does **not** change the
database. Each change ships as a SQL file in this folder, applied by hand **before** the code
that needs it is deployed.

## Why SQL files and not `DB_SYNC=alter`

`alter` rewrites live tables to match the models and can drop or retype columns it does not
recognise. These changes are additive, and an additive change should be applied as exactly the
statements that were reviewed, not as whatever Sequelize decides the diff is.

## Order

Apply in this order. All are additive and safe to run on a live database; none rewrite data.

| # | File | What it adds | Needed by | If it is skipped |
|---|---|---|---|---|
| 1 | `2026-10-quota.sql` | `usage_counters` | AI daily quota (PR #8) | the first `POST /exams/:id/start` returns 500 for **every** user, until it exists |
| 2 | `2026-10-notifications.sql` | two values on `notifications.type` | "paper ready" and "unfinished test" pushes | those two inserts fail silently; `/start` still works |
| 3 | `2026-10-settings.sql` | `app_settings` | contest / mentorship / olympiad switches | features stay off — that is the safe direction |
| 4 | `2026-10-rankings.sql` | `users.state`, `users.rank_hidden`, an index | rankings | `PUT /user/profile` and `/api/rankings` fail |
| 5 | `2026-10-mentorship.sql` | `mentors`, `mentor_requests` | mentorship | mentorship stays off |

## After applying

1. Deploy the backend.
2. On boot the server logs `[schema] Table for UsageCounter is missing` if step 1 was missed.
3. Nothing in 3 or 5 turns anything on by itself. Every feature flag defaults to **off** and a
   missing row means off.

## Verify

```sql
SHOW TABLES LIKE 'usage_counters';
SHOW TABLES LIKE 'app_settings';
SHOW COLUMNS FROM users LIKE 'state';
SHOW COLUMNS FROM users LIKE 'rank_hidden';
SHOW INDEX FROM usage_counters WHERE Key_name <> 'PRIMARY';   -- the unique (scope, metric, day)
```

The unique index on `usage_counters` is load-bearing: the quota's `findOrCreate` relies on a
unique-constraint error to resolve a race. Without it, concurrent first requests of the day each
create their own counter row and each passes a cap of 1.
