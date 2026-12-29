# Deployment

The site has not been deployed. A Supabase test project, `gamhub-crypto-preview`, has the schema applied. These steps are for the project owner. Do them on a preview project first.

1. **Supabase.** Create or choose a project. In Authentication, turn on email confirmation and set the site URL to your domain. Do not add `crypto_sim` to the exposed API schemas.
2. **Database.** Back up first if the project is shared. Then apply the schema, using the direct or session connection:

```bash
DATABASE_URL='postgres://...' npm run migrate
```

3. **Vercel.** Import the repository. The settings come from `vercel.json`. The server runs in Frankfurt (`fra1`), next to the test database. If your database is elsewhere, change `regions` there.
4. **Variables.** Add those marked required in [CONFIGURATION.md](CONFIGURATION.md), separately for Preview and Production.
5. **Deploy a preview** and open `/api/health`. It should show `"ok": true`.
6. **Check by hand:** sign up with a real email, pass the first mission, place an order on the main account, sign out and in again.
7. **Email.** Supabase's built-in email only reaches members of your Supabase organization and allows a few messages an hour. Before anyone else can sign up, connect an email provider in Authentication > Emails > SMTP settings.
8. **Administrator, pop-ups, cleanup job:** see [CONFIGURATION.md](CONFIGURATION.md) and [DATABASE.md](DATABASE.md).
9. **Promote** to production.

## Rolling back

Use Vercel's instant rollback for code. Migrations only move forward; write a new one to undo a change.

## Watching it

- `/api/health` for an uptime monitor.
- Server errors are one-line JSON with a reference that matches the message the learner saw. They contain no account data.
- Slow calls (over 1.5 seconds) are logged. Set `LOG_REQUESTS=1` to log all.
