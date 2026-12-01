import "dotenv/config";
import { createReadStream, existsSync, statSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import ffmpegPath from "ffmpeg-static";
import { storage } from "../server/storage";
import { buildObjectKey, putPrivateObject, putPublicObject } from "../server/services/object-storage";

// Local preparation is read-only. --apply needs an explicit production connection.
const apply = process.argv.includes("--apply");
const root = path.resolve(".tmp");
const batches = [
  {
    title: "C-A-W-L", bpm: 142, genre: "Rap / Hip-Hop", musicalKey: "B Major",
    catalogNumber: "MLS-188", existingId: 226, folder: "cawl-upload", slug: "cawl",
    mp3: "E:/Production/beats/cawl/cawl142 bpm bmajr.mp3",
    wav: "E:/Production/beats/cawl/cawl142 bpm bmajr.wav",
    description: "A dark, confident Rap / Hip-Hop instrumental with prowling energy and room for a commanding vocal.",
    mood: "dark, confident, prowling",
  },
  {
    title: "CRONIES", bpm: 170, genre: "R&B / Soul", musicalKey: "G# Minor",
    catalogNumber: "MLS-213", existingId: null, folder: "cronies-upload", slug: "cronies",
    mp3: "E:/Production/r&b work/CRONIES/CRONIES 170 BPM G#MIN.mp3",
    wav: "E:/Production/r&b work/CRONIES/CRONIES 170 BPM G#MIN.wav",
    description: "A melodic R&B instrumental with a driving 170 BPM pulse and room for a strong vocal.",
    mood: "melodic, driving",
  },
] as const;

function preparedFiles(beat: typeof batches[number]) {
  const folder = path.join(root, beat.folder);
  return {
    cover: path.join(folder, `${beat.slug}-cover.png`),
    premium: path.join(folder, `${beat.title}-premium.zip`),
    exclusive: path.join(folder, `${beat.title}-exclusive.zip`),
  };
}

function checkFile(file: string) {
  if (!existsSync(file) || !statSync(file).isFile() || statSync(file).size === 0) {
    throw new Error(`Missing or empty file: ${file}`);
  }
}

function createPreview(input: string, output: string) {
  if (!ffmpegPath) throw new Error("ffmpeg-static is unavailable");
  return new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpegPath, ["-y", "-hide_banner", "-loglevel", "error", "-ss", "30", "-i", input, "-t", "45", "-vn", "-codec:a", "libmp3lame", "-b:a", "192k", output], { stdio: "ignore" });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`Preview conversion failed: ${code}`)));
  });
}

async function main() {
  for (const beat of batches) {
    const files = preparedFiles(beat);
    for (const file of [beat.mp3, beat.wav, ...Object.values(files)]) checkFile(file);
    console.log(`Ready: ${beat.title}, ${beat.bpm} BPM, ${beat.genre}; MP3, WAV, cover, Premium and Exclusive packages`);
  }
  if (!apply) {
    console.log("Dry run complete. No network or database write performed. Use --apply only with verified production credentials.");
    return;
  }
  if (!process.env.DATABASE_URL || !process.env.PUBLIC_MEDIA_BASE_URL || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) {
    throw new Error("Database or media storage is not configured");
  }
  if (process.env.NODE_ENV !== "production" || process.env.BEAT_BATCH_TARGET !== "musiclifestudios.work") {
    throw new Error("Explicit production target and NODE_ENV=production are required");
  }
  const initial = await storage.getAllBeats();
  const initialPublicCount = initial.filter((beat) => beat.availabilityStatus !== "draft").length;
  if (initialPublicCount !== 204) throw new Error(`Production public count changed: expected 204, found ${initialPublicCount}`);
  const dungeon = initial.find((beat) => beat.id === 197);
  if (!dungeon || dungeon.title !== "DUNGEON" || dungeon.bpm !== 170) throw new Error("DUNGEON record differs from the reviewed production record");
  if ((await storage.getBeatPurchasesByBeat(dungeon.id)).length) throw new Error("DUNGEON has purchases; do not delete its record");
  const duplicate = initial.find((beat) => beat.id === 225);
  if (duplicate && (duplicate.title.trim().toLowerCase() !== "cawl" || duplicate.bpm !== 120)) throw new Error("The 120 BPM duplicate differs from the reviewed record");
  if (duplicate && (await storage.getBeatPurchasesByBeat(duplicate.id)).length) throw new Error("The duplicate has purchases; do not delete its record");
  for (const beat of batches) {
    const matches = initial.filter((row) => row.title.trim().toLowerCase() === beat.title.toLowerCase() || row.catalogNumber === beat.catalogNumber);
    if (matches.some((row) => row.id !== beat.existingId && row.id !== 225)) throw new Error(`Unexpected existing match for ${beat.title}`);
    if (beat.existingId && !matches.some((row) => row.id === beat.existingId && row.bpm === beat.bpm)) throw new Error(`Expected draft missing: ${beat.title}`);
  }
  for (const beat of batches) {
    const files = preparedFiles(beat);
    let row = initial.find((item) => item.id === beat.existingId);
    if (!row) {
      row = await storage.createBeat({ title: beat.title, genre: beat.genre, description: beat.description, bpm: beat.bpm,
        price: 2999, previewUrl: "delivery-pending://preview", fullAudioUrl: "delivery-pending://basic", availabilityStatus: "draft",
        licensingOptions: { basic: { price: 2999 }, premium: { price: 6999 }, exclusive: { price: 19999 } },
        catalogNumber: beat.catalogNumber, producerName: "Wiz", musicalKey: beat.musicalKey,
      } as any);
    }
    const prefix = buildObjectKey("beats", String(row.id), "replacement-2026-12", beat.slug);
    const cover = await putPublicObject(`${prefix}-cover.png`, createReadStream(files.cover), "image/png");
    const temp = mkdtempSync(path.join(os.tmpdir(), "beat-preview-"));
    let preview;
    try {
      const previewFile = path.join(temp, "preview.mp3");
      await createPreview(beat.mp3, previewFile);
      preview = await putPublicObject(`${prefix}-preview.mp3`, createReadStream(previewFile), "audio/mpeg");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
    if (!cover.url || !preview.url) throw new Error("Public media URL is not configured");
    const basicKey = `${prefix}-basic.mp3`;
    const premiumKey = `${prefix}-premium.zip`;
    const exclusiveKey = `${prefix}-exclusive.zip`;
    await putPrivateObject(basicKey, createReadStream(beat.mp3), "audio/mpeg");
    await putPrivateObject(premiumKey, createReadStream(files.premium), "application/zip");
    await putPrivateObject(exclusiveKey, createReadStream(files.exclusive), "application/zip");
    const metadata = row.metadata && typeof row.metadata === "object" ? row.metadata as Record<string, unknown> : {};
    await storage.updateBeat(row.id, { title: beat.title, genre: beat.genre, description: beat.description, bpm: beat.bpm,
      catalogNumber: beat.catalogNumber, producerName: "Wiz", musicalKey: beat.musicalKey,
      imageUrl: cover.url, previewUrl: preview.url, fullAudioUrl: `r2-private://${basicKey}`,
      metadata: { ...metadata, mood: beat.mood, deliverables: { basic: `r2-private://${basicKey}`, premium: `r2-private://${premiumKey}`, exclusive: `r2-private://${exclusiveKey}` } },
      availabilityStatus: "available_nonexclusive", starterRewardEligible: true, commercialLeaseEligible: true,
    });
    console.log(`Published ${beat.title} as record ${row.id}`);
  }
  // Deletions happen only after both replacements are published.
  if (duplicate) await storage.deleteBeat(duplicate.id);
  await storage.deleteBeat(dungeon.id);
  const final = await storage.getAllBeats();
  const publicCount = final.filter((beat) => beat.availabilityStatus !== "draft").length;
  console.log(`Final public count: ${publicCount}`);
  if (publicCount !== 205) throw new Error(`Expected 205 public beats, found ${publicCount}; inspect production before rerunning`);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "Batch failed"); process.exitCode = 1; });
