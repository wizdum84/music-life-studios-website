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

The six-hour history and one manual snapshot do not provide recurring, independent backups. To close this gap, either enable Neon scheduled snapshots on a paid plan or configure a scheduled `pg_dump` to a separate private backup store. The latter requires narrowly scoped access to the production database and backup storage, a protected destination, a retention rule, failure alerts, and a test restore. Do not put credentials or database dumps in this repository or application logs.

The current manual snapshot gives a recovery point, but its age increases each day. Confirm the backup approach before considering this phase complete.
