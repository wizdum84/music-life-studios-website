import "dotenv/config";
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import { storage } from "../server/storage";
import { buildObjectKey, putPrivateObject, putPublicObject } from "../server/services/object-storage";

const title = "COREAGA";
const catalogNumber = "MLS-216";
const mp3 = "E:/Production/r&b work/COREAGA/coreaga 100 bpm emin.mp3";
const coverFile = "assets/beat-covers/2026-12/coreaga.png";
const premiumFile = ".tmp/new-beats-2026-12/COREAGA-premium.zip";
const exclusiveFile = ".tmp/new-beats-2026-12/COREAGA-exclusive.zip";
const description = "A moody 100 BPM instrumental by Wiz. Contains a third-party sample. Sample rights are not included in the beat license; the buyer must obtain any required clearance before releasing or publicly using a song made with this beat.";

function ensure(file: string, minimumBytes: number) {
  if (!existsSync(file) || statSync(file).size < minimumBytes) throw new Error(`Missing or incomplete file: ${file}`);
}

function makePreview(output: string) {
  if (!ffmpegPath) throw new Error("ffmpeg is unavailable");
  return new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpegPath, ["-y", "-hide_banner", "-loglevel", "error", "-ss", "30", "-i", mp3, "-t", "45", "-vn", "-codec:a", "libmp3lame", "-b:a", "192k", output], { stdio: "ignore", windowsHide: true });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`Preview conversion failed (${code})`)));
  });
}

async function main() {
  for (const file of [mp3, coverFile, premiumFile, exclusiveFile]) ensure(file, 100_000);
  if (!process.env.DATABASE_URL || !process.env.PUBLIC_MEDIA_BASE_URL || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) throw new Error("Production database or R2 configuration is missing");
  const all = await storage.getAllBeats();
  const published = all.filter((beat) => beat.availabilityStatus !== "draft");
  if (published.length !== 206 && published.length !== 207) throw new Error(`Unexpected public beat count: ${published.length}`);
  const matches = all.filter((beat) => beat.title.toUpperCase() === title || beat.catalogNumber === catalogNumber);
  if (matches.length > 1 || (matches[0] && (matches[0].title.toUpperCase() !== title || matches[0].catalogNumber !== catalogNumber || matches[0].bpm !== 100))) throw new Error("COREAGA identity conflict");
  if (matches[0]?.availabilityStatus === "available_nonexclusive") { console.log("COREAGA already published; no writes"); return; }
  if (matches[0] && matches[0].availabilityStatus !== "draft") throw new Error("Unexpected COREAGA status");
  console.log(`Verified production: ${all.length} records, ${published.length} public; COREAGA sample notice and packages ready`);
  if (!process.argv.includes("--apply")) { console.log("Dry run complete; no writes"); return; }
  let beat = matches[0];
  if (!beat) {
    beat = await storage.createBeat({
      title, genre: "R&B / Soul", description,
      previewUrl: "delivery-pending://preview", fullAudioUrl: "delivery-pending://basic",
      bpm: 100, price: 2999, availabilityStatus: "draft", catalogNumber,
      producerName: "Wiz", musicalKey: "E Minor",
      licensingOptions: { basic: { price: 2999, description: "MP3 lease" }, premium: { price: 6999, description: "WAV and MP3 ZIP" }, exclusive: { price: 19999, description: "WAV, MP3 and stems ZIP" } },
    } as any);
    console.log(`Created COREAGA draft (${beat.id})`);
  }
  const prefix = buildObjectKey("beats", String(beat.id), "2026-12-weekend", "coreaga");
  const cover = await putPublicObject(`${prefix}-cover.png`, createReadStream(coverFile), "image/png");
  const temp = mkdtempSync(path.join(os.tmpdir(), "music-life-preview-"));
  let preview;
  try {
    const output = path.join(temp, "preview.mp3");
    await makePreview(output);
    preview = await putPublicObject(`${prefix}-preview.mp3`, createReadStream(output), "audio/mpeg");
  } finally { rmSync(temp, { recursive: true, force: true }); }
  if (!cover.url || !preview.url) throw new Error("Public media URL missing");
  const basic = `${prefix}-basic.mp3`;
  const premium = `${prefix}-premium.zip`;
  const exclusive = `${prefix}-exclusive.zip`;
  await putPrivateObject(basic, createReadStream(mp3), "audio/mpeg");
  await putPrivateObject(premium, createReadStream(premiumFile), "application/zip");
  await putPrivateObject(exclusive, createReadStream(exclusiveFile), "application/zip");
  const metadata = beat.metadata && typeof beat.metadata === "object" ? beat.metadata as Record<string, unknown> : {};
  await storage.updateBeat(beat.id, {
    title, genre: "R&B / Soul", description, bpm: 100, catalogNumber,
    producerName: "Wiz", musicalKey: "E Minor",
    imageUrl: cover.url, previewUrl: preview.url, fullAudioUrl: `r2-private://${basic}`,
    metadata: { ...metadata, sampleClearanceRequired: true,
      categoryNote: "Provisional; owner will classify in Admin category organizer",
      preview: { durationSeconds: 45, startSeconds: 30, generatedFromMaster: true },
      deliverables: { basic: `r2-private://${basic}`, premium: `r2-private://${premium}`, exclusive: `r2-private://${exclusive}` } },
    availabilityStatus: "available_nonexclusive", starterRewardEligible: true, commercialLeaseEligible: true,
  });
  const saved = await storage.getBeat(beat.id);
  const keys = saved?.metadata && typeof saved.metadata === "object" ? (saved.metadata as any).deliverables : null;
  if (saved?.availabilityStatus !== "available_nonexclusive" || (saved?.metadata as any)?.sampleClearanceRequired !== true || !["basic","premium","exclusive"].every((tier) => String(keys?.[tier] || "").startsWith("r2-private://"))) throw new Error("COREAGA publication incomplete");
  console.log(`Published COREAGA (${beat.id}); total public beats: ${(await storage.getAllBeats()).filter((row) => row.availabilityStatus !== "draft").length}`);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "COREAGA batch failed"); process.exitCode = 1; });
