export default function TreeROIPanel({ treeRoi }) {
  return (
    <div className="grid gap-3">
      {treeRoi.map((item) => (
        <div key={item.zone_id} className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-semibold text-white">{item.label}</p>
              <p className="mt-1 text-sm text-slate-400">{item.placement_reason}</p>
            </div>
            <div className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-sm font-semibold text-emerald-100">
              {item.thermal_roi_score.toFixed(2)}
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-slate-500">UTCI reduction</dt>
              <dd className="text-slate-100">{item.utci_reduction_c.toFixed(1)} C</dd>
            </div>
            <div>
              <dt className="text-slate-500">Comfort hours</dt>
              <dd className="text-slate-100">{item.comfort_hours_added.toFixed(1)} h</dd>
            </div>
            <div>
              <dt className="text-slate-500">Wind penalty</dt>
              <dd className="text-slate-100">{item.wind_blockage_penalty.toFixed(2)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Species</dt>
              <dd className="text-slate-100">{item.recommended_species[0]}</dd>
            </div>
          </dl>
        </div>
      ))}
    </div>
  )
}

