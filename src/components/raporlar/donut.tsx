type Segment = { label: string; value: number; color: string };

export function Donut({
  segments,
  size = 200,
  thickness = 26,
}: {
  segments: Segment[];
  size?: number;
  thickness?: number;
}) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const center = size / 2;

  let offset = 0;
  const arcs = segments.map((s) => {
    const frac = total > 0 ? s.value / total : 0;
    const len = frac * c;
    const arc = {
      ...s,
      dash: `${len} ${c - len}`,
      dashOffset: -offset,
    };
    offset += len;
    return arc;
  });

  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:justify-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={center}
            cy={center}
            r={r}
            fill="none"
            stroke="#eef1f6"
            strokeWidth={thickness}
          />
          {total > 0 &&
            arcs.map((a, i) => (
              <circle
                key={i}
                cx={center}
                cy={center}
                r={r}
                fill="none"
                stroke={a.color}
                strokeWidth={thickness}
                strokeDasharray={a.dash}
                strokeDashoffset={a.dashOffset}
                strokeLinecap="butt"
              />
            ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-bold text-slate-800">{total}</span>
          <span className="text-xs text-slate-400">Toplam</span>
        </div>
      </div>

      <ul className="space-y-2.5">
        {segments.map((s) => (
          <li key={s.label} className="flex items-center gap-2.5">
            <span
              className="h-3 w-3 rounded-full"
              style={{ backgroundColor: s.color }}
            />
            <span className="text-sm font-semibold text-slate-700">
              {s.value}
            </span>
            <span className="text-sm text-slate-400">{s.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
