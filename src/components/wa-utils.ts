/**
 * Konfigurasi WhatsApp admin: nomor utama + nomor cadangan opsional.
 *
 * tautan wa.me hanya membuka WhatsApp di perangkat pengguna — server tak bisa tahu apakah admin sudah
 * membalas. Karena itu pengalihan dilakukan di sisi halaman: setelah pengguna menekan tombol WA utama,
 * muncul hitung mundur; bila lewat ZALTR_WA_BACKUP_AFTER_SEC (bawaan 60 dtk) pengguna ditawari tombol
 * untuk menghubungi nomor cadangan.
 */

export type WaConfig = {
  primary: string;
  backup: string; // kosong = tak ada cadangan
  primaryLabel: string;
  backupLabel: string;
  waitSec: number;
};

/** Hanya angka; awalan 0 jadi 62 (Indonesia); wajib 8–15 digit (batas E.164), selain itu dianggap tak valid (""). */
export function normalizeWaNumber(raw: string | undefined): string {
  let d = (raw ?? "").replace(/[^0-9]/g, "");
  if (d.startsWith("0")) d = "62" + d.slice(1);
  return d.length >= 8 && d.length <= 15 ? d : "";
}

export function waConfig(env: Record<string, string | undefined> = process.env): WaConfig {
  const primary = normalizeWaNumber(env.ZALTR_WA_ADMIN);
  let backup = normalizeWaNumber(env.ZALTR_WA_BACKUP);
  if (backup === primary) backup = ""; // nomor sama bukan cadangan
  const wait = Number(env.ZALTR_WA_BACKUP_AFTER_SEC);
  const waitSec = Number.isFinite(wait) && wait > 0 ? Math.min(600, Math.max(15, Math.round(wait))) : 60;
  const clean = (s: string | undefined, fallback: string) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, 40) || fallback;
  return {
    primary,
    backup,
    primaryLabel: clean(env.ZALTR_WA_ADMIN_LABEL, "Admin 2"),
    backupLabel: clean(env.ZALTR_WA_BACKUP_LABEL, "Admin 1"),
    waitSec,
  };
}

export function waUrl(number: string, text: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

/** Sisa detik & apakah tawaran cadangan sudah jatuh tempo (berdasar jam, bukan hitungan interval, agar tab latar tak melenceng). */
export function backupCountdown(clickedAt: number, now: number, waitSec: number): { due: boolean; remaining: number } {
  const remaining = Math.max(0, Math.ceil((clickedAt + waitSec * 1000 - now) / 1000));
  return { due: remaining === 0, remaining };
}
