import { describe, it, expect, vi, beforeEach } from "vitest";
import { backupCountdown, normalizeWaNumber, waConfig, waUrl } from "@/components/wa-utils";

describe("normalizeWaNumber", () => {
  it.each([
    ["6281234567890", "6281234567890"],
    ["+62 812-3456-7890", "6281234567890"],
    ["081234567890", "6281234567890"], // awalan 0 -> 62
    ["(0812) 3456 7890", "6281234567890"],
    ["  628123456789  ", "628123456789"],
  ])("%s -> %s", (raw, expected) => {
    expect(normalizeWaNumber(raw)).toBe(expected);
  });
  it.each([undefined, "", "abc", "12345", "1".repeat(16), "+"])("tak valid -> '' (%s)", (raw) => {
    expect(normalizeWaNumber(raw as string | undefined)).toBe("");
  });
});

describe("waConfig", () => {
  const base = { ZALTR_WA_ADMIN: "6281111111111" };

  it("tanpa cadangan: backup kosong, bawaan label & 60 dtk", () => {
    const c = waConfig(base);
    expect(c).toEqual({ primary: "6281111111111", backup: "", primaryLabel: "Admin 2", backupLabel: "Admin 1", waitSec: 60 });
  });

  it("dengan cadangan & label kustom", () => {
    const c = waConfig({ ...base, ZALTR_WA_BACKUP: "0822 2222 2222", ZALTR_WA_ADMIN_LABEL: "Bu Ani", ZALTR_WA_BACKUP_LABEL: "Pak Budi" });
    expect(c.backup).toBe("6282222222222");
    expect([c.primaryLabel, c.backupLabel]).toEqual(["Bu Ani", "Pak Budi"]);
  });

  it("cadangan yang sama dengan utama diabaikan (bukan cadangan); format berbeda tapi nomor sama juga", () => {
    expect(waConfig({ ...base, ZALTR_WA_BACKUP: "6281111111111" }).backup).toBe("");
    expect(waConfig({ ...base, ZALTR_WA_BACKUP: "081111111111" }).backup).toBe("");
  });

  it("cadangan tak valid diabaikan, utama tak valid -> kosong", () => {
    expect(waConfig({ ...base, ZALTR_WA_BACKUP: "abc" }).backup).toBe("");
    expect(waConfig({ ZALTR_WA_ADMIN: "xx" }).primary).toBe("");
  });

  it.each([
    ["30", 30],
    ["5", 15], // batas bawah
    ["9999", 600], // batas atas
    ["abc", 60],
    ["0", 60],
    ["-10", 60],
    [undefined, 60],
    ["45.6", 46],
  ])("ZALTR_WA_BACKUP_AFTER_SEC=%s -> %s dtk", (raw, expected) => {
    expect(waConfig({ ...base, ZALTR_WA_BACKUP_AFTER_SEC: raw }).waitSec).toBe(expected);
  });

  it("label dibersihkan: spasi dirapikan, dipotong 40 karakter, kosong -> bawaan", () => {
    expect(waConfig({ ...base, ZALTR_WA_ADMIN_LABEL: "  Bu   Ani  " }).primaryLabel).toBe("Bu Ani");
    expect(waConfig({ ...base, ZALTR_WA_ADMIN_LABEL: "x".repeat(100) }).primaryLabel).toHaveLength(40);
    expect(waConfig({ ...base, ZALTR_WA_ADMIN_LABEL: "   " }).primaryLabel).toBe("Admin 2");
  });
});

describe("waUrl", () => {
  it("meng-encode teks, termasuk baris baru dan karakter khusus", () => {
    const u = waUrl("6281", "Halo & salam\nBaris 2 ?x=1");
    expect(u).toBe("https://wa.me/6281?text=Halo%20%26%20salam%0ABaris%202%20%3Fx%3D1");
  });
});

describe("backupCountdown", () => {
  const t0 = 1_000_000;
  it("belum jatuh tempo: sisa detik dibulatkan ke atas", () => {
    expect(backupCountdown(t0, t0, 60)).toEqual({ due: false, remaining: 60 });
    expect(backupCountdown(t0, t0 + 1, 60)).toEqual({ due: false, remaining: 60 });
    expect(backupCountdown(t0, t0 + 59_001, 60)).toEqual({ due: false, remaining: 1 });
  });
  it("tepat 60 dtk dan sesudahnya: jatuh tempo, sisa 0 (tak negatif)", () => {
    expect(backupCountdown(t0, t0 + 60_000, 60)).toEqual({ due: true, remaining: 0 });
    expect(backupCountdown(t0, t0 + 999_999, 60)).toEqual({ due: true, remaining: 0 });
  });
  it("tab di latar ditinggal lama lalu dibuka: langsung jatuh tempo (berbasis jam, bukan hitungan tick)", () => {
    expect(backupCountdown(t0, t0 + 5 * 60_000, 60).due).toBe(true);
  });
  it("waitSec berbeda dihormati", () => {
    expect(backupCountdown(t0, t0 + 20_000, 30)).toEqual({ due: false, remaining: 10 });
  });
});

describe("POST /api/upgrade/intent: notifikasi Telegram", () => {
  const h = vi.hoisted(() => ({ notify: vi.fn(), rate: vi.fn(async (..._a: unknown[]) => ({ ok: true })) }));
  vi.mock("@/server/notify", () => ({ notifyTelegram: h.notify }));
  vi.mock("@/server/ratelimit", () => ({ rateLimit: h.rate }));
  vi.mock("@/server/auth", () => ({
    guarded: (fn: (...a: unknown[]) => Promise<Response>) => fn,
    requireUser: async () => ({ id: "u1", name: "Budi", email: "b@x.test", plan: "free", creditBalance: 0 }),
  }));

  beforeEach(() => vi.clearAllMocks());

  const call = async (body: unknown) => {
    const { POST } = await import("@/app/api/upgrade/intent/route");
    return POST(new Request("http://t/api/upgrade/intent", { method: "POST", body: JSON.stringify(body) }));
  };

  it("klik utama: pesan 'INGIN BELI KREDIT', kunci cooldown tanpa akhiran b", async () => {
    await call({ plan: "plus" });
    const [text, opts] = h.notify.mock.calls[0];
    expect(text).toContain("INGIN BELI KREDIT");
    expect(text).not.toContain("CADANGAN");
    expect(opts.key).toBe("upint:u1:plus");
    expect(h.rate.mock.calls[0][0]).toBe("upint:u1");
  });

  it("klik cadangan: pesan khusus, kunci & kuota rate-limit TERPISAH dari klik utama", async () => {
    await call({ plan: "plus", target: "backup" });
    const [text, opts] = h.notify.mock.calls[0];
    expect(text).toContain("PINDAH KE ADMIN CADANGAN");
    expect(text).toContain("Mohon segera dibalas");
    expect(opts.key).toBe("upintb:u1:plus");
    expect(h.rate.mock.calls[0][0]).toBe("upintb:u1");
  });

  it("target tak dikenal -> payload ditolak, dianggap klik utama tanpa paket (tak melempar galat)", async () => {
    const r = await call({ plan: "plus", target: "hacker" });
    expect(r.status).toBe(200);
    expect(h.notify.mock.calls[0][0]).toContain("INGIN BELI KREDIT");
    expect(h.notify.mock.calls[0][0]).toContain("tanya umum");
  });

  it("melebihi batas -> diam-diam diabaikan, tanpa notifikasi", async () => {
    h.rate.mockResolvedValueOnce({ ok: false });
    const r = await call({ target: "backup" });
    expect(r.status).toBe(200);
    expect(h.notify).not.toHaveBeenCalled();
  });
});
