function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

export function computeShadeCoverage(grid, periodHours, thresholdPercent) {
  if (!Array.isArray(grid) || !grid.length || !Number.isFinite(periodHours) || periodHours <= 0) {
    return null
  }

  const threshold = clamp(Number.isFinite(thresholdPercent) ? thresholdPercent : 50, 0, 100) / 100
  let validCells = 0
  let coveredCells = 0
  let shadeFractionSum = 0

  for (const row of grid) {
    if (!Array.isArray(row)) continue
    for (const value of row) {
      if (value == null) continue
      const hours = Number(value)
      if (!Number.isFinite(hours)) continue
      const shadeFraction = clamp(1 - hours / periodHours, 0, 1)
      validCells += 1
      shadeFractionSum += shadeFraction
      if (shadeFraction >= threshold) {
        coveredCells += 1
      }
    }
  }

  if (!validCells) {
    return null
  }

  const siteShadedFraction = coveredCells / validCells
  const meanShadeFraction = shadeFractionSum / validCells

  return {
    thresholdPercent: Math.round(threshold * 100),
    validCells,
    coveredCells,
    siteShadedFraction,
    siteShadedPercentage: siteShadedFraction * 100,
    meanShadeFraction,
    meanShadePercentage: meanShadeFraction * 100,
  }
}
