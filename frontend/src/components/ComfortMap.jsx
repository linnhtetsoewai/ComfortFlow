import DeckGL from '@deck.gl/react'
import { OrthographicView, COORDINATE_SYSTEM } from '@deck.gl/core'
import { PathLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers'
import { motion } from 'framer-motion'
import { comfortClassPalette } from '../data/comfortMock'

const cityPaths = [
  [[0.07, 0.2], [0.9, 0.2]],
  [[0.1, 0.38], [0.86, 0.38]],
  [[0.12, 0.58], [0.82, 0.58]],
  [[0.18, 0.1], [0.18, 0.88]],
  [[0.42, 0.12], [0.42, 0.84]],
  [[0.66, 0.14], [0.66, 0.78]],
]

const getColor = (classification) => {
  const palette = comfortClassPalette[classification]
  if (!palette) return [148, 163, 184]
  return hexToRgb(palette.color)
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '')
  const value = Number.parseInt(clean, 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

export default function ComfortMap({ features, comfortSamples, timeLabel }) {
  const sampleByFeature = new Map(comfortSamples.map((sample) => [sample.feature_id, sample]))

  const layers = [
    new PathLayer({
      id: 'street-grid',
      data: cityPaths,
      getPath: (d) => d,
      getColor: [56, 189, 248, 70],
      widthMinPixels: 1.5,
      widthMaxPixels: 2.5,
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getWidth: 1.5,
      rounded: true,
    }),
    new ScatterplotLayer({
      id: 'comfort-nodes',
      data: features.map((feature) => ({
        ...feature,
        sample: sampleByFeature.get(feature.id),
      })),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: (d) => [d.center.x, d.center.y],
      getFillColor: (d) => getColor(d.sample?.classification ?? 'Comfortable'),
      getRadius: (d) => 0.02 + (d.sample?.comfort_flow_index ?? 0.2) * 0.045,
      radiusUnits: 'normalized',
      stroked: true,
      getLineWidth: 1,
      getLineColor: [255, 255, 255, 120],
      opacity: 0.92,
      pickable: true,
    }),
    new TextLayer({
      id: 'labels',
      data: features,
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: (d) => [d.center.x, d.center.y + 0.042],
      getText: (d) => d.name,
      getColor: [226, 232, 240, 220],
      getSize: 11,
      sizeUnits: 'pixels',
      getTextAnchor: 'middle',
      getAlignmentBaseline: 'bottom',
    }),
  ]

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="relative overflow-hidden rounded-[28px] border border-white/10 bg-[radial-gradient(circle_at_top,_rgba(125,211,252,0.22),_transparent_38%),linear-gradient(180deg,rgba(8,12,24,1),rgba(4,8,16,1))] shadow-glow"
      style={{ minHeight: 540 }}
    >
      <div className="absolute left-5 top-5 z-10 rounded-full border border-white/10 bg-black/35 px-3 py-1 text-xs uppercase tracking-[0.28em] text-slate-300">
        live comfort flow {timeLabel}
      </div>
      <DeckGL
        views={new OrthographicView({ id: 'ortho', controller: false })}
        initialViewState={{ target: [0.5, 0.5, 0], zoom: 1 }}
        layers={layers}
        style={{ position: 'absolute', inset: 0 }}
        parameters={{ clearColor: [0.02, 0.04, 0.08, 1] }}
      />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(transparent_0,_rgba(255,255,255,0.035)_1px,transparent_2px),linear-gradient(90deg,transparent_0,_rgba(255,255,255,0.035)_1px,transparent_2px)] bg-[size:48px_48px] opacity-20" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_25%_30%,rgba(34,197,94,0.12),transparent_20%),radial-gradient(circle_at_70%_20%,rgba(255,183,3,0.11),transparent_18%),radial-gradient(circle_at_80%_70%,rgba(255,93,58,0.12),transparent_20%)]" />
    </motion.div>
  )
}

