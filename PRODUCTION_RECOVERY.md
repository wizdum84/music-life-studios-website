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

## Independent daily backup

The GitHub Actions job in `.github/workflows/production-db-backup.yml` runs daily at 08:23 UTC. It exports PostgreSQL 18 in custom format, verifies that the archive can be listed, restores the public schema into an isolated PostgreSQL 18 container, uploads the archive to the dedicated private R2 bucket `music-life-studios-db-backups`, and checks the stored size. Its first restore-tested manual run succeeded on December 2, 2026. Two archives are visible in the private bucket. The repository variable `PRODUCTION_DB_BACKUP_ENABLED=true` is set. A failed run opens one GitHub issue; a successful run closes it.

The job uses a production database role limited to read access and a separate R2 token scoped only to the backup bucket. The connection URL and R2 access values are GitHub Actions secrets named `BACKUP_DATABASE_URL`, `BACKUP_R2_ENDPOINT`, `BACKUP_R2_BUCKET`, `BACKUP_R2_ACCESS_KEY_ID`, and `BACKUP_R2_SECRET_ACCESS_KEY`. Never put their values in repository files, issues, or logs. Do not reuse the site's media-storage token.

The bucket's 30-day object lifecycle rule is prepared but has not been saved. It will permanently remove older copies. Confirm the rule at action time before activating it. Check the next scheduled GitHub Actions run and confirm a new R2 object appears.

## Recover from an independent archive

1. In the private R2 bucket, identify an archive under `production-db/` from before the incident. Preserve its timestamp and download it to a secure temporary location.
2. Restore it to an isolated PostgreSQL 18 database with `pg_restore --no-owner --no-acl --dbname=<isolated_database> <archive.dump>`. Do not restore directly over production.
3. Compare table counts and representative records against incident evidence. Check customer, booking, payment, membership, and beat data without exposing private records in logs or chat.
4. Plan a controlled application connection switch only after reviewing transactions made since the archive timestamp. Keep the old production database available until the restored site passes smoke tests.
