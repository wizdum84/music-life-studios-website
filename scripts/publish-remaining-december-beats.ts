import "dotenv/config";
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import { storage } from "../server/storage";
import { buildObjectKey, putPrivateObject, putPublicObject } from "../server/services/object-storage";

const root = "E:/Production/r&b work";
const output = ".tmp/new-beats-2026-12/remaining";
const beats = [
  { title: "TOPSUM", folder: "topsum", slug: "topsum", bpm: 168, key: "C Major", catalog: "MLS-217", master: "topsum 168 bpm c major.wav", mp3: "topsum 168 bpm c major.mp3", stems: "topsum stem wavs", cover: "topsum.png" },
  { title: "Sarah", folder: "sarAH", slug: "sarah", bpm: 120, key: null, catalog: "MLS-218", master: "sarAH_2 120 BPM.wav", mp3: "sarAH_2 120 BPM.mp3", stems: "sarah wav stems", cover: "sarah.png" },
  { title: "RUBY ROUGE", folder: "ruby rouge", slug: "ruby-rouge", bpm: 100, key: "C# Minor", catalog: "MLS-219", master: "ruby rouge 100 bpm c#min.wav", mp3: "ruby rouge 100 bpm c#min.mp3", stems: "ruby rouge stem wavs", cover: "ruby-rouge.png" },
  { title: "NIMBUS", folder: "nimbus", slug: "nimbus", bpm: 150, key: "C Minor", catalog: "MLS-220", master: "nimbus 150 bpm cmin.wav", mp3: null, stems: "nimbus stem wavs", cover: "nimbus.png" },
  { title: "GAMMA RAYZ", folder: "gamma rayz", slug: "gamma-rayz", bpm: 120, key: "C# Minor", catalog: "MLS-221", master: "gamma rayz 120 bpm c#min.wav", mp3: null, stems: "gamma rayz stem wavs", cover: "gamma-rayz.png" },
] as const;
const apply = process.argv.includes("--apply");
const prepare = process.argv.includes("--prepare");

function assertFile(file: string) {
  if (!existsSync(file) || !statSync(file).isFile() || statSync(file).size < 100_000) throw new Error(`Missing or incomplete file: ${file}`);
}
function run(binary: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(binary, args, { stdio: "ignore", windowsHide: true });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`Media command failed (${code})`)));
  });
}
function files(item: typeof beats[number]) {
  const base = path.join(root, item.folder);
  const stemDir = path.join(base, item.stems);
  const stemFiles = existsSync(stemDir) ? readdirSync(stemDir).filter((name) => name.toLowerCase().endsWith(".wav")).map((name) => path.join(stemDir, name)) : [];
  const local = path.join(output, item.slug);
  return { master: path.join(base, item.master), mp3: item.mp3 ? path.join(base, item.mp3) : path.join(local, `${item.slug}.mp3`), stems: stemFiles, cover: path.join("assets/beat-covers/2026-12", item.cover), local, preview: path.join(local, "preview.mp3"), premium: path.join(local, "premium.zip"), exclusive: path.join(local, "exclusive.zip") };
}
function validateSource(item: typeof beats[number]) {
  const f = files(item);
  assertFile(f.master);
  if (item.mp3) assertFile(f.mp3);
  assertFile(f.cover);
  if (f.stems.length < 2) throw new Error(`Insufficient stems: ${item.title}`);
  for (const stem of f.stems) assertFile(stem);
  return f;
}
async function prepareMedia() {
  if (!ffmpegPath) throw new Error("ffmpeg is unavailable");
  for (const item of beats) {
    const f = validateSource(item);
    mkdirSync(f.local, { recursive: true });
    if (!item.mp3 && !existsSync(f.mp3)) await run(ffmpegPath, ["-y", "-hide_banner", "-loglevel", "error", "-i", f.master, "-vn", "-codec:a", "libmp3lame", "-b:a", "320k", f.mp3]);
    assertFile(f.mp3);
    if (!existsSync(f.preview)) await run(ffmpegPath, ["-y", "-hide_banner", "-loglevel", "error", "-ss", "30", "-i", f.mp3, "-t", "45", "-vn", "-codec:a", "libmp3lame", "-b:a", "192k", f.preview]);
    if (!existsSync(f.premium)) await run("tar.exe", ["-a", "-cf", f.premium, "-C", path.dirname(f.mp3), path.basename(f.mp3), "-C", path.dirname(f.master), path.basename(f.master)]);
    if (!existsSync(f.exclusive)) {
      const args = ["-a", "-cf", f.exclusive, "-C", path.dirname(f.mp3), path.basename(f.mp3), "-C", path.dirname(f.master), path.basename(f.master)];
      for (const stem of f.stems) args.push("-C", path.dirname(stem), path.basename(stem));
      await run("tar.exe", args);
    }
    for (const file of [f.preview, f.premium, f.exclusive]) assertFile(file);
    console.log(`Prepared ${item.title}: ${f.stems.length} stems`);
  }
}
async function main() {
  if (prepare) { await prepareMedia(); return; }
  if (!process.env.DATABASE_URL || !process.env.PUBLIC_MEDIA_BASE_URL || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) throw new Error("Production database or R2 configuration is missing");
  for (const item of beats) {
    const f = validateSource(item);
    for (const file of [f.mp3, f.preview, f.premium, f.exclusive]) assertFile(file);
  }
  const all = await storage.getAllBeats();
  const publicCount = all.filter((beat) => beat.availabilityStatus !== "draft").length;
  if (publicCount < 207 || publicCount > 212) throw new Error(`Unexpected public count: ${publicCount}`);
  if (!all.some((beat) => beat.title.toLowerCase() === "cawl" && beat.bpm === 142 && beat.availabilityStatus !== "draft")) throw new Error("Expected 142 BPM cawl is not published");
  if (all.some((beat) => ["SUMNER", "DUNGEON", "SIRI"].includes(beat.title.toUpperCase()))) throw new Error("Previously removed beat reappeared");
  for (const item of beats) {
    const matches = all.filter((beat) => beat.title.toLowerCase() === item.title.toLowerCase() || beat.catalogNumber === item.catalog);
    if (matches.length > 1 || (matches[0] && (matches[0].title.toLowerCase() !== item.title.toLowerCase() || matches[0].catalogNumber !== item.catalog || matches[0].bpm !== item.bpm))) throw new Error(`Identity conflict: ${item.title}`);
    if (matches[0] && !["draft", "available_nonexclusive"].includes(matches[0].availabilityStatus || "")) throw new Error(`Unexpected status: ${item.title}`);
  }
  console.log(`Verified ${all.length} records, ${publicCount} public; five prepared beats`);
  if (!apply) { console.log("Dry run complete; no writes"); return; }
  for (const item of beats) {
    const f = files(item);
    let beat = all.find((row) => row.title.toLowerCase() === item.title.toLowerCase());
    if (beat?.availabilityStatus === "available_nonexclusive") { console.log(`Already published: ${item.title}`); continue; }
    if (!beat) {
      beat = await storage.createBeat({
        title: item.title, genre: "R&B / Soul", description: `An original ${item.bpm} BPM instrumental by Wiz.`,
        previewUrl: "delivery-pending://preview", fullAudioUrl: "delivery-pending://basic",
        bpm: item.bpm, price: 2999, availabilityStatus: "draft", catalogNumber: item.catalog,
        producerName: "Wiz", musicalKey: item.key,
        licensingOptions: { basic: { price: 2999, description: "MP3 lease" }, premium: { price: 6999, description: "WAV and MP3 ZIP" }, exclusive: { price: 19999, description: "WAV, MP3 and stems ZIP" } },
      } as any);
      console.log(`Created draft: ${item.title} (${beat.id})`);
    }
    const prefix = buildObjectKey("beats", String(beat.id), "2026-12-weekend", item.slug);
    const cover = await putPublicObject(`${prefix}-cover.png`, createReadStream(f.cover), "image/png");
    const preview = await putPublicObject(`${prefix}-preview.mp3`, createReadStream(f.preview), "audio/mpeg");
    if (!cover.url || !preview.url) throw new Error("Public media URL missing");
    const basic = `${prefix}-basic.mp3`, premium = `${prefix}-premium.zip`, exclusive = `${prefix}-exclusive.zip`;
    await putPrivateObject(basic, createReadStream(f.mp3), "audio/mpeg");
    await putPrivateObject(premium, createReadStream(f.premium), "application/zip");
    await putPrivateObject(exclusive, createReadStream(f.exclusive), "application/zip");
    const metadata = beat.metadata && typeof beat.metadata === "object" ? beat.metadata as Record<string, unknown> : {};
    await storage.updateBeat(beat.id, {
      title: item.title, genre: "R&B / Soul", description: `An original ${item.bpm} BPM instrumental by Wiz.`, bpm: item.bpm,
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
  for (const item of beats) {
    const beat = after.find((row) => row.title.toLowerCase() === item.title.toLowerCase() && row.catalogNumber === item.catalog);
    const deliverables = beat?.metadata && typeof beat.metadata === "object" ? (beat.metadata as any).deliverables : null;
    if (!beat?.imageUrl || !beat.previewUrl || beat.availabilityStatus !== "available_nonexclusive" || !["basic", "premium", "exclusive"].every((tier) => String(deliverables?.[tier] || "").startsWith("r2-private://"))) throw new Error(`Publication incomplete: ${item.title}`);
  }
  console.log(`Final public count: ${after.filter((beat) => beat.availabilityStatus !== "draft").length}`);
}
main().catch((error) => { console.error(error instanceof Error ? error.message : "Batch failed"); process.exitCode = 1; });
