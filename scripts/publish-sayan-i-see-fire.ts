import "dotenv/config";
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import { storage } from "../server/storage";
import { buildObjectKey, putPrivateObject, putPublicObject } from "../server/services/object-storage";

const apply = process.argv.includes("--apply");
const items = [
  { title: "SAYAN", slug: "sayan", bpm: 160, key: "G Minor", catalog: "MLS-214",
    mp3: "E:/Production/r&b work/sayan/sayan 160 bpm gmin.mp3",
    cover: "assets/beat-covers/2026-12/sayan.png",
    premium: ".tmp/new-beats-2026-12/SAYAN-premium.zip",
    exclusive: ".tmp/new-beats-2026-12/SAYAN-exclusive.zip",
    description: "A melodic instrumental with an atmospheric city-night feel and room for a strong vocal." },
  { title: "I SEE FIRE", slug: "i-see-fire", bpm: 170, key: "F Minor", catalog: "MLS-215",
    mp3: "E:/Production/r&b work/i see fire/i see fire 170 bpm Fmin.mp3",
    cover: "assets/beat-covers/2026-12/i-see-fire.png",
    premium: ".tmp/new-beats-2026-12/I-SEE-FIRE-premium.zip",
    exclusive: ".tmp/new-beats-2026-12/I-SEE-FIRE-exclusive.zip",
    description: "An energetic instrumental with a cinematic, fiery sound and room for a strong vocal." },
] as const;

function ensureFile(file: string) {
  if (!existsSync(file) || !statSync(file).isFile() || statSync(file).size < 100_000) throw new Error(`Missing prepared file: ${file}`);
}

function makePreview(input: string, output: string) {
  if (!ffmpegPath) throw new Error("ffmpeg is unavailable");
  return new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpegPath, ["-y", "-hide_banner", "-loglevel", "error", "-ss", "30", "-i", input, "-t", "45", "-vn", "-codec:a", "libmp3lame", "-b:a", "192k", output], { stdio: "ignore", windowsHide: true });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`Preview conversion failed (${code})`)));
  });
}

async function main() {
  if (!process.env.DATABASE_URL || !process.env.PUBLIC_MEDIA_BASE_URL || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) throw new Error("Production database or R2 configuration is missing");
  for (const item of items) for (const file of [item.mp3, item.cover, item.premium, item.exclusive]) ensureFile(file);
  const all = await storage.getAllBeats();
  const publicCount = all.filter((beat) => beat.availabilityStatus !== "draft").length;
  if (publicCount < 204 || publicCount > 206) throw new Error(`Unexpected public count: ${publicCount}`);
  if (all.some((beat) => ["SUMNER", "DUNGEON", "SIRI"].includes(beat.title.toUpperCase()))) throw new Error("Removed title unexpectedly present");
  for (const item of items) {
    const matches = all.filter((beat) => beat.title.toUpperCase() === item.title || beat.catalogNumber === item.catalog);
    if (matches.length > 1 || (matches[0] && (matches[0].title.toUpperCase() !== item.title || matches[0].catalogNumber !== item.catalog || matches[0].bpm !== item.bpm))) throw new Error(`Identity conflict: ${item.title}`);
    if (matches[0] && !["draft", "available_nonexclusive"].includes(matches[0].availabilityStatus || "")) throw new Error(`Unexpected status: ${item.title}`);
  }
  console.log(`Verified ${all.length} records, ${publicCount} public; SAYAN and I SEE FIRE assets ready`);
  if (!apply) { console.log("Dry run complete; no writes"); return; }

  for (const item of items) {
    let beat = all.find((row) => row.title.toUpperCase() === item.title);
    if (beat?.availabilityStatus === "available_nonexclusive") { console.log(`Already published: ${item.title}`); continue; }
    if (!beat) {
      beat = await storage.createBeat({
        title: item.title, genre: "R&B / Soul", description: item.description,
        previewUrl: "delivery-pending://preview", fullAudioUrl: "delivery-pending://basic",
        bpm: item.bpm, price: 2999, availabilityStatus: "draft", catalogNumber: item.catalog,
        producerName: "Wiz", musicalKey: item.key,
        licensingOptions: { basic: { price: 2999, description: "MP3 lease" }, premium: { price: 6999, description: "WAV and MP3 ZIP" }, exclusive: { price: 19999, description: "WAV, MP3 and stems ZIP" } },
      } as any);
      console.log(`Created draft: ${item.title} (${beat.id})`);
    }
    const prefix = buildObjectKey("beats", String(beat.id), "2026-12-weekend", item.slug);
    const cover = await putPublicObject(`${prefix}-cover.png`, createReadStream(item.cover), "image/png");
    const temp = mkdtempSync(path.join(os.tmpdir(), "music-life-preview-"));
    let preview;
    try {
      const previewFile = path.join(temp, "preview.mp3");
      await makePreview(item.mp3, previewFile);
      preview = await putPublicObject(`${prefix}-preview.mp3`, createReadStream(previewFile), "audio/mpeg");
    } finally { rmSync(temp, { recursive: true, force: true }); }
    if (!cover.url || !preview.url) throw new Error("Public media URL missing");
    const basic = `${prefix}-basic.mp3`;
    const premium = `${prefix}-premium.zip`;
    const exclusive = `${prefix}-exclusive.zip`;
    await putPrivateObject(basic, createReadStream(item.mp3), "audio/mpeg");
    await putPrivateObject(premium, createReadStream(item.premium), "application/zip");
    await putPrivateObject(exclusive, createReadStream(item.exclusive), "application/zip");
    const metadata = beat.metadata && typeof beat.metadata === "object" ? beat.metadata as Record<string, unknown> : {};
    await storage.updateBeat(beat.id, {
      title: item.title, genre: "R&B / Soul", description: item.description, bpm: item.bpm,
      catalogNumber: item.catalog, producerName: "Wiz", musicalKey: item.key,
      imageUrl: cover.url, previewUrl: preview.url, fullAudioUrl: `r2-private://${basic}`,
      metadata: { ...metadata, categoryReviewVersion: undefined, categoryReviewedAt: undefined,
        categoryNote: "Provisional; owner will classify in Admin category organizer",
        preview: { durationSeconds: 45, startSeconds: 30, generatedFromMaster: true },
        deliverables: { basic: `r2-private://${basic}`, premium: `r2-private://${premium}`, exclusive: `r2-private://${exclusive}` } },
      availabilityStatus: "available_nonexclusive", starterRewardEligible: true, commercialLeaseEligible: true,
    });
    console.log(`Published: ${item.title} (${beat.id})`);
  }
  const after = await storage.getAllBeats();
  for (const item of items) {
    const beat = after.find((row) => row.title.toUpperCase() === item.title && row.catalogNumber === item.catalog);
    const deliverables = beat?.metadata && typeof beat.metadata === "object" ? (beat.metadata as any).deliverables : null;
    if (!beat?.imageUrl || !beat.previewUrl || beat.availabilityStatus !== "available_nonexclusive" || !["basic", "premium", "exclusive"].every((tier) => String(deliverables?.[tier] || "").startsWith("r2-private://"))) throw new Error(`Publication incomplete: ${item.title}`);
  }
  console.log(`Final public count: ${after.filter((beat) => beat.availabilityStatus !== "draft").length}`);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "Batch failed"); process.exitCode = 1; });
