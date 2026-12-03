# Production database recovery

## Current protection (verified December 2, 2026)

- Neon project: Music Life Studios; default branch: `production`.
- Neon Free provides a six-hour point-in-time restore window.
- One manual production snapshot was created on December 2, 2026 at 20:37:34 UTC. Neon displays `Expires on: never` for that snapshot.
- Scheduled snapshots are not enabled. The Neon console offers an upgrade for schedules and additional snapshots.
- The snapshot is inside the same Neon project. It is not an independent off-site export.

## If production data must be recovered

1. Record the incident time and stop writes to the affected feature if continuing writes could worsen damage.
2. In Neon, open the **Music Life Studios** project, select the **production** branch, and open **Backup & Restore**.
3. Choose a point in the six-hour history or the manual snapshot. Check its timestamp against the incident.
4. Use **Multi-step restore** to create a branch from that point. This leaves the current production branch unchanged. Do not choose **One-step restore** before inspecting the data.
5. Inspect the new branch with read-only queries. Compare key table counts and representative records with the incident evidence. Avoid exposing customer data in logs or chat.
6. Plan the switch only after verifying the recovered branch and the effect on transactions made after the restore point. Coordinate the application connection change and smoke test. Preserve the pre-switch branch until recovery is verified.

## Backup gap and next action

The six-hour history and one manual snapshot do not provide recurring, independent backups. The GitHub Actions job in `.github/workflows/production-db-backup.yml` exports PostgreSQL 18 in custom format, verifies that the archive can be listed, restores the public schema into an isolated PostgreSQL 18 container, uploads it to a dedicated private R2 bucket, checks the stored size, and opens one GitHub issue if a run fails. It is gated by `PRODUCTION_DB_BACKUP_ENABLED` and must remain disabled until a manual restore check succeeds.

The job requires a new production database role limited to read access and a separate R2 token scoped only to the backup bucket. Store the connection URL and R2 access values as GitHub Actions secrets named `BACKUP_DATABASE_URL`, `BACKUP_R2_ENDPOINT`, `BACKUP_R2_BUCKET`, `BACKUP_R2_ACCESS_KEY_ID`, and `BACKUP_R2_SECRET_ACCESS_KEY`. Never put their values in repository files, issues, or logs. Do not reuse the site's media-storage token.

After the first successful manual run, check the object in R2 and perform an isolated test restore. Then enable the repository variable `PRODUCTION_DB_BACKUP_ENABLED=true` and configure the backup bucket's object lifecycle for the agreed retention period. This lifecycle permanently removes older copies, so confirm the period before activating it. Monitor at least the next scheduled run.

The current manual snapshot gives a recovery point, but its age increases each day. Confirm the backup approach before considering this phase complete.
