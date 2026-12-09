"use client";

import { useEffect, useRef } from "react";

/** Tek bir PQRST kalp atışı şekli — x, atım döngüsü içinde [0..1] konumu. */
function beat(x: number): number {
  let y = 0;
  y += 0.09 * Math.exp(-(((x - 0.16) / 0.028) ** 2));
  y -= 0.06 * Math.exp(-(((x - 0.3) / 0.012) ** 2));
  y += 1.0 * Math.exp(-(((x - 0.34) / 0.011) ** 2));
  y -= 0.22 * Math.exp(-(((x - 0.385) / 0.016) ** 2));
  y += 0.2 * Math.exp(-(((x - 0.6) / 0.05) ** 2));
  return y;
}

/**
 * Canlı nabız (EKG) izi — canvas tabanlı, durum rengine göre değişir.
 * Sistem "Sorun Var" ise atım deseni aynı kalır (gerçek EKG bozulmaz), yalnız
 * renk kırmızıya döner — bu, izleyicinin "sinyal aynı, durum kötü" okumasını sağlar.
 */
export function EcgCanvas({ color, glowColor }: { color: string; glowColor: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let W = 0;
    let H = 0;

    function resize() {
      if (!canvas) return;
      const r = canvas.getBoundingClientRect();
      W = r.width;
      H = r.height;
      // Konteyner henüz layout almadıysa (ör. mobilde ilk boyama, font/CSS gecikmesi)
      // 0 genişlikte canvas.width=0 olur; shadowBlur ile stroke() bu durumda
      // bazı mobil tarayıcılarda "getImageData: source width is 0" ile SAYFAYI ÇÖKERTİR.
      if (W <= 0 || H <= 0) return;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();

    // Konteynerin GERÇEK boyutu window 'resize' olayı olmadan da değişebilir
    // (ör. font/CSS geç yüklenip layout ilk paint'ten SONRA oturursa) —
    // ResizeObserver bunu window resize'dan çok daha güvenilir yakalar.
    const ro = new ResizeObserver(() => resize());
    ro.observe(canvas);

    const speed = 90;
    const beatPx = 300;
    let offset = 0;
    let last = performance.now();
    let raf = 0;

    function drawPath(mid: number, amp: number) {
      const pts: Array<[number, number]> = [];
      for (let px = 0; px <= W; px += 2) {
        const t = ((px + offset) % beatPx) / beatPx;
        pts.push([px, mid - beat(t) * amp]);
      }
      return pts;
    }

    function frame(now: number) {
      const dt = (now - last) / 1000;
      last = now;
      if (W <= 0 || H <= 0) {
        raf = requestAnimationFrame(frame);
        return;
      }
      offset += speed * dt;
      if (offset > beatPx) offset -= beatPx;

      ctx!.clearRect(0, 0, W, H);
      const mid = H * 0.56;
      const amp = H * 0.34;
      ctx!.lineJoin = "round";
      ctx!.lineCap = "round";
      const pts = drawPath(mid, amp);

      ctx!.beginPath();
      pts.forEach((p, i) => (i ? ctx!.lineTo(p[0], p[1]) : ctx!.moveTo(p[0], p[1])));
      ctx!.strokeStyle = glowColor;
      ctx!.lineWidth = 9;
      ctx!.shadowColor = glowColor;
      ctx!.shadowBlur = 18;
      ctx!.stroke();

      ctx!.beginPath();
      pts.forEach((p, i) => (i ? ctx!.lineTo(p[0], p[1]) : ctx!.moveTo(p[0], p[1])));
      ctx!.strokeStyle = color;
      ctx!.lineWidth = 2;
      ctx!.shadowBlur = 8;
      ctx!.stroke();
      ctx!.shadowBlur = 0;

      const lead = pts[pts.length - 1];
      if (lead) {
        ctx!.beginPath();
        ctx!.arc(lead[0], lead[1], 4.5, 0, Math.PI * 2);
        ctx!.fillStyle = "#eafff9";
        ctx!.shadowColor = color;
        ctx!.shadowBlur = 16;
        ctx!.fill();
        ctx!.shadowBlur = 0;
      }
      raf = requestAnimationFrame(frame);
    }

    if (reduce) {
      if (W > 0 && H > 0) {
        ctx.clearRect(0, 0, W, H);
        const mid = H * 0.56;
        const amp = H * 0.34;
        const pts = drawPath(mid, amp);
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else {
      raf = requestAnimationFrame(frame);
    }

    return () => {
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [color, glowColor]);

  return <canvas ref={canvasRef} style={{ display: "block", width: "100%", height: "100%" }} />;
}
