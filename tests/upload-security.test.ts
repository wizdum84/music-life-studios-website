import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { inspectUpload } from "../server/services/upload-security";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
});

async function inspect(name: string, bytes: number[]) {
  const folder = await mkdtemp(path.join(tmpdir(), "music-life-upload-test-"));
  folders.push(folder);
  const file = path.join(folder, "upload");
  await writeFile(file, Buffer.from(bytes));
  return inspectUpload(file, name, [".mp3", ".wav", ".zip", ".png", ".jpg"]);
}

describe("upload format checks", () => {
  it("accepts supported audio, ZIP, and image signatures with a matching extension", async () => {
    expect((await inspect("track.mp3", [0x49, 0x44, 0x33, 0x04]))?.contentType).toBe("audio/mpeg");
    expect((await inspect("track.wav", [...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WAVE")]))?.contentType).toBe("audio/wav");
    expect((await inspect("stems.zip", [0x50, 0x4b, 0x03, 0x04]))?.contentType).toBe("application/zip");
    expect((await inspect("cover.png", [137, 80, 78, 71, 13, 10, 26, 10]))?.contentType).toBe("image/png");
  });

  it("rejects a renamed executable and mismatched extensions", async () => {
    expect(await inspect("track.mp3", [0x4d, 0x5a, 0x90, 0x00])).toBeNull();
    expect(await inspect("cover.jpg", [137, 80, 78, 71, 13, 10, 26, 10])).toBeNull();
    expect(await inspect("track.exe", [0x49, 0x44, 0x33])).toBeNull();
  });
});
