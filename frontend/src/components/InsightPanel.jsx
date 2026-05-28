export default function InsightPanel({ summary, comfortSamples }) {
  const coolest = comfortSamples.reduce((best, sample) => (sample.comfort_flow_index > best.comfort_flow_index ? sample : best), comfortSamples[0])
  const hottest = comfortSamples.reduce((best, sample) => (sample.comfort_flow_index < best.comfort_flow_index ? sample : best), comfortSamples[0])

  return (
    <div className="grid gap-4">
      <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
        <p className="text-xs uppercase tracking-[0.24em] text-slate-400">Primary heat risk</p>
        <p className="mt-2 text-lg font-semibold text-white">{summary.peak_heat_trap}</p>
      </div>
      <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
        <p className="text-xs uppercase tracking-[0.24em] text-slate-400">Best refuge</p>
        <p className="mt-2 text-lg font-semibold text-white">{summary.best_refuge}</p>
      </div>
      <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
        <p className="text-xs uppercase tracking-[0.24em] text-slate-400">Dominant risk</p>
        <p className="mt-2 text-lg font-semibold text-white">{summary.dominant_risk}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-emerald-400/15 bg-emerald-400/10 p-4">
          <p className="text-xs uppercase tracking-[0.24em] text-emerald-200/80">Comfort peak</p>
          <p className="mt-2 text-base font-semibold text-white">{coolest?.feature_id}</p>
          <p className="text-sm text-slate-300">{coolest?.classification}</p>
        </div>
        <div className="rounded-2xl border border-rose-400/15 bg-rose-400/10 p-4">
          <p className="text-xs uppercase tracking-[0.24em] text-rose-200/80">Stress peak</p>
          <p className="mt-2 text-base font-semibold text-white">{hottest?.feature_id}</p>
          <p className="text-sm text-slate-300">{hottest?.classification}</p>
        </div>
      </div>
    </div>
  )
}

