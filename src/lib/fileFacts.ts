/** Size, date and "new" tag of a file on disk, worded as the PHP format:: helpers did. */
import { statSync } from "node:fs";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export interface FileFacts {
  bytes: number;
  /** Ready to print; "—" when the file can't be read. */
  size: string;
  date: string;
  isNew: boolean;
}

/** "12 B", "1.5 KB"; "—" for nothing. */
export function formatSize(bytes: number): string {
  if (bytes <= 0) return "—";
  let size = bytes;
  let unit = "B";
  for (const larger of ["KB", "MB", "GB"]) {
    if (size < 1024) break;
    size /= 1024;
    unit = larger;
  }
  return `${size.toFixed(unit === "B" ? 0 : 1)} ${unit}`;
}

/** "Apr 16, 2021 – 18:08", local time. */
export function formatDate(date: Date): string {
  const day = date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return `${day} – ${date.toTimeString().slice(0, 5)}`;
}

/** Size alone, for totals; 0 when the file can't be read. */
export function bytesOf(abs: string): number {
  try {
    return statSync(abs).size;
  } catch {
    return 0;
  }
}

/** One stat per file; a file that can't be read shows dashes, it never stops the build. */
export function facts(abs: string): FileFacts {
  try {
    const { size, mtime } = statSync(abs);
    return {
      bytes: size,
      size: formatSize(size),
      date: formatDate(mtime),
      isNew: Date.now() - mtime.getTime() < WEEK_MS,
    };
  } catch {
    return { bytes: 0, size: "—", date: "—", isNew: false };
  }
}
