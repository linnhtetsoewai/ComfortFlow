export default function TimeSlider({ frames, value, onChange }) {
  return (
    <div className="rounded-3xl border border-white/10 bg-slate-950/40 p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-300">Time Slider</h3>
          <p className="text-sm text-slate-400">Simulation window across the day.</p>
        </div>
        <div className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1 text-sm text-cyan-100">{frames[value]?.label}</div>
      </div>
      <input
        type="range"
        min="0"
        max={frames.length - 1}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full accent-cyan-400"
      />
      <div className="mt-2 flex justify-between text-xs uppercase tracking-[0.18em] text-slate-500">
        {frames.map((frame) => (
          <span key={frame.label}>{frame.label}</span>
        ))}
      </div>
    </div>
  )
}

