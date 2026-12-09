"use client";

import { useEffect, useRef } from "react";
import { loginAction } from "@/lib/actions/auth";
import { LOGIN_CSS } from "./login-css";

/* Kullanıcının animasyonlu giriş ekranı — gerçek kimlik doğrulamaya bağlı.
   "Klasik görünüme geç" çerez yazıp klasik ekranı açar (bir kullanıcının isteğiyle). */

const MARKUP = String.raw`
<main class="room" id="room">
  <div class="lamp-col">
    <svg class="lamp" viewBox="0 0 300 430" role="img" aria-label="Masa lambası">
      <defs>
        <linearGradient id="gShade" x1="0" y1="0" x2="0" y2="1"><stop class="shade-top" offset="0"/><stop class="shade-bot" offset="1"/></linearGradient>
        <linearGradient id="gCone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE0B0" stop-opacity=".5"/><stop offset=".55" stop-color="#FFD094" stop-opacity=".14"/><stop offset="1" stop-color="#FFC078" stop-opacity="0"/></linearGradient>
        <radialGradient id="gPool"><stop offset="0" stop-color="#FFE3B4" stop-opacity=".4"/><stop offset="1" stop-color="#FFD79A" stop-opacity="0"/></radialGradient>
        <radialGradient id="gBulb"><stop offset="0" stop-color="#FFF3D6" stop-opacity=".9"/><stop offset="1" stop-color="#FFD79A" stop-opacity="0"/></radialGradient>
        <filter id="soft" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="7"/></filter>
      </defs>
      <g class="lamp__light">
        <ellipse cx="150" cy="315" rx="124" ry="34" fill="url(#gPool)" filter="url(#soft)"/>
        <path d="M88,200 L212,200 L268,352 Q150,382 32,352 Z" fill="url(#gCone)" filter="url(#soft)"/>
        <ellipse cx="150" cy="200" rx="76" ry="22" fill="url(#gBulb)" filter="url(#soft)"/>
      </g>
      <ellipse class="lamp__base" cx="150" cy="308" rx="54" ry="13"/>
      <rect class="lamp__stem" x="143" y="200" width="14" height="104" rx="7"/>
      <g class="lamp__head">
        <path d="M108,104 Q150,98 192,104 L219,196 Q150,207 81,196 Z" fill="url(#gShade)"/>
        <g opacity=".13" stroke="#FFFFFF" stroke-width="1.6"><path d="M126,104 L114,199"/><path d="M150,101 L150,203"/><path d="M174,104 L186,199"/></g>
        <ellipse class="lamp__rim" cx="150" cy="198" rx="69" ry="9"/>
        <text class="shade-word word--off" x="153" y="160">KAPALI</text>
        <text class="shade-word word--on" x="153" y="161">AÇIK</text>
        <g class="pull" id="pull" role="button" tabindex="0" aria-pressed="false" aria-controls="girisKart" aria-label="Işığı aç">
          <path class="rope" id="rope" d="M196,196 C196,220 196,236 196,256"/>
          <circle class="rope-hit" id="ropeHit" cx="196" cy="258" r="24" fill="none" pointer-events="all"/>
          <ellipse class="bead" id="bead" cx="196" cy="258" rx="6.2" ry="8.4"/>
          <circle class="click-ring" id="ring" cx="196" cy="258" r="14" fill="none"/>
        </g>
      </g>
    </svg>
    <p class="hint">İPİ ÇEK</p>
  </div>

  <div class="stage" id="stage">
    <svg class="owl" id="owl" viewBox="0 0 200 176" aria-hidden="true">
      <defs>
        <linearGradient id="gBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3D4760"/><stop offset="1" stop-color="#1E2536"/></linearGradient>
        <linearGradient id="gWing" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#333D53"/><stop offset="1" stop-color="#1A2130"/></linearGradient>
        <linearGradient id="gDisc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F2F5F9"/><stop offset="1" stop-color="#D3DBE5"/></linearGradient>
      </defs>
      <path d="M62,46 L54,14 L86,34 Z" fill="url(#gBody)" stroke="#3D4760" stroke-width="4" stroke-linejoin="round"/>
      <path d="M138,46 L146,14 L114,34 Z" fill="url(#gBody)" stroke="#3D4760" stroke-width="4" stroke-linejoin="round"/>
      <ellipse cx="100" cy="82" rx="64" ry="62" fill="url(#gBody)"/>
      <ellipse cx="100" cy="112" rx="38" ry="42" fill="#A9B6C7" opacity=".9"/>
      <g fill="#8B99AC" opacity=".7"><ellipse cx="88" cy="118" rx="4" ry="2.6"/><ellipse cx="112" cy="118" rx="4" ry="2.6"/><ellipse cx="100" cy="130" rx="4" ry="2.6"/><ellipse cx="80" cy="134" rx="4" ry="2.6"/><ellipse cx="120" cy="134" rx="4" ry="2.6"/></g>
      <circle cx="76" cy="70" r="33" fill="url(#gDisc)"/>
      <circle cx="124" cy="70" r="33" fill="url(#gDisc)"/>
      <g class="owl__eyes-open">
        <circle cx="76" cy="70" r="19" fill="#232B3C"/><circle cx="124" cy="70" r="19" fill="#232B3C"/>
        <circle cx="76" cy="70" r="14" fill="#F0B268"/><circle cx="124" cy="70" r="14" fill="#F0B268"/>
        <g class="owl__pupil" id="pupilL"><circle cx="76" cy="70" r="7.5" fill="#11151F"/><circle cx="78.6" cy="67.4" r="2.6" fill="#FFFFFF"/></g>
        <g class="owl__pupil" id="pupilR"><circle cx="124" cy="70" r="7.5" fill="#11151F"/><circle cx="126.6" cy="67.4" r="2.6" fill="#FFFFFF"/></g>
      </g>
      <g class="owl__eyes-shut" stroke="#5D6B80" stroke-width="4" stroke-linecap="round" fill="none"><path d="M62,70 q14,11 28,0"/><path d="M110,70 q14,11 28,0"/></g>
      <g stroke="#3D4760" stroke-width="5" stroke-linecap="round" fill="none"><path d="M58,50 q18,-9 34,-2"/><path d="M142,50 q-18,-9 -34,-2"/></g>
      <path d="M100,80 L91,95 Q100,104 109,95 Z" fill="#E9A25E"/>
      <path d="M100,92 L94,95 Q100,101 106,95 Z" fill="#C9834A" opacity=".8"/>
      <g stroke="#E9A25E" stroke-width="4" stroke-linecap="round" fill="none">
        <path d="M84,142 v10"/><path d="M84,152 l-7,6"/><path d="M84,152 l7,6"/><path d="M84,152 v7"/>
        <path d="M116,142 v10"/><path d="M116,152 l-7,6"/><path d="M116,152 l7,6"/><path d="M116,152 v7"/>
      </g>
      <g class="owl__wing owl__wing--l">
        <path d="M48,92 C32,100 28,124 36,146 C43,160 56,157 58,143 C62,124 58,104 48,92 Z" fill="url(#gWing)"/>
        <g stroke="#4A5670" stroke-width="2.2" stroke-linecap="round" fill="none" opacity=".8"><path d="M44,110 q-6,14 -3,28"/><path d="M51,114 q-5,13 -2,26"/></g>
      </g>
      <g class="owl__wing owl__wing--r">
        <path d="M152,92 C168,100 172,124 164,146 C157,160 144,157 142,143 C138,124 142,104 152,92 Z" fill="url(#gWing)"/>
        <g stroke="#4A5670" stroke-width="2.2" stroke-linecap="round" fill="none" opacity=".8"><path d="M156,110 q6,14 3,28"/><path d="M149,114 q5,13 2,26"/></g>
      </g>
    </svg>

    <section class="card" id="girisKart">
      <div class="mark">AC</div>
      <h1 class="brand">Avrupa Cerrahi Randevu</h1>
      <p class="tagline">Baykuş nöbette</p>
      <form id="form" novalidate>
        <div class="field">
          <input id="kullanici" name="email" type="email" placeholder=" " autocomplete="username" spellcheck="false">
          <label for="kullanici">E-posta</label>
        </div>
        <div class="field">
          <input id="sifre" name="password" type="password" placeholder=" " autocomplete="current-password">
          <label for="sifre">Şifre</label>
          <button class="reveal" id="reveal" type="button" aria-label="Şifreyi göster" aria-pressed="false">
            <svg id="eyeIcon" viewBox="0 0 24 24"><path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>
        </div>
        <div class="row">
          <label class="check"><input type="checkbox" id="hatirla"><span class="box"><svg viewBox="0 0 24 24"><path d="M4 12.5 9.5 18 20 6.5"/></svg></span>Beni hatırla</label>
        </div>
        <button class="submit" id="submit" type="submit" data-busy="false"><span class="label">Giriş yap</span><span class="spinner"><i></i></span></button>
        <p class="status" id="status" role="status" aria-live="polite"></p>
      </form>
      <div class="sysbar"><i class="dot"></i> Sistem <b>çalışıyor</b> <span>•</span> Avrupa Cerrahi</div>
    </section>
    <p class="copy">© 2026 AVRUPA CERRAHİ</p>
    <button type="button" class="klasik-link" id="toKlasik">Klasik görünüme geç</button>
  </div>
</main>
`;

export function NewLogin() {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const $ = (id: string) => document.getElementById(id);
    const room = $("room") as HTMLElement;
    const stage = $("stage") as HTMLElement;
    const card = $("girisKart") as HTMLElement & { inert: boolean };
    const pull = $("pull") as unknown as SVGGElement;
    const rope = $("rope")!;
    const bead = $("bead")!;
    const hit = $("ropeHit")!;
    const ring = $("ring")!;
    const lamp = rootRef.current?.querySelector(".lamp") as SVGElement;
    const owl = $("owl") as unknown as SVGSVGElement;
    const kullanici = $("kullanici") as HTMLInputElement;
    const sifre = $("sifre") as HTMLInputElement;
    const reveal = $("reveal") as HTMLButtonElement;
    const eyeIcon = $("eyeIcon")!;
    const form = $("form") as HTMLFormElement;
    const submit = $("submit") as HTMLButtonElement;
    const statusEl = $("status") as HTMLElement;
    const pupilL = $("pupilL")!;
    const pupilR = $("pupilR")!;
    const toKlasik = $("toKlasik") as HTMLButtonElement;
    if (!room || !form) return;

    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cleanups: Array<() => void> = [];
    const on2 = (t: EventTarget, ev: string, fn: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => {
      t.addEventListener(ev, fn, o);
      cleanups.push(() => t.removeEventListener(ev, fn, o));
    };

    /* ---- ip (anahtar) ---- */
    const ANCHOR = { x: 196, y: 196 };
    const REST = { y: 258 };
    const MAX = 74, DETENT = 30, k = 210, c = 8.4;
    let by = 0, vy = 0, dragging = false, dragStart = 0, startBy = 0, moved = 0, on = false;
    const scale = () => 430 / (lamp.getBoundingClientRect().height || 430);
    function draw() {
      const y = REST.y + by;
      bead.setAttribute("cy", String(y));
      hit.setAttribute("cy", String(y));
      ring.setAttribute("cy", String(y));
      const bow = 2 + by * 0.05;
      rope.setAttribute("d", `M${ANCHOR.x},${ANCHOR.y} C${ANCHOR.x + bow},${ANCHOR.y + (y - ANCHOR.y) * 0.35} ${ANCHOR.x + bow},${ANCHOR.y + (y - ANCHOR.y) * 0.7} ${ANCHOR.x},${y - 8}`);
    }
    let raf: number | null = null, lastT = 0;
    function tick(t: number) {
      if (!lastT) lastT = t;
      const dt = Math.min((t - lastT) / 1000, 1 / 30);
      lastT = t;
      vy += (-k * by - c * vy) * dt;
      by += vy * dt;
      draw();
      if (Math.abs(by) > 0.15 || Math.abs(vy) > 0.15) raf = requestAnimationFrame(tick);
      else { by = 0; vy = 0; lastT = 0; raf = null; draw(); }
    }
    function spring() { if (reduced) { by = 0; vy = 0; draw(); return; } lastT = 0; if (!raf) raf = requestAnimationFrame(tick); }
    function toggle(force?: boolean) {
      on = typeof force === "boolean" ? force : !on;
      room.classList.toggle("is-on", on);
      card.inert = !on;
      pull.setAttribute("aria-pressed", String(on));
      pull.setAttribute("aria-label", on ? "Işığı kapat" : "Işığı aç");
      ring.classList.remove("ping"); void (ring as HTMLElement).offsetWidth; ring.classList.add("ping");
      if (on) setTimeout(() => kullanici.focus({ preventScroll: true }), 260);
      else stage.classList.remove("is-shy", "is-peek");
    }
    on2(pull, "pointerdown", ((e: PointerEvent) => {
      dragging = true; moved = 0; dragStart = e.clientY; startBy = by;
      if (raf) { cancelAnimationFrame(raf); raf = null; lastT = 0; }
      pull.setPointerCapture?.(e.pointerId); e.preventDefault();
    }) as EventListener);
    on2(window, "pointermove", ((e: PointerEvent) => {
      if (!dragging) return;
      const d = (e.clientY - dragStart) * scale();
      moved = Math.max(moved, Math.abs(d));
      by = Math.max(-6, Math.min(MAX, startBy + d)); vy = 0; draw();
    }) as EventListener);
    const up = () => {
      if (!dragging) return;
      dragging = false;
      if (moved < 6) { by = DETENT + 10; toggle(); }
      else if (by >= DETENT) toggle();
      vy = 0; spring();
    };
    on2(window, "pointerup", up); on2(window, "pointercancel", up);
    on2(pull, "keydown", ((e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); by = DETENT + 8; draw(); toggle(); vy = 0; spring(); }
    }) as EventListener);
    draw(); card.inert = true;

    /* ---- baykuş ---- */
    const RAD = 4.6;
    let pxx = 0, pyy = 0, tx = 0, ty = 0;
    function look(cx0: number, cy0: number) {
      const box = owl.getBoundingClientRect();
      const cx = box.left + box.width / 2, cy = box.top + box.height * 0.4;
      const dx = cx0 - cx, dy = cy0 - cy, len = Math.hypot(dx, dy) || 1, f = Math.min(len, 260) / 260;
      tx = (dx / len) * RAD * f; ty = (dy / len) * RAD * f;
    }
    on2(window, "pointermove", ((e: PointerEvent) => look(e.clientX, e.clientY)) as EventListener);
    [kullanici, sifre].forEach((el) => {
      on2(el, "focus", () => { const b = el.getBoundingClientRect(); look(b.left + b.width * 0.25, b.top + b.height / 2); });
      on2(el, "input", () => { const b = el.getBoundingClientRect(); look(b.left + Math.min(b.width * 0.9, 36 + el.value.length * 9), b.top + b.height / 2); });
    });
    let eyeRaf = 0;
    (function eyeLoop() {
      pxx += (tx - pxx) * 0.18; pyy += (ty - pyy) * 0.18;
      const t = `translate(${pxx.toFixed(2)} ${pyy.toFixed(2)})`;
      pupilL.setAttribute("transform", t); pupilR.setAttribute("transform", t);
      eyeRaf = requestAnimationFrame(eyeLoop);
    })();
    cleanups.push(() => cancelAnimationFrame(eyeRaf));
    function wingState() {
      const focused = document.activeElement === sifre;
      const hidden = sifre.type === "password";
      stage.classList.toggle("is-shy", focused && hidden);
      stage.classList.toggle("is-peek", focused && !hidden);
    }
    on2(sifre, "focus", wingState);
    on2(sifre, "blur", () => setTimeout(wingState, 0));

    /* ---- şifre göster ---- */
    on2(reveal, "mousedown", ((e: Event) => e.preventDefault()) as EventListener);
    on2(reveal, "click", () => {
      const acik = sifre.type === "text";
      sifre.type = acik ? "password" : "text";
      reveal.setAttribute("aria-pressed", String(!acik));
      reveal.setAttribute("aria-label", acik ? "Şifreyi göster" : "Şifreyi gizle");
      eyeIcon.innerHTML = acik
        ? '<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'
        : '<path d="M3 3l18 18"/><path d="M10.6 6.1A9.9 9.9 0 0 1 12 6c6.2 0 10 6 10 6a17 17 0 0 1-3.2 3.8"/><path d="M6.6 7.6A16.8 16.8 0 0 0 2 12s3.8 6.5 10 6.5c1.6 0 3-.3 4.2-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>';
      sifre.focus({ preventScroll: true }); wingState();
    });

    /* ---- GERÇEK giriş ---- */
    on2(form, "submit", (async (e: Event) => {
      e.preventDefault();
      if (submit.dataset.busy === "true") return;
      const email = kullanici.value.trim();
      const pass = sifre.value;
      if (!email || !pass) {
        statusEl.textContent = "E-posta ve şifre gerekli";
        statusEl.classList.add("show", "err");
        (!email ? kullanici : sifre).focus();
        return;
      }
      statusEl.classList.remove("err");
      submit.dataset.busy = "true";
      statusEl.textContent = "Giriş yapılıyor...";
      statusEl.classList.add("show");
      try {
        const fd = new FormData();
        fd.set("email", email);
        fd.set("password", pass);
        const res = await loginAction({}, fd);
        if (res && res.error) {
          submit.dataset.busy = "false";
          statusEl.textContent = res.error;
          statusEl.classList.add("show", "err");
        }
        // başarı → loginAction sunucudan yönlendirir
      } catch {
        submit.dataset.busy = "false";
        statusEl.textContent = "Bağlantı hatası, tekrar deneyin";
        statusEl.classList.add("show", "err");
      }
    }) as EventListener);

    /* ---- klasik görünüme geç ---- */
    on2(toKlasik, "click", () => {
      document.cookie = "giris_klasik=1; path=/; max-age=31536000; samesite=lax";
      window.location.href = "/giris";
    });

    return () => { cleanups.forEach((f) => f()); if (raf) cancelAnimationFrame(raf); };
  }, []);

  return (
    <div className="acgiris">      <style dangerouslySetInnerHTML={{ __html: LOGIN_CSS }} />
      <div ref={rootRef} dangerouslySetInnerHTML={{ __html: MARKUP }} />
    </div>
  );
}
