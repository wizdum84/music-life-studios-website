import "dotenv/config";
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import { storage } from "../server/storage";
import { buildObjectKey, putPrivateObject, putPublicObject } from "../server/services/object-storage";

const apply = process.argv.includes("--apply");
const root = path.resolve(".tmp");
const items = [
  {
    id: 226, title: "cawl", packageName: "C-A-W-L", bpm: 142, genre: "rap-hiphop", key: "B Major", catalog: "MLS-188",
    description: "A dark, confident Rap / Hip-Hop instrumental with prowling energy and room for a commanding vocal.",
    mood: "dark, confident, prowling", slug: "cawl", folder: "cawl-upload",
    mp3: "E:/Production/beats/cawl/cawl142 bpm bmajr.mp3",
  },
  {
    id: null, title: "CRONIES", packageName: "CRONIES", bpm: 170, genre: "R&B / Soul", key: "G# Minor", catalog: "MLS-213",
    description: "A melodic R&B instrumental with a driving pulse and room for a strong vocal.",
    mood: "melodic, driving", slug: "cronies", folder: "cronies-upload",
    mp3: "E:/Production/r&b work/CRONIES/CRONIES 170 BPM G#MIN.mp3",
  },
] as const;

function files(item: typeof items[number]) {
  const folder = path.join(root, item.folder);
  return {
    cover: path.join(folder, `${item.slug}-cover.png`),
    premium: path.join(folder, `${item.packageName}-premium.zip`),
    exclusive: path.join(folder, `${item.packageName}-exclusive.zip`),
  };
}

function ensureFile(file: string) {
  if (!existsSync(file) || !statSync(file).isFile() || statSync(file).size < 1024) throw new Error(`Missing prepared file: ${file}`);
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
  for (const item of items) for (const file of [item.mp3, ...Object.values(files(item))]) ensureFile(file);
  if (!process.env.DATABASE_URL || !process.env.PUBLIC_MEDIA_BASE_URL || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) throw new Error("Production database or R2 configuration is missing");
  const before = await storage.getAllBeats();
  const publicBefore = before.filter((beat) => beat.availabilityStatus !== "draft").length;
  const dungeon = before.find((beat) => beat.id === 197);
  const duplicate = before.find((beat) => beat.id === 225);
  const cawl = before.find((beat) => beat.id === 226);
  if (publicBefore !== 204 || before.length !== 206) throw new Error(`Catalog changed: ${before.length} total, ${publicBefore} public`);
  if (!dungeon || dungeon.title !== "DUNGEON" || dungeon.bpm !== 170 || dungeon.catalogNumber !== "MLS-185") throw new Error("DUNGEON guard failed");
  if (!duplicate || duplicate.title.toLowerCase() !== "cawl" || duplicate.bpm !== 120 || duplicate.availabilityStatus !== "draft") throw new Error("120 BPM duplicate guard failed");
  if (!cawl || cawl.title.toLowerCase() !== "cawl" || cawl.bpm !== 142 || cawl.availabilityStatus !== "draft") throw new Error("142 BPM C-A-W-L guard failed");
  if (before.some((beat) => beat.title.toLowerCase() === "cronies" || beat.catalogNumber === "MLS-213" || (beat.catalogNumber === "MLS-188" && beat.id !== 226))) throw new Error("New catalog identity is already in use");
  for (const beat of [dungeon, duplicate]) if ((await storage.getBeatPurchasesByBeat(beat.id)).length) throw new Error(`Record ${beat.id} has purchases`);
  console.log(`Verified production: ${before.length} records, ${publicBefore} public; keeping C-A-W-L 142, replacing DUNGEON with CRONIES, removing C-A-W-L 120`);
  if (!apply) { console.log("Dry run complete; no writes"); return; }

  for (const item of items) {
    let beat = item.id ? await storage.getBeat(item.id) : undefined;
    if (!beat) {
      beat = await storage.createBeat({
        title: item.title, genre: item.genre, description: item.description,
        previewUrl: "delivery-pending://preview", fullAudioUrl: "delivery-pending://basic", imageUrl: undefined,
        bpm: item.bpm, price: 2999, availabilityStatus: "draft", catalogNumber: item.catalog, producerName: "Wiz", musicalKey: item.key,
        licensingOptions: { basic: { price: 2999, description: "MP3 lease" }, premium: { price: 6999, description: "WAV and MP3 ZIP" }, exclusive: { price: 19999, description: "WAV, MP3 and stems ZIP" } },
      } as any);
    }
    const packageFiles = files(item);
    const prefix = buildObjectKey("beats", String(beat.id), "2026-12-replacements", item.slug);
    const cover = await putPublicObject(`${prefix}-cover.png`, createReadStream(packageFiles.cover), "image/png");
    const temp = mkdtempSync(path.join(os.tmpdir(), "music-life-preview-"));
    let preview;
    try {
      const previewFile = path.join(temp, "preview.mp3");
      await makePreview(item.mp3, previewFile);
      preview = await putPublicObject(`${prefix}-preview.mp3`, createReadStream(previewFile), "audio/mpeg");
    } finally { rmSync(temp, { recursive: true, force: true }); }
    if (!cover.url || !preview.url) throw new Error("Public media base URL missing");
    const basic = `${prefix}-basic.mp3`;
    const premium = `${prefix}-premium.zip`;
    const exclusive = `${prefix}-exclusive.zip`;
    await putPrivateObject(basic, createReadStream(item.mp3), "audio/mpeg");
    await putPrivateObject(premium, createReadStream(packageFiles.premium), "application/zip");
    await putPrivateObject(exclusive, createReadStream(packageFiles.exclusive), "application/zip");
    const metadata = beat.metadata && typeof beat.metadata === "object" ? beat.metadata as Record<string, unknown> : {};
    await storage.updateBeat(beat.id, {
      title: item.title, genre: item.genre, description: item.description, bpm: item.bpm,
      catalogNumber: item.catalog, producerName: "Wiz", musicalKey: item.key,
      imageUrl: cover.url, previewUrl: preview.url, fullAudioUrl: `r2-private://${basic}`,
      metadata: { ...metadata, mood: item.mood, preview: { durationSeconds: 45, startSeconds: 30, generatedFromMaster: true },
        deliverables: { basic: `r2-private://${basic}`, premium: `r2-private://${premium}`, exclusive: `r2-private://${exclusive}` } },
      availabilityStatus: "available_nonexclusive", starterRewardEligible: true, commercialLeaseEligible: true,
    });
    console.log(`Published ${item.title} record ${beat.id}`);
  }
  const ready = await storage.getAllBeats();
  for (const item of items) {
    const beat = ready.find((row) => row.title === item.title && row.bpm === item.bpm && row.availabilityStatus === "available_nonexclusive");
    const deliverables = beat?.metadata && typeof beat.metadata === "object" ? (beat.metadata as any).deliverables : null;
    if (!beat?.imageUrl || !beat.previewUrl || !["basic", "premium", "exclusive"].every((tier) => String(deliverables?.[tier] || "").startsWith("r2-private://"))) throw new Error(`Replacement incomplete: ${item.title}`);
  }
  await storage.deleteBeat(duplicate.id);
  await storage.deleteBeat(dungeon.id);
  const after = await storage.getAllBeats();
  const publicAfter = after.filter((beat) => beat.availabilityStatus !== "draft").length;
  if (publicAfter !== 205 || after.some((beat) => [197, 225].includes(beat.id))) throw new Error(`Final catalog check failed: ${publicAfter} public`);
  console.log(`Complete: ${after.length} records, ${publicAfter} public; DUNGEON and 120 BPM duplicate removed`);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "Batch failed"); process.exitCode = 1; });
