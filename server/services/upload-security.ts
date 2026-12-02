import { open } from "node:fs/promises";
import path from "node:path";

export type SafeUpload = { contentType: string };

const supportedTypes: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".aiff": "audio/aiff",
  ".aif": "audio/aiff",
  ".zip": "application/zip",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

function matchesSignature(extension: string, bytes: Buffer): boolean {
  const ascii = (start: number, end: number) => bytes.toString("ascii", start, end);
  switch (extension) {
    case ".mp3":
      return ascii(0, 3) === "ID3" || (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe6) === 0xe2);
    case ".wav":
      return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE";
    case ".aiff":
    case ".aif":
      return ascii(0, 4) === "FORM" && ["AIFF", "AIFC"].includes(ascii(8, 12));
    case ".zip":
      return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
    case ".jpg":
    case ".jpeg":
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case ".png":
      return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case ".webp":
      return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
    default:
      return false;
  }
}

export async function inspectUpload(filePath: string, originalName: string, allowedExtensions: readonly string[]): Promise<SafeUpload | null> {
  const extension = path.extname(originalName).toLowerCase();
  if (!allowedExtensions.includes(extension) || !supportedTypes[extension]) return null;
  const file = await open(filePath, "r");
  try {
    const bytes = Buffer.alloc(16);
    const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
    return matchesSignature(extension, bytes.subarray(0, bytesRead)) ? { contentType: supportedTypes[extension] } : null;
  } finally {
    await file.close();
  }
}
