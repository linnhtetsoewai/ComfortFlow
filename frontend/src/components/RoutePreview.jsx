import { comfortClassPalette } from '../data/comfortMock'

export default function RoutePreview({ routePreview }) {
  return (
    <div className="grid gap-3">
      {routePreview.map((node, index) => {
        const palette = comfortClassPalette[node.classification] ?? { color: '#7dd3fc' }
        return (
          <div key={node.id} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-slate-950/40 p-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-full" style={{ backgroundColor: `${palette.color}22`, color: palette.color }}>
              {index + 1}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-white">{node.label}</p>
              <p className="text-sm text-slate-400">{node.classification}</p>
            </div>
            <div className="text-right">
              <p className="text-sm font-semibold text-slate-100">{Math.round(node.score * 100)}%</p>
              <p className="text-xs uppercase tracking-[0.2em] text-slate-500">comfort</p>
            </div>
          </div>
        )
      })}
    </div>
  )
}

