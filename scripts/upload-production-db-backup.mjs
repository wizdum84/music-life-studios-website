import { open, readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

const file = process.argv[2];
const endpoint = process.env.BACKUP_R2_ENDPOINT;
const bucket = process.env.BACKUP_R2_BUCKET;
const accessKeyId = process.env.BACKUP_R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.BACKUP_R2_SECRET_ACCESS_KEY;

if (!file || !endpoint || !bucket || !accessKeyId || !secretAccessKey) {
  console.error("Backup upload configuration is incomplete.");
  process.exit(1);
}

try {
  const name = basename(file);
  if (!/^music-life-studios-production-\d{8}T\d{6}Z\.dump$/.test(name)) {
    throw new Error("Unexpected backup filename");
  }
  const size = (await stat(file)).size;
  if (size < 1024) throw new Error("Backup file is unexpectedly small");
  const handle = await open(file, "r");
  const header = Buffer.alloc(5);
  try { await handle.read(header, 0, 5, 0); } finally { await handle.close(); }
  if (header.toString("ascii") !== "PGDMP") throw new Error("Backup is not a PostgreSQL custom-format dump");

  const client = new S3Client({
    region: "auto",
    endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
  const key = `production-db/${name}`;
  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: await readFile(file),
    ContentLength: size,
    ContentType: "application/octet-stream",
  }));
  const stored = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  if (stored.ContentLength !== size) throw new Error("Uploaded backup size does not match source");
  console.log(`Backup uploaded and size checked: ${name} (${(size / 1024 / 1024).toFixed(1)} MiB).`);
} catch {
  console.error("Backup upload or verification failed. See the restricted workflow run for details.");
  process.exitCode = 1;
}
