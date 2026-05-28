export const comfortClassPalette = {
  'Cool Oasis': { label: 'Cool Oasis', color: '#86efac' },
  'Wind Relief Zone': { label: 'Wind Relief Zone', color: '#7dd3fc' },
  Comfortable: { label: 'Comfortable', color: '#dcfce7' },
  'Thermal Fatigue Zone': { label: 'Thermal Fatigue Zone', color: '#ffd36b' },
  'Heat Trap': { label: 'Heat Trap', color: '#ff5d3a' },
  'False Shade': { label: 'False Shade', color: '#f97316' },
  'Wind Discomfort Zone': { label: 'Wind Discomfort Zone', color: '#38bdf8' },
}

export const fallbackDashboard = {
  scenario_id: 'fallback-downtown',
  city_name: 'ComfortFlow District',
  summary: {
    peak_heat_trap: 'Central plaza and west-facing hardscape corridor',
    best_refuge: 'Canopy-lined riverwalk',
    dominant_risk: 'False shade over high-irradiance paving',
  },
  layers: [
    { id: 'utci', label: 'UTCI', enabled: true },
    { id: 'wind', label: 'Wind', enabled: true },
    { id: 'shade', label: 'Shade', enabled: true },
    { id: 'irradiance', label: 'Solar Irradiance', enabled: true },
    { id: 'svf', label: 'Sky View Factor', enabled: true },
    { id: 'trees', label: 'Tree ROI', enabled: true },
  ],
  time_frames: [
    { label: '08:00', hour: 8, minute: 0 },
    { label: '10:00', hour: 10, minute: 0 },
    { label: '12:00', hour: 12, minute: 0 },
    { label: '14:00', hour: 14, minute: 0 },
    { label: '16:00', hour: 16, minute: 0 },
    { label: '18:00', hour: 18, minute: 0 },
  ],
  features: [
    { id: 'node-riverwalk', kind: 'refuge', name: 'Riverwalk', center: { x: 0.16, y: 0.72 }, properties: { svf: 0.42, tree_canopy: 0.78 } },
    { id: 'node-plaza', kind: 'heat_trap', name: 'Civic Plaza', center: { x: 0.52, y: 0.47 }, properties: { svf: 0.88, shade: 0.16 } },
    { id: 'node-market', kind: 'false_shade', name: 'Market Arcade', center: { x: 0.72, y: 0.34 }, properties: { irradiance: 0.86, shade: 0.28 } },
    { id: 'node-boulevard', kind: 'wind_discomfort', name: 'Boulevard Edge', center: { x: 0.79, y: 0.71 }, properties: { wind_speed: 8.4 } },
    { id: 'node-garden', kind: 'cool_oasis', name: 'Pocket Garden', center: { x: 0.32, y: 0.23 }, properties: { shade: 0.82, svf: 0.35 } },
  ],
  comfort_samples: [
    { feature_id: 'node-riverwalk', utci: 26.4, wind_comfort: 0.89, shade: 0.77, irradiance: 0.32, svf: 0.41, comfort_flow_index: 0.81, classification: 'Cool Oasis', penalties: [] },
    { feature_id: 'node-plaza', utci: 36.8, wind_comfort: 0.42, shade: 0.19, irradiance: 0.91, svf: 0.88, comfort_flow_index: 0.24, classification: 'Heat Trap', penalties: ['high_irradiance', 'low_shade'] },
    { feature_id: 'node-market', utci: 31.2, wind_comfort: 0.58, shade: 0.27, irradiance: 0.76, svf: 0.56, comfort_flow_index: 0.39, classification: 'False Shade', penalties: ['shade_not_cooling'] },
    { feature_id: 'node-boulevard', utci: 29.1, wind_comfort: 0.18, shade: 0.33, irradiance: 0.61, svf: 0.62, comfort_flow_index: 0.28, classification: 'Wind Discomfort Zone', penalties: ['high_wind_exposure'] },
    { feature_id: 'node-garden', utci: 27.3, wind_comfort: 0.83, shade: 0.84, irradiance: 0.21, svf: 0.36, comfort_flow_index: 0.86, classification: 'Comfortable', penalties: [] },
  ],
  tree_roi: [
    { zone_id: 'tree-zone-riverwalk', label: 'Riverwalk shade densification', utci_reduction_c: 2.8, comfort_hours_added: 1.9, wind_blockage_penalty: 0.12, thermal_roi_score: 0.91, recommended_species: ['Plane tree', 'Elm', 'Celtis'], placement_reason: 'Improves midday refuge without closing the corridor.' },
    { zone_id: 'tree-zone-plaza', label: 'Plaza edge canopy', utci_reduction_c: 3.6, comfort_hours_added: 2.4, wind_blockage_penalty: 0.19, thermal_roi_score: 0.87, recommended_species: ['Gleditsia', 'Hackberry', 'Pistacia'], placement_reason: 'Breaks exposed paving and reduces false-shade glare.' },
    { zone_id: 'tree-zone-market', label: 'Market arcade relief', utci_reduction_c: 1.7, comfort_hours_added: 1.2, wind_blockage_penalty: 0.08, thermal_roi_score: 0.69, recommended_species: ['Cercis', 'Ziziphus'], placement_reason: 'Adds cooling where overhead shade exists but radiant load remains high.' },
  ],
  route_preview: [
    { id: 'stop-1', label: 'Pocket Garden', score: 0.93, classification: 'Cool Oasis' },
    { id: 'stop-2', label: 'Riverwalk', score: 0.88, classification: 'Wind Relief Zone' },
    { id: 'stop-3', label: 'Civic Plaza', score: 0.21, classification: 'Heat Trap' },
  ],
}

