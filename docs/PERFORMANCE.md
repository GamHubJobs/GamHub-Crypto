# Performance audit

Measured in a four-core Linux container with a local database. Production adds network time between Vercel and Supabase, so place both in the same region.

## First load

Phone profile, processor slowed 4×, 1.6 Mbit/s, 150 ms delay:

| Measure | Result |
|---|---|
| Landing page transfer, compressed size | 47 KB in 9 files |
| Largest element shown | 1.2 s |
| Layout shift | 0 |

Large pieces load only when opened: guest engine (123 KB compressed), charts (inside its own chunk), and daily history (200 KB, guests only).

## API, 20 users at once

| Call | Typical | Slowest 5% begin at |
|---|---|---|
| Account | 23 ms | 30 ms |
| Profile | 29 ms | 33 ms |
| Dashboard | 45 ms | 51 ms |
| Market order | 58 ms | 66 ms |
| Market overview | 161 ms | 169 ms |

The overview includes the time to generate test prices. With real providers, answers are cached for eight seconds per server instance.

## Known costs

- A learner's attempt history is read on most learning calls (up to 1,500 rows). This is fine at normal use. If it grows, store best results in their own table.
- Price caches are per server instance, so many instances make more provider calls. A shared cache is the next step at scale.
- Leaderboards are calculated on request. Add a refreshed table at roughly 50,000 learners or more.

No load test has been run against a deployed environment.
