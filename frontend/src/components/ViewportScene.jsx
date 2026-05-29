import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { comfortClassPalette } from '../data/comfortMock'
import { computeShadeCoverage } from '../utils/shading'

const views = {
  persp: { theta: 0.68, phi: 0.72, r: 240, target: new THREE.Vector3(0, 10, 0) },
  iso: { theta: Math.PI / 4, phi: 0.96, r: 280, target: new THREE.Vector3(0, 0, 0) },
  top: { theta: 0.68, phi: 0.08, r: 260, target: new THREE.Vector3(0, 0, 0) },
  front: { theta: 0.0, phi: 0.72, r: 260, target: new THREE.Vector3(0, 10, 0) },
  right: { theta: Math.PI / 2, phi: 0.72, r: 260, target: new THREE.Vector3(0, 10, 0) },
}

const DEBUG_HEATMAP_CORNERS = false
const DEBUG_HEATMAP_CELL_PX = 20
const DEBUG_HEATMAP_GUTTER_PX = 28

function hexToThree(hex) {
  return new THREE.Color(hex)
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function sampleGridCell(grid, row, col, { transpose = false, flipY = true } = {}) {
  if (!Array.isArray(grid) || !grid.length) return null
  const sourceRowIndex = transpose ? col : row
  const sourceColIndex = transpose ? row : col
  const effectiveRowIndex = flipY ? (grid.length - 1 - sourceRowIndex) : sourceRowIndex
  const sourceRow = grid[effectiveRowIndex]
  if (!Array.isArray(sourceRow)) return null
  return sourceRow[sourceColIndex] ?? null
}

function createHeatmapCanvas(rows, cols) {
  const cellPx = DEBUG_HEATMAP_CORNERS ? DEBUG_HEATMAP_CELL_PX : 1
  const gutterPx = DEBUG_HEATMAP_CORNERS ? DEBUG_HEATMAP_GUTTER_PX : 0
  const canvas = document.createElement('canvas')
  canvas.width = gutterPx + cols * cellPx
  canvas.height = gutterPx + rows * cellPx
  const context = canvas.getContext('2d')
  return { canvas, context, cellPx, gutterPx }
}

function paintHeatmapCorners(context, rows, cols, cellPx, gutterPx) {
  if (!DEBUG_HEATMAP_CORNERS || !context || !gutterPx) return

  const width = gutterPx + cols * cellPx
  const height = gutterPx + rows * cellPx

  context.save()
  context.fillStyle = 'rgba(15, 23, 42, 0.88)'
  context.fillRect(0, 0, width, gutterPx)
  context.fillRect(0, 0, gutterPx, height)

  const labelWidth = Math.max(28, cellPx * 1.15)
  const labelHeight = Math.max(18, cellPx * 0.8)
  const pad = 6
  const drawLabel = (text, x, y, align = 'center') => {
    const boxX = align === 'right' ? x - labelWidth : x
    context.fillStyle = 'rgba(15, 23, 42, 0.96)'
    context.fillRect(boxX, y, labelWidth, labelHeight)
    context.strokeStyle = 'rgba(255, 255, 255, 0.9)'
    context.lineWidth = 1
    context.strokeRect(boxX + 0.5, y + 0.5, labelWidth - 1, labelHeight - 1)
    context.fillStyle = '#f8fafc'
    context.font = `${Math.max(10, Math.floor(cellPx * 0.5))}px monospace`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(text, boxX + labelWidth / 2, y + labelHeight / 2)
  }

  drawLabel('TL', gutterPx + pad, gutterPx + pad, 'left')
  drawLabel('TR', width - gutterPx - pad - labelWidth, gutterPx + pad, 'right')
  drawLabel('BL', gutterPx + pad, height - gutterPx - pad - labelHeight, 'left')
  drawLabel('BR', width - gutterPx - pad - labelWidth, height - gutterPx - pad - labelHeight, 'right')
  context.restore()
}

function disposeObject3D(object) {
  object.traverse((child) => {
    if (child.geometry) {
      child.geometry.dispose()
    }
    if (child.material) {
      if (Array.isArray(child.material)) {
        child.material.forEach((material) => {
          if (material.map?.dispose) material.map.dispose()
          material.dispose()
        })
      } else {
        if (child.material.map?.dispose) child.material.map.dispose()
        child.material.dispose()
      }
    }
  })
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

function hexToRgbTuple(hex) {
  const color = new THREE.Color(hex)
  return [Math.round(color.r * 255), Math.round(color.g * 255), Math.round(color.b * 255)]
}

function sampleHeatmapColor(t) {
  const stops = [
    [0.0, '#1d4ed8'],
    [0.25, '#38bdf8'],
    [0.45, '#86efac'],
    [0.62, '#fde68a'],
    [0.8, '#fb923c'],
    [1.0, '#ef4444'],
  ]

  const value = clamp(t, 0, 1)
  let lower = stops[0]
  let upper = stops[stops.length - 1]

  for (let index = 0; index < stops.length - 1; index += 1) {
    const current = stops[index]
    const next = stops[index + 1]
    if (value >= current[0] && value <= next[0]) {
      lower = current
      upper = next
      break
    }
  }

  const span = Math.max(upper[0] - lower[0], 0.0001)
  const localT = (value - lower[0]) / span
  const [lr, lg, lb] = hexToRgbTuple(lower[1])
  const [ur, ug, ub] = hexToRgbTuple(upper[1])
  return [
    Math.round(lerp(lr, ur, localT)),
    Math.round(lerp(lg, ug, localT)),
    Math.round(lerp(lb, ub, localT)),
  ]
}

function buildHeatmapTexture(grid, minValue, maxValue) {
  if (!Array.isArray(grid) || !grid.length || !Array.isArray(grid[0]) || !grid[0].length) {
    return null
  }

  // Do NOT vertically flip: the SDK grid is row 0 = south. The plane transform
  // (rotateX + scale.x) already orients it so south -> world -Z, north -> +Z,
  // matching the building geometry. Flipping here re-introduced an N-S mirror.
  const renderGrid = grid
  const rows = renderGrid.length
  const cols = Math.max(...renderGrid.map((row) => (Array.isArray(row) ? row.length : 0)))
  if (!rows || !cols) return null

  const range = Math.max((Number.isFinite(maxValue) ? maxValue : 0) - (Number.isFinite(minValue) ? minValue : 0), 0.0001)
  const { canvas, context, cellPx, gutterPx } = createHeatmapCanvas(rows, cols)
  if (!context) return null

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const rawValue = renderGrid[row]?.[col] ?? null
      const normalized = rawValue == null || Number.isNaN(rawValue)
        ? 0
        : clamp((rawValue - minValue) / range, 0, 1)
      const [r, g, b] = sampleHeatmapColor(normalized)
      const x = gutterPx + col * cellPx
      const y = gutterPx + row * cellPx
      context.fillStyle = `rgb(${r}, ${g}, ${b})`
      context.fillRect(x, y, cellPx, cellPx)
    }
  }

  paintHeatmapCorners(context, rows, cols, cellPx, gutterPx)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.NearestFilter
  texture.magFilter = THREE.NearestFilter
  texture.generateMipmaps = false
  texture.needsUpdate = true
  return texture
}

function sampleShadeOverlayColor(shadeFraction, threshold) {
  const safeThreshold = clamp(threshold, 0.05, 0.95)
  if (shadeFraction >= safeThreshold) {
    const localT = clamp((shadeFraction - safeThreshold) / Math.max(1 - safeThreshold, 0.0001), 0, 1)
    const lower = new THREE.Color('#bbf7d0')
    const upper = new THREE.Color('#166534')
    return lower.lerp(upper, localT)
  }

  const localT = clamp(shadeFraction / Math.max(safeThreshold, 0.0001), 0, 1)
  const lower = new THREE.Color('#fee2e2')
  const upper = new THREE.Color('#f97316')
  return lower.lerp(upper, localT)
}

function buildShadeThresholdTexture(grid, periodHours, thresholdPercent) {
  if (!Array.isArray(grid) || !grid.length || !Array.isArray(grid[0]) || !grid[0].length) {
    return null
  }
  if (!Number.isFinite(periodHours) || periodHours <= 0) {
    return null
  }

  // Do NOT vertically flip: the SDK grid is row 0 = south. The plane transform
  // (rotateX + scale.x) already orients it so south -> world -Z, north -> +Z,
  // matching the building geometry. Flipping here re-introduced an N-S mirror.
  const renderGrid = grid
  const rows = renderGrid.length
  const cols = Math.max(...renderGrid.map((row) => (Array.isArray(row) ? row.length : 0)))
  if (!rows || !cols) return null

  const threshold = clamp((Number.isFinite(thresholdPercent) ? thresholdPercent : 50) / 100, 0, 1)
  const { canvas, context, cellPx, gutterPx } = createHeatmapCanvas(rows, cols)
  if (!context) return null

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const rawValue = renderGrid[row]?.[col] ?? null
      const hours = rawValue == null || Number.isNaN(rawValue) ? null : Number(rawValue)
      const shadeFraction = hours == null || !Number.isFinite(hours)
        ? 0
        : clamp(1 - hours / periodHours, 0, 1)
      const color = sampleShadeOverlayColor(shadeFraction, threshold)
      const x = gutterPx + col * cellPx
      const y = gutterPx + row * cellPx
      context.fillStyle = `rgb(${Math.round(color.r * 255)}, ${Math.round(color.g * 255)}, ${Math.round(color.b * 255)})`
      context.fillRect(x, y, cellPx, cellPx)
    }
  }

  paintHeatmapCorners(context, rows, cols, cellPx, gutterPx)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.NearestFilter
  texture.magFilter = THREE.NearestFilter
  texture.generateMipmaps = false
  texture.needsUpdate = true
  return texture
}

function getHeatmapMetrics(liveUtcResult, bounds, renderScale, fallbackFootprintSideM) {
  const gridRows = Number.isFinite(liveUtcResult?.grid_rows)
    ? liveUtcResult.grid_rows
    : Array.isArray(liveUtcResult?.grid)
      ? liveUtcResult.grid.length
      : 0
  const gridCols = Number.isFinite(liveUtcResult?.grid_cols)
    ? liveUtcResult.grid_cols
    : Array.isArray(liveUtcResult?.grid?.[0])
      ? liveUtcResult.grid[0].length
      : 0

  const fallbackSideM = Number.isFinite(fallbackFootprintSideM) && fallbackFootprintSideM > 0
    ? fallbackFootprintSideM
    : null
  const resultSideM = Number.isFinite(liveUtcResult?.grid_span_m) && liveUtcResult.grid_span_m > 0
    ? liveUtcResult.grid_span_m
    : Number.isFinite(liveUtcResult?.footprint_side_m) && liveUtcResult.footprint_side_m > 0
      ? liveUtcResult.footprint_side_m
      : Number.isFinite(liveUtcResult?.scene_radius_m) && liveUtcResult.scene_radius_m > 0
        ? liveUtcResult.scene_radius_m * 2
        : null

  const footprintSideM = fallbackSideM ?? resultSideM

  const cellsAcross = Math.max(gridRows, gridCols, 0)
  const cellSizeM = footprintSideM && cellsAcross > 0 ? footprintSideM / cellsAcross : null
  const heatmapSideM = footprintSideM && cellsAcross > 0 ? cellSizeM * cellsAcross : footprintSideM
  const heatmapSizeWorld = Number.isFinite(heatmapSideM) ? heatmapSideM * renderScale : null

  return {
    gridRows,
    gridCols,
    cellsAcross,
    footprintSideM,
    cellSizeM,
    heatmapSideM,
    heatmapSizeWorld,
  }
}

function getAnalysisAnchor(sceneData, bounds) {
  const anchor = sceneData?.analysis_anchor
  if (Array.isArray(anchor) && anchor.length >= 3) {
    return anchor
  }
  if (Array.isArray(sceneData?.center) && sceneData.center.length >= 3) {
    return sceneData.center
  }
  if (bounds?.min && bounds?.max) {
    return [
      (bounds.min[0] + bounds.max[0]) / 2,
      (bounds.min[1] + bounds.max[1]) / 2,
      (bounds.min[2] + bounds.max[2]) / 2,
    ]
  }
  return [0, 0, 0]
}

function getFootprintAnchor(sceneData, bounds) {
  if (bounds?.min && bounds?.max) {
    return [
      (bounds.min[0] + bounds.max[0]) / 2,
      (bounds.min[1] + bounds.max[1]) / 2,
      (bounds.min[2] + bounds.max[2]) / 2,
    ]
  }
  if (Array.isArray(sceneData?.center) && sceneData.center.length >= 3) {
    return sceneData.center
  }
  return getAnalysisAnchor(sceneData, bounds)
}

function getAnalysisFootprintSize(radius, exportMode, renderScale, bounds) {
  if (Number.isFinite(radius) && radius > 0) {
    return radius * (exportMode ? renderScale : 1)
  }
  return getHeatmapMetrics(null, bounds, renderScale, radius).heatmapSizeWorld ?? 220
}

function buildDashedSquare(sideLength) {
  const safeHalf = Math.max(sideLength / 2, 1)
  const points = []
  points.push(new THREE.Vector3(-safeHalf, 0, -safeHalf))
  points.push(new THREE.Vector3(safeHalf, 0, -safeHalf))
  points.push(new THREE.Vector3(safeHalf, 0, safeHalf))
  points.push(new THREE.Vector3(-safeHalf, 0, safeHalf))
  points.push(new THREE.Vector3(-safeHalf, 0, -safeHalf))
  const geometry = new THREE.BufferGeometry().setFromPoints(points)
  const material = new THREE.LineDashedMaterial({
    color: 0x8b949e,
    dashSize: safeHalf * 0.08,
    gapSize: safeHalf * 0.05,
    linewidth: 1,
    transparent: true,
    opacity: 0.92,
  })
  const line = new THREE.Line(geometry, material)
  line.computeLineDistances()
  line.position.y = 0.28
  line.renderOrder = 40
  return line
}

function getExportBounds(sceneData, features) {
  if (sceneData?.bounds?.min && sceneData?.bounds?.max) {
    return sceneData.bounds
  }
  const points = []
  features.forEach((feature) => {
    const world = feature.properties?.world_center
    if (world) points.push([world.x, world.y, world.z ?? 0])
  })
  if (!points.length) {
    return null
  }
  const xs = points.map((point) => point[0])
  const ys = points.map((point) => point[1])
  const zs = points.map((point) => point[2])
  return {
    min: [Math.min(...xs), Math.min(...ys), Math.min(...zs)],
    max: [Math.max(...xs), Math.max(...ys), Math.max(...zs)],
  }
}

function getSceneScale(bounds) {
  if (!bounds) return 1
  const spanX = Math.max(bounds.max[0] - bounds.min[0], 1)
  const spanY = Math.max(bounds.max[1] - bounds.min[1], 1)
  return 260 / Math.max(spanX, spanY)
}

function mapExportPoint(point, bounds, scale) {
  const centerX = (bounds.min[0] + bounds.max[0]) / 2
  const centerY = (bounds.min[1] + bounds.max[1]) / 2
  const baseZ = bounds.min[2] || 0
  return new THREE.Vector3(
    -(point[0] - centerX) * scale,
    (point[2] - baseZ) * scale,
    (point[1] - centerY) * scale,
  )
}

function legacyFeaturePoint(feature) {
  return new THREE.Vector3(
    (feature.center.x - 0.5) * 220,
    0,
    (feature.center.y - 0.5) * 220,
  )
}

function materialForKind(kind) {
  const palette = {
    building: { color: 0xbad8ee, roughness: 0.8, opacity: 0.88 },
    walkway: { color: 0xdcefe3, roughness: 0.92, opacity: 0.98 },
    plaza: { color: 0xf0ddb9, roughness: 0.88, opacity: 0.98 },
    playground: { color: 0xdce2ff, roughness: 0.82, opacity: 0.98 },
    waiting_area: { color: 0xdcebdc, roughness: 0.88, opacity: 0.98 },
    car_park: { color: 0xc8d0db, roughness: 0.95, opacity: 0.98 },
    ground: { color: 0xc6dfbf, roughness: 0.96, opacity: 0.95 },
  }
  return palette[kind] ?? palette.building
}

function featureWorldPoint(feature, sceneData, scale, bounds) {
  if (sceneData?.geometry) {
    const world = feature.properties?.world_center
    if (!world) return new THREE.Vector3()
    return mapExportPoint([world.x, world.y, world.z ?? 0], bounds, scale)
  }
  return legacyFeaturePoint(feature)
}

function geometryToMesh(item, bounds, scale) {
  const geometry = new THREE.BufferGeometry()
  const positions = []
  for (let index = 0; index < item.coordinates.length; index += 1) {
    const point = item.coordinates[index]
    const mapped = mapExportPoint(point, bounds, scale)
    positions.push(mapped.x, mapped.y, mapped.z)
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  if (item.triangles?.length) {
    geometry.setIndex(item.triangles)
  }
  geometry.computeVertexNormals()
  return geometry
}

function treeMaterial(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0 })
}

function treePalette(index) {
  const colors = [0x2f7d57, 0x3f915f, 0x2a6d4d, 0x4f9d6e]
  return colors[index % colors.length]
}

function treeStyleForSpecies(speciesKey, index) {
  const fallback = {
    leafColor: treePalette(index),
    trunkColor: 0x7a5a37,
    crownType: 'dome',
    crownScale: [1, 1, 1],
    crownLift: 1,
    trunkScale: [1, 1, 1],
    stemCount: 1,
    crownOffsets: [[0, 0, 0]],
  }

  const catalog = {
    platanus_acerifolia: {
      leafColor: 0x3b8f66,
      trunkColor: 0x755235,
      crownType: 'dome',
      crownScale: [1.4, 1.1, 1.4],
      crownLift: 0.96,
      trunkScale: [0.75, 1.0, 0.75],
      stemCount: 1,
      crownOffsets: [[0, 0, 0]],
    },
    ulmus_pumila: {
      leafColor: 0x4f9b6d,
      trunkColor: 0x7b5537,
      crownType: 'oval',
      crownScale: [1.05, 1.5, 1.05],
      crownLift: 1.0,
      trunkScale: [0.7, 0.95, 0.7],
      stemCount: 1,
      crownOffsets: [[0, 0, 0]],
    },
    celtis_australis: {
      leafColor: 0x5aa06c,
      trunkColor: 0x7b593b,
      crownType: 'airy',
      crownScale: [1.0, 0.95, 1.0],
      crownLift: 1.02,
      trunkScale: [0.68, 0.9, 0.68],
      stemCount: 1,
      crownOffsets: [[0, 0, 0], [0.45, 0.06, 0.15], [-0.42, 0.08, -0.12]],
    },
    gleditsia_triacanthos_inermis: {
      leafColor: 0x74b783,
      trunkColor: 0x8a6944,
      crownType: 'umbrella',
      crownScale: [1.25, 0.5, 1.25],
      crownLift: 0.98,
      trunkScale: [0.58, 0.9, 0.58],
      stemCount: 1,
      crownOffsets: [[0, 0, 0], [0, -0.08, 0]],
    },
    pistacia_atlantica: {
      leafColor: 0x6a9c62,
      trunkColor: 0x7f5c3f,
      crownType: 'rounded',
      crownScale: [0.95, 0.95, 0.95],
      crownLift: 0.95,
      trunkScale: [0.62, 0.92, 0.62],
      stemCount: 1,
      crownOffsets: [[0, 0, 0], [0.18, 0.08, -0.15]],
    },
    cercis_siliquastrum: {
      leafColor: 0x8aab73,
      trunkColor: 0x8a6440,
      crownType: 'vase',
      crownScale: [0.7, 1.0, 0.7],
      crownLift: 1.0,
      trunkScale: [0.55, 0.85, 0.55],
      stemCount: 2,
      crownOffsets: [[0, 0, 0]],
    },
    zelkova_serrata: {
      leafColor: 0x4b9461,
      trunkColor: 0x78573a,
      crownType: 'column',
      crownScale: [0.92, 1.35, 0.92],
      crownLift: 1.02,
      trunkScale: [0.66, 0.95, 0.66],
      stemCount: 1,
      crownOffsets: [[0, 0, 0]],
    },
    tilia_cordata: {
      leafColor: 0x3f8a61,
      trunkColor: 0x7d5a3c,
      crownType: 'dome',
      crownScale: [1.15, 1.0, 1.15],
      crownLift: 0.97,
      trunkScale: [0.7, 0.95, 0.7],
      stemCount: 1,
      crownOffsets: [[0, 0, 0], [0.28, 0.05, 0], [-0.25, 0.04, 0.1]],
    },
    quercus_ilex: {
      leafColor: 0x2e6f4c,
      trunkColor: 0x6e4f33,
      crownType: 'dense',
      crownScale: [1.08, 0.98, 1.08],
      crownLift: 0.95,
      trunkScale: [0.7, 0.95, 0.7],
      stemCount: 1,
      crownOffsets: [[0, 0, 0], [0.18, 0.05, -0.12]],
    },
    lagerstroemia_indica: {
      leafColor: 0x7f9f66,
      trunkColor: 0x8b6d4d,
      crownType: 'multi',
      crownScale: [0.78, 0.9, 0.78],
      crownLift: 1.0,
      trunkScale: [0.5, 0.92, 0.5],
      stemCount: 3,
      crownOffsets: [[0, 0, 0], [0.22, 0.12, 0], [-0.2, 0.1, 0.12]],
    },
  }

  return catalog[speciesKey] ?? fallback
}

function buildTreeNode({ tree, index, position, height, canopyBase, sceneMode }) {
  const speciesKey = tree.species_key || tree.speciesKey || ''
  const style = treeStyleForSpecies(speciesKey, index)
  const scaleBoost = sceneMode === 'export' ? 1.02 : 1.08
  const canopyLiftBoost = sceneMode === 'export' ? 0.22 : 0.14
  const trunkHeight = Math.max(5.5, height * 0.76 * scaleBoost)
  const trunkRadius = Math.max(0.22, canopyBase * 0.038 * style.trunkScale[0] * scaleBoost)
  const crownRadius = Math.max(1.9, canopyBase * (0.82 + (tree.shade_potential ?? 0.5) * 0.34) * scaleBoost)

  const node = new THREE.Group()
  node.position.copy(position)

  const makeTrunk = (offsetX = 0, offsetZ = 0, trunkScaleY = 1) => {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(trunkRadius * 0.72, trunkRadius * 0.92, trunkHeight * trunkScaleY, 8),
      new THREE.MeshStandardMaterial({
        color: style.trunkColor,
        roughness: 0.98,
        metalness: 0,
      }),
    )
    trunk.position.set(offsetX, trunkHeight * 0.5 * trunkScaleY, offsetZ)
    trunk.castShadow = true
    return trunk
  }

  const makeCrown = (shape, scale = 1, offset = [0, 0, 0], layerIndex = 0) => {
    const leafTint = new THREE.Color(style.leafColor)
    const crownMaterial = new THREE.MeshStandardMaterial({
      color: leafTint.clone().offsetHSL(0, -0.02, Math.max(-0.08, -layerIndex * 0.035)),
      roughness: 0.93,
      metalness: 0,
      transparent: true,
      opacity: 0.94 - layerIndex * 0.05,
    })
    let geometry
    if (shape === 'cone') {
      geometry = new THREE.ConeGeometry(crownRadius * 0.5 * scale, crownRadius * 1.15 * scale, 10, 1)
    } else if (shape === 'oval') {
      geometry = new THREE.SphereGeometry(crownRadius * 0.92 * scale, 16, 16)
    } else if (shape === 'flat') {
      geometry = new THREE.CylinderGeometry(crownRadius * 0.86 * scale, crownRadius * 0.98 * scale, crownRadius * 0.3 * scale, 14)
    } else if (shape === 'column') {
      geometry = new THREE.CylinderGeometry(crownRadius * 0.56 * scale, crownRadius * 0.68 * scale, crownRadius * 1.4 * scale, 14)
    } else if (shape === 'vase') {
      geometry = new THREE.CylinderGeometry(crownRadius * 0.32 * scale, crownRadius * 0.84 * scale, crownRadius * 1.2 * scale, 12)
    } else {
      geometry = new THREE.SphereGeometry(crownRadius * scale, 16, 16)
    }
    const crown = new THREE.Mesh(geometry, crownMaterial)
    crown.position.set(offset[0], trunkHeight * (style.crownLift + canopyLiftBoost) + offset[1], offset[2])
    crown.scale.set(style.crownScale[0], style.crownScale[1], style.crownScale[2])
    crown.castShadow = true
    return crown
  }

  if (style.stemCount > 1) {
    const stemSpread = Math.max(0.45, canopyBase * 0.08)
    for (let stem = 0; stem < style.stemCount; stem += 1) {
      const angle = (stem / style.stemCount) * Math.PI * 2
      const x = Math.cos(angle) * stemSpread * 0.45
      const z = Math.sin(angle) * stemSpread * 0.45
      node.add(makeTrunk(x, z, 0.95))
    }
  } else {
    node.add(makeTrunk())
  }

  if (style.crownType === 'layered') {
    node.add(makeCrown('flat', 1.0, [0, 0, 0], 0))
    node.add(makeCrown('flat', 0.82, [0, -0.08, 0], 1))
  } else if (style.crownType === 'umbrella') {
    node.add(makeCrown('flat', 1.0, [0, 0.02, 0], 0))
  } else if (style.crownType === 'airy') {
    style.crownOffsets.forEach((offset, layerIndex) => {
      node.add(makeCrown('sphere', 0.84 - layerIndex * 0.08, offset, layerIndex))
    })
  } else if (style.crownType === 'oval') {
    node.add(makeCrown('oval', 1.0, [0, 0, 0], 0))
  } else if (style.crownType === 'column') {
    node.add(makeCrown('column', 1.0, [0, 0, 0], 0))
  } else if (style.crownType === 'vase') {
    node.add(makeCrown('vase', 1.0, [0, 0, 0], 0))
  } else if (style.crownType === 'dense') {
    node.add(makeCrown('sphere', 1.0, [0, 0, 0], 0))
    node.add(makeCrown('sphere', 0.9, [0.12, 0.1, -0.08], 1))
  } else if (style.crownType === 'multi') {
    style.crownOffsets.forEach((offset, layerIndex) => {
      node.add(makeCrown('sphere', 0.82 - layerIndex * 0.07, offset, layerIndex))
    })
  } else if (style.crownType === 'dome') {
    node.add(makeCrown('sphere', 1.0, [0, 0, 0], 0))
    node.add(makeCrown('sphere', 0.88, [0.02, -0.06, 0.02], 1))
  } else {
    node.add(makeCrown('sphere', 1.0, [0, 0, 0], 0))
  }

  return node
}

function getCameraLimits(sceneData, exportMode) {
  if (!exportMode || !sceneData?.bounds?.min || !sceneData?.bounds?.max) {
    return { minRadius: 60, maxRadius: 2000, panScale: 0.0015 }
  }

  const spanX = Math.max(sceneData.bounds.max[0] - sceneData.bounds.min[0], 1)
  const spanY = Math.max(sceneData.bounds.max[1] - sceneData.bounds.min[1], 1)
  const span = Math.max(spanX, spanY)
  return {
    minRadius: Math.max(140, span * 0.35),
    maxRadius: Math.max(900, span * 8),
    panScale: 0.0009,
  }
}

export default function ViewportScene({
  features,
  comfortSamples,
  summary,
  cityName,
  timeLabel,
  treeRoi,
  scene: sceneData,
  liveUtcResult,
  liveAnalysisName,
  shadeThreshold = 50,
  showUtcHeatmap = true,
  showShadeHeatmap = true,
  simulationRadiusM,
  showAreas = true,
  showTrees = true,
  showAnalysisRadiusPreview = true,
}) {
  const mountRef = useRef(null)
  const rendererRef = useRef(null)
  const cameraRef = useRef(null)
  const groundRef = useRef(null)
  const gridRef = useRef(null)
  const radiusPreviewRef = useRef(null)
  const treeGroupRef = useRef(null)
  const areaGroupRef = useRef(null)
  const sphRef = useRef({ theta: 0.68, phi: 0.72, r: 240 })
  const targetRef = useRef(new THREE.Vector3(0, 10, 0))
  const selectedObjectRef = useRef(null)
  const selectionBoxRef = useRef(null)
  const overlayRef = useRef(null)
  const frameRef = useRef(0)
  const dragRef = useRef({ orbit: false, pan: false, last: { x: 0, y: 0 } })
  const pointerRef = useRef({ x: 0, y: 0, moved: false })
  const [viewMode, setViewMode] = useState('persp')
  const [selectedInfo, setSelectedInfo] = useState(null)
  const [infoOpen, setInfoOpen] = useState(true)
  const [resultsOpen, setResultsOpen] = useState(true)
  const [treeOpen, setTreeOpen] = useState(true)

  const sampleByFeature = useMemo(
    () => new Map(comfortSamples.map((sample) => [sample.feature_id, sample])),
    [comfortSamples],
  )

  const exportMode = Boolean(sceneData?.geometry)
  const visibleFeatures = exportMode && Array.isArray(sceneData?.features) && sceneData.features.length > 0 ? sceneData.features : features
  const bounds = useMemo(() => getExportBounds(sceneData, visibleFeatures), [sceneData, visibleFeatures])
  const renderScale = useMemo(() => getSceneScale(bounds), [bounds])
  const cameraLimits = useMemo(() => getCameraLimits(sceneData, exportMode), [sceneData, exportMode])
  const previewRadius = useMemo(() => {
    const radius = Number.parseFloat(simulationRadiusM)
    if (!Number.isFinite(radius) || radius <= 0) return null
    return radius
  }, [simulationRadiusM])
  const heatmapMetrics = useMemo(
    () => getHeatmapMetrics(liveUtcResult, bounds, renderScale, previewRadius),
    [bounds, liveUtcResult, previewRadius, renderScale],
  )
  const exportFrameSizeWorld = useMemo(() => {
    if (!exportMode || !bounds) return 280

    const sceneSpanWorld = Math.max(
      bounds.max[0] - bounds.min[0],
      bounds.max[1] - bounds.min[1],
    ) * renderScale
    const heatmapSpanWorld = liveUtcResult && Number.isFinite(heatmapMetrics.heatmapSizeWorld)
      ? heatmapMetrics.heatmapSizeWorld
      : 0

    return Math.max(280, sceneSpanWorld, heatmapSpanWorld)
  }, [bounds, exportMode, heatmapMetrics.heatmapSizeWorld, liveUtcResult, renderScale])
  const liveShadeMetrics = useMemo(
    () => (
      liveAnalysisName === 'direct_sun_hours'
        ? computeShadeCoverage(liveUtcResult?.grid, Number(liveUtcResult?.time_period_hours), shadeThreshold)
        : null
    ),
    [liveAnalysisName, liveUtcResult?.grid, liveUtcResult?.time_period_hours, shadeThreshold],
  )
  const heatmapTexture = useMemo(() => {
    if (!liveUtcResult) return null
    if (liveAnalysisName === 'direct_sun_hours') {
      if (!showShadeHeatmap) return null
      return buildShadeThresholdTexture(liveUtcResult.grid, Number(liveUtcResult.time_period_hours), shadeThreshold)
    }
    if (!showUtcHeatmap) return null
    return buildHeatmapTexture(liveUtcResult.grid, liveUtcResult.min, liveUtcResult.max)
  }, [liveAnalysisName, liveUtcResult, shadeThreshold, showShadeHeatmap, showUtcHeatmap])

  const updateCamera = useCallback(() => {
    const camera = cameraRef.current
    const sph = sphRef.current
    const tgt = targetRef.current
    if (!camera) return
    camera.position.set(
      tgt.x + sph.r * Math.sin(sph.phi) * Math.sin(sph.theta),
      tgt.y + sph.r * Math.cos(sph.phi),
      tgt.z + sph.r * Math.sin(sph.phi) * Math.cos(sph.theta),
    )
    camera.lookAt(tgt)
  }, [])

  const setView = useCallback((mode) => {
    const preset = views[mode]
    if (!preset) return
    setViewMode(mode)
    sphRef.current = { theta: preset.theta, phi: preset.phi, r: preset.r }
    targetRef.current.copy(preset.target)
    updateCamera()
  }, [updateCamera])

  const captureView = () => {
    const renderer = rendererRef.current
    if (!renderer) return
    const canvas = renderer.domElement
    const url = canvas.toDataURL('image/png')
    const a = document.createElement('a')
    a.href = url
    a.download = `comfortflow_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`
    a.click()
  }

  useEffect(() => {
    if (treeGroupRef.current) {
      treeGroupRef.current.visible = showTrees
    }
  }, [showTrees])

  useEffect(() => {
    if (groundRef.current) {
      groundRef.current.visible = showAreas
    }
    if (gridRef.current) {
      gridRef.current.visible = showAreas
    }
  }, [showAreas])

  useEffect(() => {
    if (radiusPreviewRef.current) {
      radiusPreviewRef.current.visible = showAnalysisRadiusPreview
    }
  }, [showAnalysisRadiusPreview])

  const focusSelected = useCallback(() => {
    const selected = selectedObjectRef.current
    const camera = cameraRef.current
    if (!selected || !camera) return

    const box = new THREE.Box3().setFromObject(selected)
    if (box.isEmpty()) return

    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    const radius = Math.max(size.length() * 0.9, cameraLimits.minRadius)

    targetRef.current.copy(center)
    if (camera.isOrthographicCamera) {
      const zoom = clamp(220 / Math.max(radius * 1.15, 1), 0.65, 4.5)
      camera.zoom = zoom
      camera.updateProjectionMatrix()
    } else {
      sphRef.current.r = clamp(radius * 1.8, cameraLimits.minRadius, cameraLimits.maxRadius)
    }
    updateCamera()
  }, [cameraLimits.maxRadius, cameraLimits.minRadius, updateCamera])

  const clearSelection = useCallback(() => {
    const previous = selectedObjectRef.current
    if (!previous) return
    if (selectionBoxRef.current && previous.parent?.children?.includes(selectionBoxRef.current)) {
      previous.parent.remove(selectionBoxRef.current)
    }
    if (selectionBoxRef.current) {
      selectionBoxRef.current.geometry?.dispose?.()
      selectionBoxRef.current.material?.dispose?.()
      selectionBoxRef.current = null
    }
    selectedObjectRef.current = null
    setSelectedInfo(null)
  }, [])

  const setSelectedObject = useCallback((object) => {
    if (!object) {
      clearSelection()
      return
    }
    const next = object.userData?.selectableRoot || object
    if (selectedObjectRef.current === next) {
      return
    }

    clearSelection()
    selectedObjectRef.current = next
    const box = new THREE.BoxHelper(next, 0x7dd3fc)
    box.material.depthTest = false
    box.renderOrder = 999
    selectionBoxRef.current = box
    next.parent?.add(box)

    const meta = next.userData || {}
    setSelectedInfo({
      label: meta.label || meta.name || meta.featureId || 'Selection',
      kind: meta.kind || 'object',
      featureId: meta.featureId || null,
      source: meta.source || (exportMode ? 'rhino-export' : 'mock-scene'),
    })
  }, [clearSelection, exportMode])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return undefined

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(exportMode ? 0xe6edf5 : 0xe4eaf4)
    scene.fog = new THREE.Fog(exportMode ? 0xe6edf5 : 0xe4eaf4, 800, 2600)

    const initialAspect = mount.clientWidth / Math.max(mount.clientHeight, 1)
    const orthoHeight = exportMode ? exportFrameSizeWorld * 1.2 : 280
    const camera = exportMode
      ? new THREE.OrthographicCamera(
        (-orthoHeight * initialAspect) / 2,
        (orthoHeight * initialAspect) / 2,
        orthoHeight / 2,
        -orthoHeight / 2,
        0.1,
        12000,
      )
      : new THREE.PerspectiveCamera(20, initialAspect, 0.1, 12000)
    cameraRef.current = camera

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
    })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.LinearToneMapping
    renderer.toneMappingExposure = 0.92
    renderer.setSize(mount.clientWidth, mount.clientHeight)
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.display = 'block'
    mount.appendChild(renderer.domElement)
    rendererRef.current = renderer

    const hemi = new THREE.HemisphereLight(0xe8eef5, 0xc8cdd4, 0.95)
    scene.add(hemi)
    const fill = new THREE.DirectionalLight(0xffffff, 0.45)
    fill.position.set(-80, 60, 80)
    scene.add(fill)
    const sunLight = new THREE.DirectionalLight(0xfff8f0, 0.75)
    sunLight.castShadow = true
    sunLight.shadow.mapSize.set(2048, 2048)
    Object.assign(sunLight.shadow.camera, { near: 1, far: 3000, left: -600, right: 600, top: 600, bottom: -600 })
    sunLight.shadow.bias = -0.0005
    sunLight.position.set(-120, 180, 60)
    scene.add(sunLight)
    scene.add(sunLight.target)

    const groundSize = exportMode ? exportFrameSizeWorld * 1.4 : 2000
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(groundSize, groundSize).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: exportMode ? 0xd7e2d7 : 0xb8bfc8, roughness: 0.96, metalness: 0 }),
    )
    ground.receiveShadow = true
    ground.position.y = -0.05
    ground.visible = showAreas
    groundRef.current = ground
    scene.add(ground)

    const grid = new THREE.GridHelper(groundSize, exportMode ? 28 : 24, 0xd1d8e4, 0xc7cfdb)
    grid.position.y = 0.01
    grid.material.transparent = true
    grid.material.opacity = 0.22
    grid.visible = showAreas
    gridRef.current = grid
    scene.add(grid)

    let heatmapPlane = null
    if (heatmapTexture) {
      // Render the heatmap on the EXACT footprint that was analysed, in model-local
      // metres, so the raster lines up 1:1 with the geometry. The analysis polygon is
      // the model footprint rectangle (== `bounds`); the backend also echoes it as
      // `footprint_model`. Size a RECTANGULAR plane from that (cols -> east/world X,
      // rows -> north/world Z) instead of forcing a square sized by the radius slider.
      const footprint = liveUtcResult?.footprint_model
      const fpMin = Array.isArray(footprint?.min) ? footprint.min : bounds?.min
      const fpMax = Array.isArray(footprint?.max) ? footprint.max : bounds?.max
      if (fpMin && fpMax) {
        const widthM = Math.max(fpMax[0] - fpMin[0], 0.001)
        const heightM = Math.max(fpMax[1] - fpMin[1], 0.001)
        const centerModel = Array.isArray(footprint?.center)
          ? footprint.center
          : [(fpMin[0] + fpMax[0]) / 2, (fpMin[1] + fpMax[1]) / 2, (fpMin[2] + fpMax[2]) / 2]
        const heatmapAnchor = mapExportPoint(centerModel, bounds, renderScale)
        const heatmapMaterial = new THREE.MeshBasicMaterial({
          map: heatmapTexture,
          transparent: true,
          opacity: 0.68,
          depthWrite: false,
          depthTest: false,
          side: THREE.DoubleSide,
        })
        heatmapMaterial.toneMapped = false
        heatmapPlane = new THREE.Mesh(
          new THREE.PlaneGeometry(widthM * renderScale, heightM * renderScale).rotateX(-Math.PI / 2),
          heatmapMaterial,
        )
        // mapExportPoint negates model X (east -> world -X); scale.x = -1 keeps the
        // texture's east aligned. With flipGridVertical removed, grid row 0 (south)
        // maps to world -Z and north to +Z, matching the building geometry.
        heatmapPlane.scale.x = -1
        heatmapPlane.position.set(heatmapAnchor.x, 0.14, heatmapAnchor.z)
        heatmapPlane.renderOrder = 20
        scene.add(heatmapPlane)
      }
    }

    let radiusPreview = null
    if (previewRadius) {
      const previewSize = previewRadius * renderScale
      radiusPreview = buildDashedSquare(previewSize)
      const footprintAnchor = getFootprintAnchor(sceneData, bounds)
      const previewAnchor = mapExportPoint(footprintAnchor, bounds, renderScale)
      radiusPreview.position.x = previewAnchor.x
      radiusPreview.position.z = previewAnchor.z
      radiusPreview.visible = showAnalysisRadiusPreview
      radiusPreviewRef.current = radiusPreview
      scene.add(radiusPreview)
    }

    const root = new THREE.Group()
    scene.add(root)

    const areaGroup = new THREE.Group()
    areaGroupRef.current = areaGroup
    root.add(areaGroup)
    const comfortGroup = new THREE.Group()
    root.add(comfortGroup)
    const geometryGroup = new THREE.Group()
    root.add(geometryGroup)
    const treeGroup = new THREE.Group()
    treeGroupRef.current = treeGroup
    root.add(treeGroup)
    const labelGroup = new THREE.Group()
    root.add(labelGroup)
    const selectableRoots = []

    const registerSelectable = (object, meta) => {
      object.userData = {
        ...object.userData,
        selectable: true,
        selectableRoot: object,
        ...meta,
      }
      selectableRoots.push(object)
      return object
    }

    if (exportMode && sceneData?.geometry) {
      const geometryEntries = [
        ...sceneData.geometry.buildings,
        ...sceneData.geometry.walkways,
        ...sceneData.geometry.plazas,
        ...sceneData.geometry.playgrounds,
        ...sceneData.geometry.waiting_areas,
        ...sceneData.geometry.car_parks,
        ...sceneData.geometry.ground,
      ]

      geometryEntries.forEach((item) => {
        const geometry = geometryToMesh(item, bounds, renderScale)
        const kind = item.surface_type || item.kind
        const palette = materialForKind(kind)
        const solidBuilding = kind === 'building'
        const material = new THREE.MeshStandardMaterial({
          color: palette.color,
          roughness: palette.roughness,
          metalness: 0.02,
          transparent: !solidBuilding && palette.opacity < 1,
          opacity: solidBuilding ? 1 : palette.opacity,
          side: solidBuilding ? THREE.DoubleSide : THREE.FrontSide,
        })
        const mesh = new THREE.Mesh(geometry, material)
        mesh.castShadow = true
        mesh.receiveShadow = true
        const group = new THREE.Group()
        group.add(mesh)
        registerSelectable(group, {
          featureId: item.id,
          kind,
          label: item.name,
          source: 'rhino-export',
        })
        if (kind === 'building') {
          geometryGroup.add(group)
        } else {
          areaGroup.add(group)
        }
      })

      sceneData.geometry.trees.forEach((tree, index) => {
        const position = mapExportPoint(tree.position, bounds, renderScale)
        const height = Math.max(6, tree.height_m * renderScale)
        const canopyBase = Math.max(2.5, tree.canopy_radius_m * renderScale)
        const treeNode = buildTreeNode({
          tree,
          index,
          position,
          height,
          canopyBase,
          sceneMode: 'export',
        })
        registerSelectable(treeNode, {
          featureId: tree.id,
          kind: 'tree',
          label: tree.name || tree.species_key || `Tree ${index + 1}`,
          source: 'rhino-export',
        })
        treeGroup.add(treeNode)
      })
    } else {
      const buildings = new THREE.Group()
      root.add(buildings)

      visibleFeatures.forEach((feature, index) => {
        const sample = sampleByFeature.get(feature.id)
        const classification = sample?.classification ?? 'Comfortable'
        const palette = comfortClassPalette[classification] ?? comfortClassPalette.Comfortable
        const color = hexToThree(palette.color)
        const height = 16 + (sample?.comfort_flow_index ?? 0.4) * 48 + index * 0.8
        const base = legacyFeaturePoint(feature)
        const width = feature.kind === 'heat_trap' ? 30 : 24
        const depth = feature.kind === 'wind_discomfort' ? 18 : 24
        const material = new THREE.MeshStandardMaterial({
          color,
          roughness: 0.75,
          metalness: 0.05,
          transparent: false,
          opacity: 1,
          side: THREE.DoubleSide,
        })
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material)
        mesh.position.set(base.x, height / 2, base.z)
        mesh.castShadow = true
        mesh.receiveShadow = true
        const buildingNode = new THREE.Group()
        buildingNode.add(mesh)
        registerSelectable(buildingNode, {
          featureId: feature.id,
          kind: feature.kind,
          label: feature.name,
          source: 'mock-scene',
        })
        buildings.add(buildingNode)

        const halo = new THREE.Mesh(
          new THREE.CylinderGeometry(10, 12, 0.8, 40, 1, true),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.16,
            side: THREE.DoubleSide,
          }),
        )
        halo.position.set(base.x, 0.4, base.z)
        comfortGroup.add(halo)
      })

      treeRoi.forEach((tree, index) => {
        const x = (0.18 + index * 0.18) * 220 - 110
        const z = (0.78 - index * 0.05) * 220 - 110
        const treeNode = buildTreeNode({
          tree: { species_key: ['platanus_acerifolia', 'gleditsia_triacanthos_inermis', 'zelkova_serrata'][index % 3], shade_potential: 0.7 },
          index,
          position: new THREE.Vector3(x, 0, z),
          height: 12 + index * 2,
          canopyBase: 8 + index,
          sceneMode: 'mock',
        })
        registerSelectable(treeNode, {
          featureId: tree.zone_id,
          kind: 'tree',
          label: tree.label,
          source: 'mock-scene',
        })
        treeGroup.add(treeNode)
      })
    }

      const pointsGeometry = new THREE.BufferGeometry()
    const positions = []
    const colors = []
    const pointCount = exportMode ? 260 : 480
    for (let i = 0; i < pointCount; i += 1) {
      positions.push((Math.random() - 0.5) * 220, Math.random() * 18 + 0.4, (Math.random() - 0.5) * 220)
      const t = Math.random()
      colors.push(0.12 + t * 0.15, 0.48 + t * 0.35, 0.8 + t * 0.2)
    }
    pointsGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    pointsGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    const pointMaterial = new THREE.PointsMaterial({
      size: 0.45,
      vertexColors: true,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    })
    const points = new THREE.Points(pointsGeometry, pointMaterial)
    comfortGroup.add(points)

    const overlayText = overlayRef.current

    const projectOverlay = () => {
      if (!overlayText) return
      overlayText.innerHTML = ''
      return
      const rect = mount.getBoundingClientRect()
      const camera = cameraRef.current
      const overlayFeatures = exportMode && sceneData?.features?.length ? sceneData.features : visibleFeatures
      const visibleRefs = overlayFeatures.slice(0, 6)
      overlayText.innerHTML = visibleRefs
        .map((item) => {
          const sample = sampleByFeature.get(item.id)
          const worldPoint = featureWorldPoint(item, sceneData, renderScale, bounds)
          const anchor = worldPoint.clone()
          anchor.y += exportMode ? 14 : 18 + (sample?.comfort_flow_index ?? 0.4) * 45
          const v = anchor.project(camera)
          const x = ((v.x + 1) / 2) * rect.width
          const y = ((1 - v.y) / 2) * rect.height
          return `<div class="scene-label" style="transform:translate(${x}px, ${y}px)">${sample?.classification ?? item.name ?? 'Comfortable'}</div>`
        })
        .join('')
    }

    const animate = () => {
      frameRef.current += 1
      points.rotation.y += 0.0014
      points.rotation.x = Math.sin(frameRef.current * 0.003) * 0.07
      comfortGroup.children.forEach((child, index) => {
        child.rotation.y += 0.002 + index * 0.00005
        child.position.y = (child.position.y || 0) + Math.sin(frameRef.current * 0.02 + index) * 0.001
      })
      treeGroup.children.forEach((child, index) => {
        if (child.geometry?.type === 'SphereGeometry') {
          child.rotation.y += 0.002 + index * 0.00015
        }
      })
      projectOverlay()
      renderer.render(scene, camera)
      animationHandle = requestAnimationFrame(animate)
    }

    const onResize = () => {
      const width = mount.clientWidth
      const height = mount.clientHeight
      renderer.setSize(width, height)
      if (camera.isOrthographicCamera) {
        const aspect = width / Math.max(height, 1)
        const orthoHeight = exportMode ? exportFrameSizeWorld * 1.2 : 280
        camera.left = (-orthoHeight * aspect) / 2
        camera.right = (orthoHeight * aspect) / 2
        camera.top = orthoHeight / 2
        camera.bottom = -orthoHeight / 2
      } else {
        camera.aspect = width / height
      }
      camera.updateProjectionMatrix()
    }

    const getMouse = (event) => {
      const rect = mount.getBoundingClientRect()
      return {
        x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
        y: -(((event.clientY - rect.top) / rect.height) * 2 - 1),
      }
    }

    const raycaster = new THREE.Raycaster()
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    const findSelectableRoot = (object) => {
      let current = object
      while (current) {
        if (current.userData?.selectable) return current
        current = current.parent
      }
      return null
    }

    const onMouseDown = (event) => {
      if (event.button === 1) {
        dragRef.current.orbit = true
      } else if (event.button === 2) {
        dragRef.current.pan = true
      }
      dragRef.current.last = { x: event.clientX, y: event.clientY }
      pointerRef.current = { x: event.clientX, y: event.clientY, moved: false }
      event.preventDefault()
    }

    const onMouseMove = (event) => {
      const drag = dragRef.current
      const cameraInstance = cameraRef.current
      const sph = sphRef.current
      const dx = event.clientX - drag.last.x
      const dy = event.clientY - drag.last.y
      const pointer = pointerRef.current
      if (Math.abs(event.clientX - pointer.x) > 4 || Math.abs(event.clientY - pointer.y) > 4) {
        pointer.moved = true
      }
      if (drag.orbit) {
        sph.theta -= dx * 0.005
        sph.phi = clamp(sph.phi + dy * 0.005, 0.05, Math.PI * 0.46)
        updateCamera()
      }
      if (drag.pan) {
        const panSpeed = sph.r * cameraLimits.panScale
        const right = new THREE.Vector3().crossVectors(cameraInstance.getWorldDirection(new THREE.Vector3()), new THREE.Vector3(0, 1, 0)).normalize()
        const up = new THREE.Vector3(0, 1, 0)
        targetRef.current.addScaledVector(right, -dx * panSpeed)
        targetRef.current.addScaledVector(up, -dy * panSpeed)
        updateCamera()
      }
      drag.last = { x: event.clientX, y: event.clientY }
    }

    const onMouseUp = (event) => {
      const pointer = pointerRef.current
      if (event.button === 0 && !dragRef.current.orbit && !dragRef.current.pan && !pointer.moved) {
        const mouse = getMouse({ clientX: pointer.x, clientY: pointer.y })
        raycaster.setFromCamera(mouse, cameraRef.current)
        const hits = raycaster.intersectObjects(selectableRoots, true)
        const hit = hits.find((entry) => findSelectableRoot(entry.object))
        if (hit) {
          setSelectedObject(findSelectableRoot(hit.object))
        } else {
          clearSelection()
        }
      }
      dragRef.current.orbit = false
      dragRef.current.pan = false
    }

    const onWheel = (event) => {
      event.preventDefault()
      const sph = sphRef.current
      const cameraInstance = cameraRef.current
      if (cameraInstance.isOrthographicCamera) {
        const previousZoom = cameraInstance.zoom
        const zoomFactor = event.deltaY > 0 ? 0.9 : 1.1
        const newZoom = clamp(previousZoom * zoomFactor, 0.5, 5)
        const worldZoomFactor = 1 - previousZoom / newZoom

        const mouse = getMouse(event)
        raycaster.setFromCamera(mouse, cameraInstance)
        const worldPt = new THREE.Vector3()
        const hit = raycaster.ray.intersectPlane(groundPlane, worldPt)
        if (hit) {
          targetRef.current.addScaledVector(worldPt.clone().sub(targetRef.current), worldZoomFactor)
        }
        cameraInstance.zoom = newZoom
        cameraInstance.updateProjectionMatrix()
        updateCamera()
        return
      }

      const zoomSpeed = Math.max(0.5, sph.r * 0.05)
      const delta = Math.sign(event.deltaY) * zoomSpeed
      const newR = clamp(sph.r + delta, cameraLimits.minRadius, cameraLimits.maxRadius)
      const zoomFactor = 1 - newR / sph.r

      const mouse = getMouse(event)
      raycaster.setFromCamera(mouse, cameraInstance)
      const worldPt = new THREE.Vector3()
      const hit = raycaster.ray.intersectPlane(groundPlane, worldPt)
      if (hit) {
        targetRef.current.addScaledVector(worldPt.clone().sub(targetRef.current), zoomFactor)
      }
      sph.r = newR
      updateCamera()
    }

    const onContextMenu = (event) => event.preventDefault()

    const onKeyDown = (event) => {
      if (event.key === 'f' || event.key === 'F') {
        event.preventDefault()
        focusSelected()
      }
    }

    mount.addEventListener('mousedown', onMouseDown)
    mount.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    mount.addEventListener('wheel', onWheel, { passive: false })
    mount.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('resize', onResize)
    window.addEventListener('keydown', onKeyDown)

    sphRef.current = exportMode
      ? { theta: views.iso.theta, phi: views.iso.phi, r: Math.max(340, cameraLimits.minRadius * 1.25) }
      : { theta: views.persp.theta, phi: views.persp.phi, r: views.persp.r }
    targetRef.current.copy(exportMode ? views.iso.target : views.persp.target)
    if (exportMode && camera.isOrthographicCamera) {
      camera.zoom = 1
      camera.updateProjectionMatrix()
    }
    setViewMode(exportMode ? 'iso' : 'persp')
    updateCamera()

    let animationHandle = 0
    animate()

    return () => {
      cancelAnimationFrame(animationHandle)
      mount.removeEventListener('mousedown', onMouseDown)
      mount.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      mount.removeEventListener('wheel', onWheel)
      mount.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('keydown', onKeyDown)

      clearSelection()
      disposeObject3D(scene)
      pointsGeometry.dispose()
      pointMaterial.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement)
      }
      groundRef.current = null
      gridRef.current = null
      radiusPreviewRef.current = null
      treeGroupRef.current = null
      areaGroupRef.current = null
    }
    }, [bounds, cameraLimits.maxRadius, cameraLimits.minRadius, cameraLimits.panScale, clearSelection, exportFrameSizeWorld, exportMode, focusSelected, heatmapMetrics, heatmapTexture, previewRadius, renderScale, sceneData, sampleByFeature, setSelectedObject, treeRoi, updateCamera, visibleFeatures])

  return (
    <div className="viewport-shell">
      <div className="viewport" ref={mountRef}>
        <div className="vover" ref={overlayRef} />
        <div className="estate" style={{ display: 'none' }}>
          <span className="ei">Loading</span>
          <div className="et">Loading Urban Climate View</div>
          <div className="es">Orbit - Pan - Cursor zoom - View presets</div>
        </div>
      </div>

      <div className="fp legend" id="legendPanel">
        <div className="lt">Legend</div>
        <div className="legend-list">
          <div className="lr"><div className="lsw" style={{ background: '#bad8ee', border: '1px solid #cfe3f5' }} />Context Buildings</div>
          <div className="lr"><div className="lsw" style={{ background: '#22c55e' }} />Tree Canopy</div>
        </div>
      </div>

      <div className="right-panel" id="rightPanel">
        <div className="info-panel">
          <button className="ipt" type="button" onClick={() => setInfoOpen((value) => !value)}>
            <span>Information</span>
            <span className="sv-chevron">{infoOpen ? '▾' : '▸'}</span>
          </button>
          {infoOpen ? (
            <div className="sec-body">
              <div className="ipr"><span>Nearest place</span><span className="ipv">{cityName}</span></div>
              <div className="ipr"><span>Date</span><span className="ipv">{timeLabel}</span></div>
              <div className="ipr"><span>Scenario</span><span className="ipv">{summary.peak_heat_trap}</span></div>
              <div className="ipr"><span>Selected</span><span className="ipv">{selectedInfo?.label ?? 'None'}</span></div>
              <div className="ipr"><span>Type</span><span className="ipv">{selectedInfo?.kind ?? '---'}</span></div>
            </div>
          ) : null}
        </div>

        <div className="results-panel">
          <button className="rp-title" type="button" onClick={() => setResultsOpen((value) => !value)}>
            <span>Comfort Results</span>
            <span className="sv-chevron">{resultsOpen ? '▾' : '▸'}</span>
          </button>
          {resultsOpen ? (
            <div className="sec-body">
              {liveAnalysisName === 'direct_sun_hours' && liveShadeMetrics ? (
                <div className="rcc pass" style={{ marginBottom: 12 }}>
                  <div className="rcc-hd">
                    <div className="rcc-nm">Shade Coverage</div>
                    <div className="rcc-badge pass">{shadeThreshold}% threshold</div>
                  </div>
                  <div className="rcc-pct">{liveShadeMetrics.siteShadedPercentage.toFixed(1)}%</div>
                  <div className="rcc-bar-bg">
                    <div
                      className="rcc-bar"
                      style={{
                        width: `${Math.round(liveShadeMetrics.siteShadedPercentage)}%`,
                        background: '#22c55e',
                      }}
                    />
                  </div>
                  <div className="rcc-stats">
                    <span>Mean shade {liveShadeMetrics.meanShadePercentage.toFixed(1)}%</span>
                    <span>{liveShadeMetrics.coveredCells}/{liveShadeMetrics.validCells} cells</span>
                  </div>
                </div>
              ) : null}
              {comfortSamples.map((sample) => (
                <div
                  className={`rcc ${sample.classification === 'Heat Trap' || sample.classification === 'Wind Discomfort Zone' || sample.classification === 'False Shade' ? 'fail' : 'pass'}`}
                  key={sample.feature_id}
                >
                  <div className="rcc-hd">
                    <div className="rcc-nm">{sample.feature_id}</div>
                    <div className={`rcc-badge ${sample.classification === 'Heat Trap' || sample.classification === 'Wind Discomfort Zone' || sample.classification === 'False Shade' ? 'fail' : 'pass'}`}>
                      {sample.classification}
                    </div>
                  </div>
                  <div className="rcc-pct">{Math.round(sample.comfort_flow_index * 100)}%</div>
                  <div className="rcc-bar-bg">
                    <div className="rcc-bar" style={{ width: `${Math.round(sample.comfort_flow_index * 100)}%`, background: comfortClassPalette[sample.classification]?.color ?? '#7dd3fc' }} />
                  </div>
                  <div className="rcc-stats">
                    <span>UTCI {sample.utci.toFixed(1)} C</span>
                    <span>SVF {sample.svf.toFixed(2)}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>


        <div className="view-btns">
          <button className={`vbtn ${viewMode === 'persp' ? 'active' : ''}`} onClick={() => setView('persp')}>3D</button>
          <button className={`vbtn ${viewMode === 'iso' ? 'active' : ''}`} onClick={() => setView('iso')}>ISO</button>
          <button className={`vbtn ${viewMode === 'top' ? 'active' : ''}`} onClick={() => setView('top')}>Top</button>
          <button className={`vbtn ${viewMode === 'front' ? 'active' : ''}`} onClick={() => setView('front')}>Front</button>
          <button className={`vbtn ${viewMode === 'right' ? 'active' : ''}`} onClick={() => setView('right')}>Right</button>

          <button className="vbtn" onClick={captureView} title="Export view as PNG">Download</button>
        </div>

        <div className="tree-stats-panel">
          <button className="ts-title" type="button" onClick={() => setTreeOpen((value) => !value)}>
            <span>Tree ROI</span>
            <span className="sv-chevron">{treeOpen ? '▾' : '▸'}</span>
          </button>
          {treeOpen ? (
            <div className="sec-body">
              {treeRoi.map((tree) => (
                <div className="tree-info" key={tree.zone_id}>
                  <div className="tree-sel-name">{tree.label}</div>
                  <div>ROI score: {tree.thermal_roi_score.toFixed(2)}</div>
                  <div>UTCI reduction: {tree.utci_reduction_c.toFixed(1)} C</div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>

    </div>
  )
}
