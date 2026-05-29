import { useMemo, useState } from 'react'
import { postLiveAnalysis } from '../api/comfortApi'
import LocationPickerModal from '../components/LocationPickerModal'
import LayerToggles from '../components/LayerToggles'
import RoutePreview from '../components/RoutePreview'
import SidebarSection from '../components/SidebarSection'
import TimeSlider from '../components/TimeSlider'
import TreeROIPanel from '../components/TreeROIPanel'
import ViewportScene from '../components/ViewportScene'
import { useComfortDashboard } from '../hooks/useComfortDashboard'
import { computeShadeCoverage } from '../utils/shading'

const monthOptions = [
  { value: '1', label: 'Jan' },
  { value: '2', label: 'Feb' },
  { value: '3', label: 'Mar' },
  { value: '4', label: 'Apr' },
  { value: '5', label: 'May' },
  { value: '6', label: 'Jun' },
  { value: '7', label: 'Jul' },
  { value: '8', label: 'Aug' },
  { value: '9', label: 'Sep' },
  { value: '10', label: 'Oct' },
  { value: '11', label: 'Nov' },
  { value: '12', label: 'Dec' },
]

const defaultLocation = {
  lat: 24.48,
  lon: 54.5991,
  name: 'Yas Island, United Arab Emirates',
  nearPlace: 'Yas Island',
  utcOffset: 4,
}

const defaultLiveForm = {
  latitude: defaultLocation.lat.toFixed(4),
  longitude: defaultLocation.lon.toFixed(4),
  weather_file_uuid: '',
  radius_m: '250',
  start_month: '6',
  start_day: '1',
  start_hour: '9',
  start_meridiem: 'AM',
  end_month: '6',
  end_day: '1',
  end_hour: '5',
  end_meridiem: 'PM',
}

export default function DashboardPage() {
  const { data, loading, error } = useComfortDashboard()
  const [timeIndex, setTimeIndex] = useState(2)
  const [showAreas, setShowAreas] = useState(true)
  const [showTrees, setShowTrees] = useState(true)
  const [showAnalysisRadiusPreview, setShowAnalysisRadiusPreview] = useState(true)
  const [showUtcHeatmap, setShowUtcHeatmap] = useState(true)
  const [showShadeHeatmap, setShowShadeHeatmap] = useState(true)
  const [shadeThreshold, setShadeThreshold] = useState(50)
  const [projectLocation, setProjectLocation] = useState(defaultLocation)
  const [pickedLocation, setPickedLocation] = useState(defaultLocation)
  const [locationModalOpen, setLocationModalOpen] = useState(false)
  const [radiusDraft, setRadiusDraft] = useState(defaultLiveForm.radius_m)
  const [liveForm, setLiveForm] = useState(defaultLiveForm)
  const [liveState, setLiveState] = useState({
    loading: false,
    error: null,
    result: null,
    analysisName: null,
  })
  const visibleRoute = useMemo(() => data?.route_preview.slice(0, 3) ?? [], [data?.route_preview])

  if (loading || !data) {
    return <div className="app-shell loading-shell">Loading ComfortFlow...</div>
  }

  const currentFrame = data.time_frames[timeIndex] ?? data.time_frames[0]
  const liveGridRows = Array.isArray(liveState.result?.grid) ? liveState.result.grid.length : 0
  const liveGridCols = liveGridRows > 0 && Array.isArray(liveState.result?.grid?.[0]) ? liveState.result.grid[0].length : 0
  const liveShadeCoverage = computeShadeCoverage(
    liveState.result?.grid,
    Number(liveState.result?.time_period_hours),
    shadeThreshold,
  )
  const getMonthLabel = (monthValue) => monthOptions.find((month) => month.value === monthValue)?.label ?? monthValue
  const selectedTimePeriodLabel = `${liveForm.start_day} ${getMonthLabel(liveForm.start_month)} ${liveForm.start_hour} ${liveForm.start_meridiem} to ${liveForm.end_day} ${getMonthLabel(liveForm.end_month)} ${liveForm.end_hour} ${liveForm.end_meridiem}`

  const updateLiveField = (field) => (event) => {
    setLiveForm((current) => ({ ...current, [field]: event.target.value }))
  }

  const openLocationPicker = () => {
    setPickedLocation(projectLocation)
    setLocationModalOpen(true)
  }

  const closeLocationPicker = () => {
    setLocationModalOpen(false)
  }

  const reverseGeocodeLocation = async (lat, lon) => {
    const utcOffset = Math.round((lon / 15) * 2) / 2
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=jsonv2&zoom=10`,
      )
      if (!response.ok) {
        throw new Error(`Reverse geocode failed: ${response.status}`)
      }

      const payload = await response.json()
      const address = payload.address ?? {}
      const nearPlace =
        address.city ||
        address.town ||
        address.village ||
        address.suburb ||
        address.county ||
        address.state ||
        payload.name ||
        'Unknown'

      return {
        lat,
        lon,
        nearPlace,
        name: nearPlace + (address.country ? `, ${address.country}` : ''),
        utcOffset,
      }
    } catch {
      return {
        lat,
        lon,
        nearPlace: `${lat.toFixed(2)}N`,
        name: `${lat.toFixed(2)}N`,
        utcOffset,
      }
    }
  }

  const confirmLocation = async () => {
    const confirmed = await reverseGeocodeLocation(pickedLocation.lat, pickedLocation.lon)
    setProjectLocation(confirmed)
    setLiveForm((current) => ({
      ...current,
      latitude: confirmed.lat.toFixed(4),
      longitude: confirmed.lon.toFixed(4),
    }))
    setLocationModalOpen(false)
  }

  const buildLivePayload = () => {
    const latitude = Number.parseFloat(liveForm.latitude)
    const longitude = Number.parseFloat(liveForm.longitude)
    if (Number.isNaN(latitude) || Number.isNaN(longitude)) {
      return { error: new Error('Latitude and longitude must be valid numbers.') }
    }

    const weatherFileUuid = liveForm.weather_file_uuid.trim()
    const radiusM = Number.parseFloat(liveForm.radius_m)
    const startHour12 = Number.parseInt(liveForm.start_hour, 10)
    const startHour24 = liveForm.start_meridiem === 'PM' ? (startHour12 % 12) + 12 : startHour12 % 12
    const endHour12 = Number.parseInt(liveForm.end_hour, 10)
    const endHour24 = liveForm.end_meridiem === 'PM' ? (endHour12 % 12) + 12 : endHour12 % 12

    const payload = {
      latitude,
      longitude,
      weather_file_uuid: weatherFileUuid || null,
      footprint_side_m: Number.isFinite(radiusM) && radiusM > 0 ? radiusM : null,
      radius_m: null,
      scene: data.scene ?? null,
      time_period: {
        start_month: Number.parseInt(liveForm.start_month, 10),
        start_day: Number.parseInt(liveForm.start_day, 10),
        start_hour: startHour24,
        end_month: Number.parseInt(liveForm.end_month, 10),
        end_day: Number.parseInt(liveForm.end_day, 10),
        end_hour: endHour24,
      },
    }
    return { payload }
  }

  const runLiveAnalysis = async (analysisName) => {
    const { payload, error: buildError } = buildLivePayload()
    if (buildError) {
      setLiveState({
        loading: false,
        error: buildError,
        result: null,
        analysisName: null,
      })
      return
    }

    setLiveState({ loading: true, error: null, result: null, analysisName })

    try {
      const result = await postLiveAnalysis(analysisName, payload)
      setLiveState({ loading: false, error: null, result, analysisName })
    } catch (err) {
      setLiveState({
        loading: false,
        error: err instanceof Error ? err : new Error('Live analysis failed.'),
        result: null,
        analysisName: null,
      })
    }
  }

  const runLiveUtcI = async (event) => {
    event.preventDefault()
    await runLiveAnalysis('thermal_comfort_index')
  }

  const runShadeAnalysis = async (event) => {
    event.preventDefault()
    await runLiveAnalysis('direct_sun_hours')
  }

  const applyRadius = () => {
    setLiveForm((current) => ({
      ...current,
      radius_m: radiusDraft.trim(),
    }))
  }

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
            <LayerToggles
              layers={(data.layers ?? [])
                .filter((layer) => !['walkways', 'trees', 'tree_roi'].includes(layer.id))
                .map((layer) =>
                  layer.id === 'utci'
                    ? { ...layer, label: 'UTCI', enabled: showUtcHeatmap }
                    : layer.id === 'shade'
                      ? { ...layer, label: 'Direct Sun Hour', enabled: showShadeHeatmap }
                    : layer,
                )}
              onToggle={(layerId) => {
                if (layerId === 'utci') {
                  setShowUtcHeatmap((current) => !current)
                }
                if (layerId === 'shade') {
                  setShowShadeHeatmap((current) => !current)
                }
              }}
            />
          </SidebarSection>

          <SidebarSection title="Run Analysis">
            <form className="grid gap-3" onSubmit={runLiveUtcI}>
              <div className="grid grid-cols-2 gap-2">
                <button className="btn-p" type="submit" disabled={liveState.loading}>
                  {liveState.loading && liveState.analysisName === 'thermal_comfort_index' ? 'Running UTCI...' : 'Run Live UTCI'}
                </button>
                <button className="btn-p" type="button" disabled={liveState.loading} onClick={runShadeAnalysis}>
                  {liveState.loading && liveState.analysisName === 'direct_sun_hours' ? 'Running Direct Sun Hours...' : 'Run Direct Sun Hours'}
                </button>
              </div>
              <div style={{ marginTop: 2, fontSize: '.58rem', color: 'var(--muted)' }}>
                Uses the Infrared SDK when the backend has `INFRARED_API_KEY` set.
              </div>

              <div className="analysis-block">
                <div className="analysis-kicker">02 - Location</div>
                <button className="loc-btn" type="button" onClick={openLocationPicker}>
                  <span aria-hidden="true">📍</span>
                  <span>{projectLocation.name}</span>
                </button>
                <div className="loc-coords">
                  {projectLocation.lat.toFixed(4)}N · {projectLocation.lon.toFixed(4)}E
                </div>
              </div>

              <div className="analysis-block">
                <div className="analysis-kicker">03 - Date & Time</div>
                <div className="time-summary">{selectedTimePeriodLabel}</div>
                <div className="time-range-grid">
                  <div className="time-range-col">
                    <div className="time-range-label">From</div>
                    <div className="grid gap-2">
                      <div className="grid grid-cols-[1fr_0.9fr] gap-2">
                        <label className="grid gap-1">
                          <span className="field-label">Month</span>
                          <select className="cf-select" value={liveForm.start_month} onChange={updateLiveField('start_month')}>
                            {monthOptions.map((month) => (
                              <option key={month.value} value={month.value}>
                                {month.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="grid gap-1">
                          <span className="field-label">Day</span>
                          <input
                            className="cf-input"
                            type="number"
                            min="1"
                            max="31"
                            value={liveForm.start_day}
                            onChange={updateLiveField('start_day')}
                          />
                        </label>
                      </div>

                      <div className="time-stack">
                        <div className="time-label">Time</div>
                        <div className="time-control-row">
                          <div className="time-display time-display--hour">
                            <input
                              className="cf-hour"
                              type="number"
                              min="1"
                              max="12"
                              value={liveForm.start_hour}
                              onChange={updateLiveField('start_hour')}
                            />
                          </div>
                          <div className="time-toggle">
                            <button
                              type="button"
                              className={liveForm.start_meridiem === 'AM' ? 'time-toggle-btn active' : 'time-toggle-btn'}
                              onClick={() => setLiveForm((current) => ({ ...current, start_meridiem: 'AM' }))}
                            >
                              AM
                            </button>
                            <button
                              type="button"
                              className={liveForm.start_meridiem === 'PM' ? 'time-toggle-btn active' : 'time-toggle-btn'}
                              onClick={() => setLiveForm((current) => ({ ...current, start_meridiem: 'PM' }))}
                            >
                              PM
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="time-range-col">
                    <div className="time-range-label">To</div>
                    <div className="grid gap-2">
                      <div className="grid grid-cols-[1fr_0.9fr] gap-2">
                        <label className="grid gap-1">
                          <span className="field-label">Month</span>
                          <select className="cf-select" value={liveForm.end_month} onChange={updateLiveField('end_month')}>
                            {monthOptions.map((month) => (
                              <option key={month.value} value={month.value}>
                                {month.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="grid gap-1">
                          <span className="field-label">Day</span>
                          <input
                            className="cf-input"
                            type="number"
                            min="1"
                            max="31"
                            value={liveForm.end_day}
                            onChange={updateLiveField('end_day')}
                          />
                        </label>
                      </div>

                      <div className="time-stack">
                        <div className="time-label">Time</div>
                        <div className="time-control-row">
                          <div className="time-display time-display--hour">
                            <input
                              className="cf-hour"
                              type="number"
                              min="1"
                              max="12"
                              value={liveForm.end_hour}
                              onChange={updateLiveField('end_hour')}
                            />
                          </div>
                          <div className="time-toggle">
                            <button
                              type="button"
                              className={liveForm.end_meridiem === 'AM' ? 'time-toggle-btn active' : 'time-toggle-btn'}
                              onClick={() => setLiveForm((current) => ({ ...current, end_meridiem: 'AM' }))}
                            >
                              AM
                            </button>
                            <button
                              type="button"
                              className={liveForm.end_meridiem === 'PM' ? 'time-toggle-btn active' : 'time-toggle-btn'}
                              onClick={() => setLiveForm((current) => ({ ...current, end_meridiem: 'PM' }))}
                            >
                              PM
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <label className="grid gap-1 text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
                <span>Simulation Footprint (m)</span>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                  <input
                    className="rounded-lg border border-[var(--border)] bg-white px-2 py-2 text-[0.72rem] text-[var(--text)] outline-none transition focus:border-[var(--accent)]"
                    type="number"
                    min="1"
                    step="1"
                    value={radiusDraft}
                    onChange={(event) => setRadiusDraft(event.target.value)}
                  />
                  <button
                    className="btn-p px-3 py-2 text-[0.66rem]"
                    type="button"
                    onClick={applyRadius}
                    style={{ width: 'auto', minWidth: 72 }}
                  >
                    Apply
                  </button>
                </div>
              </label>

              <div className="analysis-block">
                <div className="analysis-kicker">05 - Shade Threshold</div>
                <div className="grid gap-2">
                  <div className="flex items-center justify-between text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
                    <span>Shade at least</span>
                    <span>{shadeThreshold}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={shadeThreshold}
                    onChange={(event) => setShadeThreshold(Number.parseInt(event.target.value, 10))}
                    className="w-full"
                  />
                  <div style={{ fontSize: '.58rem', color: 'var(--muted)' }}>
                    Highlights cells shaded at least this share of the selected time period.
                  </div>
                </div>
              </div>

              <label className="grid gap-1 text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
                <span>Weather File UUID</span>
                <input
                  className="rounded-lg border border-[var(--border)] bg-white px-2 py-2 text-[0.72rem] text-[var(--text)] outline-none transition focus:border-[var(--accent)]"
                  type="text"
                  placeholder="Optional"
                  value={liveForm.weather_file_uuid}
                  onChange={updateLiveField('weather_file_uuid')}
                />
              </label>

              <div className="analysis-toggle-list">
                <label className="toggle-row">
                  <span>Show Trees</span>
                  <input
                    type="checkbox"
                    checked={showTrees}
                    onChange={() => setShowTrees((value) => !value)}
                    className="layer-checkbox"
                  />
                </label>

                <label className="toggle-row">
                  <span>Show Ground Plane and Grid</span>
                  <input
                    type="checkbox"
                    checked={showAreas}
                    onChange={() => setShowAreas((value) => !value)}
                    className="layer-checkbox"
                  />
                </label>

                <label className="toggle-row">
                  <span>Show Analysis Radius Preview</span>
                  <input
                    type="checkbox"
                    checked={showAnalysisRadiusPreview}
                    onChange={() => setShowAnalysisRadiusPreview((value) => !value)}
                    className="layer-checkbox"
                  />
                </label>
              </div>

              {liveState.error ? (
                <div className="rounded-xl border border-[var(--rborder)] bg-[var(--rl)] px-3 py-2 text-[0.64rem] text-[var(--red)]">
                  {liveState.error.message}
                </div>
              ) : null}

              {liveState.result ? (
                <div className="rounded-xl border border-[var(--gborder)] bg-[var(--gl)] px-3 py-2 text-[0.64rem] text-[var(--text)]">
                  <div className="mb-2 font-semibold text-[0.67rem] uppercase tracking-[0.14em] text-[var(--green)]">
                    {liveState.analysisName === 'direct_sun_hours' ? 'Shade analysis result' : 'UTCI result'}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="text-[0.56rem] uppercase tracking-[0.12em] text-[var(--muted)]">Unit</div>
                      <div className="font-semibold">{liveState.result.unit ?? 'degC'}</div>
                    </div>
                    <div>
                      <div className="text-[0.56rem] uppercase tracking-[0.12em] text-[var(--muted)]">Grid</div>
                      <div className="font-semibold">
                        {liveGridRows} x {liveGridCols}
                      </div>
                    </div>
                    <div>
                      <div className="text-[0.56rem] uppercase tracking-[0.12em] text-[var(--muted)]">Min</div>
                      <div className="font-semibold">{liveState.result.min ?? 'n/a'}</div>
                    </div>
                    <div>
                      <div className="text-[0.56rem] uppercase tracking-[0.12em] text-[var(--muted)]">Max</div>
                      <div className="font-semibold">{liveState.result.max ?? 'n/a'}</div>
                    </div>
                    <div>
                      <div className="text-[0.56rem] uppercase tracking-[0.12em] text-[var(--muted)]">Footprint (m)</div>
                      <div className="font-semibold">{liveState.result.footprint_side_m ?? 'n/a'}</div>
                    </div>
                    <div>
                      <div className="text-[0.56rem] uppercase tracking-[0.12em] text-[var(--muted)]">Cell Size (m)</div>
                      <div className="font-semibold">{liveState.result.cell_size_m ? liveState.result.cell_size_m.toFixed(4) : 'n/a'}</div>
                    </div>
                  </div>
                  {liveState.analysisName === 'direct_sun_hours' ? (
                    <div className="mt-3 grid gap-2">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="text-[0.56rem] uppercase tracking-[0.12em] text-[var(--muted)]">Threshold</div>
                          <div className="font-semibold">Shade ≥ {shadeThreshold}%</div>
                        </div>
                        <div>
                          <div className="text-[0.56rem] uppercase tracking-[0.12em] text-[var(--muted)]">Coverage</div>
                          <div className="font-semibold">
                            {liveShadeCoverage ? `${liveShadeCoverage.siteShadedPercentage.toFixed(1)}%` : 'n/a'}
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="text-[0.56rem] uppercase tracking-[0.12em] text-[var(--muted)]">Mean Shade</div>
                          <div className="font-semibold">
                            {liveShadeCoverage ? `${liveShadeCoverage.meanShadePercentage.toFixed(1)}%` : 'n/a'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[0.56rem] uppercase tracking-[0.12em] text-[var(--muted)]">Covered Cells</div>
                          <div className="font-semibold">
                            {liveShadeCoverage ? `${liveShadeCoverage.coveredCells}/${liveShadeCoverage.validCells}` : 'n/a'}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </form>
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
          liveUtcResult={liveState.result}
          liveAnalysisName={liveState.analysisName}
          shadeThreshold={shadeThreshold}
          showUtcHeatmap={showUtcHeatmap}
          showShadeHeatmap={showShadeHeatmap}
          simulationRadiusM={Number.parseFloat(radiusDraft)}
          showAreas={showAreas}
          showTrees={showTrees}
          showAnalysisRadiusPreview={showAnalysisRadiusPreview}
        />
      </div>

      <LocationPickerModal
        open={locationModalOpen}
        pickedLocation={pickedLocation}
        onPick={setPickedLocation}
        onClose={closeLocationPicker}
        onConfirm={confirmLocation}
      />
    </div>
  )
}
