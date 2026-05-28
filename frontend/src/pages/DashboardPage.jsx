import { useMemo, useState } from 'react'
import LayerToggles from '../components/LayerToggles'
import RoutePreview from '../components/RoutePreview'
import SidebarSection from '../components/SidebarSection'
import TimeSlider from '../components/TimeSlider'
import TreeROIPanel from '../components/TreeROIPanel'
import ViewportScene from '../components/ViewportScene'
import { useComfortDashboard } from '../hooks/useComfortDashboard'

export default function DashboardPage() {
  const { data, loading, error } = useComfortDashboard()
  const [timeIndex, setTimeIndex] = useState(2)
  const [showAreas, setShowAreas] = useState(true)
  const [showTrees, setShowTrees] = useState(true)
  const visibleRoute = useMemo(() => data?.route_preview.slice(0, 3) ?? [], [data?.route_preview])

  if (loading || !data) {
    return <div className="app-shell loading-shell">Loading ComfortFlow...</div>
  }

  const currentFrame = data.time_frames[timeIndex] ?? data.time_frames[0]

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-block">
          <div className="brand-title">ComfortFlow</div>
          <div className="brand-sub">Dynamic Urban Comfort Intelligence</div>
        </div>
        <div className="header-meta">
          <span>{data.city_name}</span>
          <span>{data.scenario_id}</span>
          <span className={error ? 'meta-warn' : 'meta-ok'}>{error ? 'Offline mock mode' : 'Backend connected'}</span>
        </div>
      </header>

      <div className="main">
        <aside className="sidebar">
          <SidebarSection title="Information">
            <div className="tree-info">
              <div className="tree-sel-name">{data.city_name}</div>
              <div>{data.summary.peak_heat_trap}</div>
              <div style={{ marginTop: 6 }}>Best refuge: {data.summary.best_refuge}</div>
            </div>
          </SidebarSection>

          <SidebarSection title="Layers">
            <LayerToggles layers={data.layers} />
          </SidebarSection>

          <SidebarSection title="Run Analysis">
            <button className="btn-p" type="button">▶ Run Comfort Analysis</button>
            <div style={{ marginTop: 6, fontSize: '.58rem', color: 'var(--muted)' }}>Points sampled inside zone boundary · viewport-ready demo</div>
            <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--border)] bg-[rgba(240,242,246,0.85)] px-3 py-2 text-[0.7rem] font-medium text-[var(--text)]">
                <span>Areas</span>
                <input type="checkbox" checked={showAreas} onChange={(event) => setShowAreas(event.target.checked)} className="h-4 w-4 accent-cyan-400" />
              </label>
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--border)] bg-[rgba(240,242,246,0.85)] px-3 py-2 text-[0.7rem] font-medium text-[var(--text)]">
                <span>Trees</span>
                <input type="checkbox" checked={showTrees} onChange={(event) => setShowTrees(event.target.checked)} className="h-4 w-4 accent-cyan-400" />
              </label>
            </div>
          </SidebarSection>

          <SidebarSection title="Tree Inventory">
            <TreeROIPanel treeRoi={data.tree_roi} />
          </SidebarSection>

          <SidebarSection title="Routing Preview" defaultCollapsed>
            <RoutePreview routePreview={visibleRoute} />
          </SidebarSection>

          <SidebarSection title="Viewport Time">
            <TimeSlider frames={data.time_frames} value={timeIndex} onChange={setTimeIndex} />
            <div style={{ marginTop: 6, fontSize: '.58rem', color: 'var(--muted)' }}>Current frame: {currentFrame?.label}</div>
          </SidebarSection>
        </aside>

        <ViewportScene
          features={data.features}
          comfortSamples={data.comfort_samples}
          summary={data.summary}
          cityName={data.city_name}
          timeLabel={currentFrame?.label}
          treeRoi={data.tree_roi}
          scene={data.scene}
          showAreas={showAreas}
          showTrees={showTrees}
        />
      </div>
    </div>
  )
}
