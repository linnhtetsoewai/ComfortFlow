export default function LayerToggles({ layers, onToggle }) {
  return (
    <div className="grid gap-2">
      {layers.map((layer) => (
        <label
          key={layer.id}
          className="flex cursor-pointer items-center justify-between rounded-2xl border border-white/10 bg-slate-950/40 px-4 py-3 text-sm text-slate-200 transition hover:border-cyan-300/30 hover:bg-slate-900/70"
        >
          <span>{layer.label}</span>
          <input
            type="checkbox"
            checked={layer.enabled}
            onChange={() => onToggle?.(layer.id)}
            className="h-4 w-4 accent-cyan-400"
          />
        </label>
      ))}
    </div>
  )
}

