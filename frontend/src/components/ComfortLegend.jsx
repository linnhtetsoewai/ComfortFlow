import { comfortClassPalette } from '../data/comfortMock'

export default function ComfortLegend() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {Object.values(comfortClassPalette).map((item) => (
        <div key={item.label} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-slate-950/40 px-3 py-2">
          <span className="h-3 w-3 rounded-full shadow-[0_0_18px_currentColor]" style={{ backgroundColor: item.color, color: item.color }} />
          <span className="text-sm text-slate-200">{item.label}</span>
        </div>
      ))}
    </div>
  )
}

