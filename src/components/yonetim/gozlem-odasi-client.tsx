"use client";

import { useEffect, useState, useTransition } from "react";
import { CheckCircle2, Circle, ChevronsUpDown, Armchair, Clock, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { setRoomStatus } from "@/lib/actions/rooms";
import type { RoomRow, RoomStatus } from "@/lib/data/rooms";
import styles from "./gozlem-odasi.module.css";

// Kroki üzerindeki sabit oda konumları (yüzde). Kullanıcı onaylı yerleşim.
const POS: Record<number, { top: number; left: number; w: number; h: number }> = {
  1: { top: 9, left: 74, w: 19, h: 20 },
  2: { top: 40, left: 74, w: 19, h: 20 },
  3: { top: 71, left: 74, w: 19, h: 20 },
  4: { top: 6, left: 38, w: 11, h: 12 },
  5: { top: 6, left: 51, w: 11, h: 12 },
  6: { top: 9, left: 7, w: 19, h: 20 },
  7: { top: 40, left: 7, w: 19, h: 20 },
  8: { top: 71, left: 7, w: 19, h: 20 },
};
const ELEV = { top: 22, left: 37, w: 26, h: 32 };

// Hasta alınmayan odalar (bekleme odası vb.) — tıklanamaz, sayıma girmez
const WAITING = new Set<number>([6]);

function pct(p: { top: number; left: number; w: number; h: number }) {
  return { top: `${p.top}%`, left: `${p.left}%`, width: `${p.w}%`, height: `${p.h}%` };
}

function hhmm(d: Date | string | null): string {
  if (!d) return "";
  const dt = typeof d === "string" ? new Date(d) : d;
  if (isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
}

// Bugün, seçilen saat için (HH:00) tarih üret
function isoForHour(h: number): string {
  const d = new Date();
  d.setHours(h, 0, 0, 0);
  return d.toISOString();
}

function futureHours(): number[] {
  const start = new Date().getHours() + 1;
  const list: number[] = [];
  for (let h = start; h <= 21; h++) list.push(h);
  return list;
}

export function GozlemOdasiClient({
  initialRooms,
  canEdit,
}: {
  initialRooms: RoomRow[];
  canEdit: boolean;
}) {
  const [rooms, setRooms] = useState<RoomRow[]>(initialRooms);
  const [, startTransition] = useTransition();
  const [clock, setClock] = useState("");
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [pickHours, setPickHours] = useState(false);

  const refresh = async () => {
    try {
      const r = await fetch("/api/rooms", { cache: "no-store" });
      if (r.ok) {
        const d = await r.json();
        if (Array.isArray(d.rooms)) setRooms(d.rooms);
      }
    } catch {
      /* sessiz */
    }
  };

  // Canlı senkron: 12 sn'de bir durumu tazele (herkes aynı anlık durumu görür)
  useEffect(() => {
    const iv = setInterval(refresh, 12000);
    return () => clearInterval(iv);
  }, []);

  // Saat
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setClock(
        now.toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" }) +
          " · " +
          now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }),
      );
    };
    tick();
    const iv = setInterval(tick, 30000);
    return () => clearInterval(iv);
  }, []);

  const activeRooms = rooms.filter((r) => !WAITING.has(r.id));
  const busy = activeRooms.filter((r) => r.status === "dolu").length;
  const blocked = activeRooms.filter((r) => r.status === "bloke").length;
  const free = activeRooms.filter((r) => r.status === "bos").length;

  function closeMenu() {
    setMenuFor(null);
    setPickHours(false);
  }

  function apply(id: number, status: RoomStatus, untilISO?: string) {
    // İyimser: hemen çevir
    setRooms((prev) =>
      prev.map((r) =>
        r.id === id
          ? { ...r, status, blockedUntil: untilISO ? new Date(untilISO) : null }
          : r,
      ),
    );
    closeMenu();
    startTransition(async () => {
      const res = await setRoomStatus(id, status, untilISO);
      if (res.error) await refresh(); // hata: sunucu gerçeğine dön
    });
  }

  const menuRoom = menuFor != null ? rooms.find((r) => r.id === menuFor) : null;

  return (
    <div className={styles.wrap}>
      <PageHeader title="Gözlem Odası" subtitle="Odaların anlık doluluk krokisi · canlı" />

      <div className={styles.stats}>
        <div className={styles.stat}>
          <div className={`${styles.sw} ${styles.swAll}`}>{activeRooms.length}</div>
          <div>
            <div className={styles.sn}>{activeRooms.length}</div>
            <div className={styles.sl}>Toplam oda</div>
          </div>
        </div>
        <div className={styles.stat}>
          <div className={`${styles.sw} ${styles.swFree}`}>
            <CheckCircle2 size={17} />
          </div>
          <div>
            <div className={styles.sn}>{free}</div>
            <div className={styles.sl}>Boş</div>
          </div>
        </div>
        <div className={styles.stat}>
          <div className={`${styles.sw} ${styles.swBusy}`}>
            <Circle size={13} fill="currentColor" />
          </div>
          <div>
            <div className={styles.sn}>{busy}</div>
            <div className={styles.sl}>Dolu</div>
          </div>
        </div>
        <div className={styles.stat}>
          <div className={`${styles.sw} ${styles.swBlock}`}>
            <Clock size={16} />
          </div>
          <div>
            <div className={styles.sn}>{blocked}</div>
            <div className={styles.sl}>Bloke</div>
          </div>
        </div>
        <span className={styles.roChip}>{clock}</span>
      </div>

      <div className={styles.plan}>
        <span className={styles.planTag}>Kat Planı</span>

        {/* Asansör (arka) */}
        <div className={styles.elevator} style={pct(ELEV)}>
          <ChevronsUpDown size={22} style={{ opacity: 0.7 }} />
          <span className={styles.en}>Asansör</span>
        </div>

        {/* Odalar */}
        {rooms.map((r) => {
          const p = POS[r.id];
          if (!p) return null;

          // Bekleme odası: hasta alınmıyor, tıklanamaz, nötr görünüm
          if (WAITING.has(r.id)) {
            return (
              <div
                key={r.id}
                className={`${styles.room} ${styles.waiting}`}
                style={pct(p)}
                aria-label="Bekleme odası"
              >
                <Armchair size={18} style={{ opacity: 0.75 }} />
                <span className={styles.rn}>Bekleme</span>
                <span className={styles.ws}>Hasta alınmaz</span>
              </div>
            );
          }

          const cls = `${styles.room} ${
            r.status === "dolu" ? styles.busy : r.status === "bloke" ? styles.blocked : styles.free
          } ${canEdit ? styles.editable : ""}`;
          const statusText =
            r.status === "dolu" ? "Dolu" : r.status === "bloke" ? `Bloke · ${hhmm(r.blockedUntil)}` : "Boş";
          const label = (
            <>
              <span className={styles.rn}>Oda</span>
              <span className={styles.rs}>{statusText}</span>
            </>
          );
          return canEdit ? (
            <button
              key={r.id}
              type="button"
              className={cls}
              style={pct(p)}
              onClick={() => {
                setMenuFor(r.id);
                setPickHours(false);
              }}
            >
              {label}
            </button>
          ) : (
            <div
              key={r.id}
              className={cls}
              style={pct(p)}
              aria-label={`Oda ${statusText}`}
            >
              {label}
            </div>
          );
        })}
      </div>

      <p className={styles.hint}>
        {canEdit ? (
          <>
            Odaya <b>dokun</b> → Boş / Dolu / Bloke seç. Yeşil = <b>boş</b>, Kırmızı = <b>dolu</b>,
            Turuncu = <b>bloke</b> (seçilen saatte otomatik boşalır).
          </>
        ) : (
          <>
            Yeşil = <b>boş</b> (hasta çıkabilir), Kırmızı = <b>dolu</b>, Turuncu = <b>bloke</b>. Durumu
            hemşire güncelliyor.
          </>
        )}
      </p>

      {/* Durum seçim menüsü */}
      {menuRoom && (
        <div className={styles.backdrop} onClick={closeMenu}>
          <div className={styles.sheet} onClick={(e) => e.stopPropagation()}>
            <div className={styles.sheetHead}>
              <span>Oda durumu</span>
              <button type="button" className={styles.sheetX} onClick={closeMenu} aria-label="Kapat">
                <X size={18} />
              </button>
            </div>

            {!pickHours ? (
              <div className={styles.opts}>
                <button
                  type="button"
                  className={`${styles.opt} ${styles.optFree}`}
                  onClick={() => apply(menuRoom.id, "bos")}
                >
                  <CheckCircle2 size={18} /> Boş
                </button>
                <button
                  type="button"
                  className={`${styles.opt} ${styles.optBusy}`}
                  onClick={() => apply(menuRoom.id, "dolu")}
                >
                  <Circle size={13} fill="currentColor" /> Dolu
                </button>
                <button
                  type="button"
                  className={`${styles.opt} ${styles.optBlock}`}
                  onClick={() => setPickHours(true)}
                >
                  <Clock size={17} /> Bloke — saat seç
                </button>
              </div>
            ) : (
              <div className={styles.times}>
                <div className={styles.timesLabel}>Hangi saate kadar bloke?</div>
                <div className={styles.timeGrid}>
                  {futureHours().map((h) => (
                    <button
                      key={h}
                      type="button"
                      className={styles.timeBtn}
                      onClick={() => apply(menuRoom.id, "bloke", isoForHour(h))}
                    >
                      {String(h).padStart(2, "0")}:00
                    </button>
                  ))}
                  {futureHours().length === 0 && (
                    <span className={styles.timesLabel}>Bugün için uygun saat kalmadı.</span>
                  )}
                </div>
                <button type="button" className={styles.backBtn} onClick={() => setPickHours(false)}>
                  ← Geri
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
