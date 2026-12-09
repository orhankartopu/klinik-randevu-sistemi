import "server-only";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

export type BackupFile = { name: string; size: number; mtime: string };

const DIR = process.env.BACKUP_DIR || "/backups";
const SAFE = /^[A-Za-z0-9._-]+\.sql\.gz$/;

export function backupDir() {
  return DIR;
}

/** Mount edilmiş yedek dizinindeki .sql.gz dosyaları (en yeni önce). */
export async function listBackups(): Promise<BackupFile[]> {
  let names: string[];
  try {
    names = await readdir(DIR);
  } catch {
    return []; // dizin yok / mount edilmemiş
  }
  const files: BackupFile[] = [];
  for (const n of names) {
    if (!SAFE.test(n)) continue;
    try {
      const s = await stat(path.join(DIR, n));
      if (s.isFile()) files.push({ name: n, size: s.size, mtime: s.mtime.toISOString() });
    } catch {
      /* atla */
    }
  }
  return files.sort((a, b) => b.mtime.localeCompare(a.mtime));
}
