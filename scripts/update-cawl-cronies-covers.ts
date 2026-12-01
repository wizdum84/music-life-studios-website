import "dotenv/config";
import { createReadStream, statSync } from "node:fs";
import path from "node:path";
import { storage } from "../server/storage";
import { buildObjectKey, putPublicObject } from "../server/services/object-storage";

const covers = [
  { id: 226, title: "cawl", file: "cawl.png" },
  { id: 227, title: "CRONIES", file: "cronies.png" },
] as const;

async function main() {
  if (!process.env.DATABASE_URL || !process.env.PUBLIC_MEDIA_BASE_URL || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) throw new Error("Production database or R2 configuration is missing");
  const records = await Promise.all(covers.map((item) => storage.getBeat(item.id)));
  for (let i = 0; i < covers.length; i++) {
    const item = covers[i];
    const beat = records[i];
    if (!beat || beat.title !== item.title || beat.availabilityStatus !== "available_nonexclusive") throw new Error(`Record guard failed: ${item.id}`);
    const file = path.resolve("assets", "beat-covers", "2026-12", item.file);
    if (statSync(file).size < 100_000) throw new Error(`Cover is unexpectedly small: ${item.file}`);
  }
  if (!process.argv.includes("--apply")) { console.log("Cover update dry run passed; no writes"); return; }
  for (const item of covers) {
    const file = path.resolve("assets", "beat-covers", "2026-12", item.file);
    const key = buildObjectKey("beats", String(item.id), "covers", "2026-12-selected-artwork.png");
    const uploaded = await putPublicObject(key, createReadStream(file), "image/png");
    if (!uploaded.url) throw new Error(`Cover URL missing: ${item.id}`);
    await storage.updateBeat(item.id, { imageUrl: uploaded.url });
    console.log(`Updated cover: ${item.title} (${item.id})`);
  }
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "Cover update failed"); process.exitCode = 1; });
