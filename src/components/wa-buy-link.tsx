"use client";

import { useEffect, useState } from "react";
import { backupCountdown } from "./wa-utils";

export type WaBackup = {
  href: string;
  label: string;
  primaryLabel: string;
  waitSec: number;
};

function notifyIntent(plan: string | undefined, target: "primary" | "backup") {
  try {
    void fetch("/api/upgrade/intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan, target }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* abaikan */
  }
}

/**
 * Tautan WhatsApp pembelian: sebelum membuka WA, kirim "niat beli" ke server
 * (notif Telegram admin). Best-effort & tak memblok — keepalive agar request
 * tetap terkirim walau tab langsung berpindah.
 *
 * Bila `backup` diberikan: setelah tombol ditekan muncul hitung mundur; lewat `waitSec` tanpa
 * pengguna menandai "sudah dibalas", pengguna ditawari menghubungi admin cadangan.
 */
export function WaBuyLink({
  href,
  plan,
  className,
  children,
  backup,
}: {
  href: string;
  plan?: string;
  className?: string;
  children: React.ReactNode;
  backup?: WaBackup;
}) {
  const [clickedAt, setClickedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (clickedAt === null || !backup) return;
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick); // kembali dari tab WhatsApp: segarkan segera
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [clickedAt, backup]);

  function onClick() {
    notifyIntent(plan, "primary");
    if (backup) {
      const t = Date.now();
      setClickedAt(t);
      setNow(t);
    }
  }

  const state = backup && clickedAt !== null ? backupCountdown(clickedAt, Math.max(now, clickedAt), backup.waitSec) : null;

  return (
    <>
      <a href={href} target="_blank" rel="noreferrer" onClick={onClick} className={className}>
        {children}
      </a>
      {backup && state && (
        <div className="mt-2 rounded-xl border border-line bg-panel-2 p-3 text-xs leading-relaxed" role="status">
          {state.due ? (
            <>
              <p className="text-muted">
                Belum ada balasan dari {backup.primaryLabel}? Kamu bisa langsung menghubungi {backup.label}. Abaikan bila sudah dibalas.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <a
                  href={backup.href}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => notifyIntent(plan, "backup")}
                  className="rounded-lg bg-gradient-to-r from-accent-a to-accent-b px-3 py-1.5 font-semibold text-black hover:opacity-90"
                >
                  Hubungi {backup.label} →
                </a>
                <button onClick={() => setClickedAt(null)} className="rounded-lg border border-line px-3 py-1.5 text-muted hover:text-ink">
                  Sudah dibalas
                </button>
              </div>
            </>
          ) : (
            <p className="text-muted">
              Menunggu balasan {backup.primaryLabel}… Bila belum dibalas dalam <b>{state.remaining} detik</b>, kamu bisa menghubungi {backup.label}.
            </p>
          )}
        </div>
      )}
    </>
  );
}
