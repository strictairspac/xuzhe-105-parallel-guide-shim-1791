import type { Item, OriginalFlag, Parameters, Recheck, RecheckMissing, RecheckPoint, Sample, Snapshot } from '../core/types'

const EPSILON = 1e-9

type Aligned = Omit<Recheck, 'id' | 'at'>

function numbers(run: Snapshot): { near: number; far: number; limit: number } | undefined {
  const values = run.parameters as Parameters
  const near = Number(values.near)
  const far = Number(values.far)
  const limit = Number(values.limit)
  if (![near, far, limit].every(Number.isFinite)) return
  return { near, far, limit }
}

function originalFlag(run: Snapshot, id: string): OriginalFlag | undefined {
  const finding = run.result.findings.find(row => row.id === id)
  if (!finding) return
  return { tone: finding.tone, value: finding.value, detail: finding.detail }
}

/**
 * 把两次演算对齐到同一口径，再判断优劣。
 *
 * 原始读数优先取演算快照自带的 samples；旧快照未带读数时，按当时的
 * 输入记录 id 从当前配对记录恢复，并标明来源，提示记录若已改动需重跑。
 *
 * 对齐规则：
 * 1. 基准拟合只用两版共同位置，两版共用同一条基准线；
 * 2. 垫片插值区间统一到共同位置的起止端点，两版都按同一区间插值；
 * 3. 单方独有的位置只登记为“未测”，不参与峰值计算，也不计为好转；
 * 4. 两版目标容差不同、或同一位置读数不一致时，不判优劣。
 *
 * 两版原始快照不被改写，对齐结果另存为复核记录。
 */
export function alignRuns(left: Snapshot, right: Snapshot, items: Item[] = []): Aligned {
  const base: Aligned = {
    leftRunId: left.id, rightRunId: right.id,
    leftScenario: left.scenario, rightScenario: right.scenario,
    status: 'aligned', reason: '',
    leftPoints: [], rightPoints: [], points: [], missing: [],
    basis: null, leftMax: null, rightMax: null,
    leftSource: 'snapshot', rightSource: 'snapshot', degraded: '',
    verdict: 'incomparable', headline: '', detail: '',
  }
  const stop = (reason: string): Aligned => ({
    ...base, status: 'incomparable', verdict: 'incomparable',
    headline: '无法按同一口径判定优劣', reason, detail: reason,
  })

  const recovered = (run: Snapshot): Sample[] => items
    .filter(item => run.inputs.some(input => input.endsWith(' · ' + item.id)))
    .map(item => ({
      id: item.id, name: item.name,
      position: Number(item.values.position),
      reference: Number(item.values.reference),
      guide: Number(item.values.guide),
    }))

  const leftPoints = left.samples?.length ? left.samples : recovered(left)
  const rightPoints = right.samples?.length ? right.samples : recovered(right)
  const leftSource = left.samples?.length ? 'snapshot' : 'records'
  const rightSource = right.samples?.length ? 'snapshot' : 'records'
  if (!leftPoints.length || !rightPoints.length) {
    return stop('至少一版演算快照既没有保存原始读数，也无法按记录恢复。请按相同测点和相同边界重跑后再判。')
  }
  const degraded = (leftSource === 'records' || rightSource === 'records')
    ? '有版本未随演算保存原始读数，已按当前配对记录恢复；若记录事后被改动，需以同点同边界重跑结果为准。'
    : ''
  Object.assign(base, { leftPoints, rightPoints, leftSource, rightSource, degraded })

  const positionsOf = (points: Sample[]) => new Set(points.map(row => row.position))
  for (const points of [leftPoints, rightPoints]) {
    if (positionsOf(points).size !== points.length) return stop('存在重复的轴向位置，无法用共同测点拟合基准。')
  }

  const parameters = { left: numbers(left), right: numbers(right) }
  if (!parameters.left || !parameters.right) return stop('演算参数缺少有效的近端/远端增厚或目标残差。')

  const indexOf = (points: Sample[]) => new Map(points.map(row => [row.position, row]))
  const leftAt = indexOf(leftPoints)
  const rightAt = indexOf(rightPoints)
  const common = [...leftAt.keys()].filter(position => rightAt.has(position)).sort((a, b) => a - b)
  if (common.length < 2) return stop('两版共同位置少于两个，无法在同一组测点上拟合基准。')

  const readingsDiffer = common.some(position => {
    const a = leftAt.get(position)!
    const b = rightAt.get(position)!
    return Math.abs(a.reference - b.reference) > EPSILON || Math.abs(a.guide - b.guide) > EPSILON
  })
  if (readingsDiffer) return stop('同一位置的两版原始读数不同，属于两次不同测量。请在同一测点读取同一组数值重跑后再判。')

  // 单一基准：只用共同测点、两版共用。
  const rows = common.map(position => rightAt.get(position)!)
  const meanX = rows.reduce((sum, row) => sum + row.position, 0) / rows.length
  const meanHeight = rows.reduce((sum, row) => sum + row.reference, 0) / rows.length
  const squared = rows.reduce((sum, row) => sum + (row.position - meanX) ** 2, 0)
  const slope = rows.reduce((sum, row) => sum + (row.position - meanX) * (row.reference - meanHeight), 0) / squared

  const start = common[0]
  const end = common[common.length - 1]
  const shift = (position: number, run: { near: number; far: number }) =>
    end === start ? run.near : run.near + (run.far - run.near) * (position - start) / (end - start)

  const points: RecheckPoint[] = common.map(position => {
    const row = rightAt.get(position)!
    const predicted = meanHeight + slope * (position - meanX)
    const raw = row.guide - predicted
    const shiftLeft = shift(position, parameters.left!)
    const shiftRight = shift(position, parameters.right!)
    return {
      id: row.id, name: row.name, position, reference: row.reference, guide: row.guide,
      predicted, raw, shiftLeft, shiftRight,
      correctedLeft: raw + shiftLeft,
      correctedRight: raw + shiftRight,
    }
  })

  const missing: RecheckMissing[] = [
    ...[...leftAt.keys()].filter(position => !rightAt.has(position)).sort((a, b) => a - b).map(position => {
      const row = leftAt.get(position)!
      return {
        position, name: row.name, side: 'left' as const, original: originalFlag(left, row.id),
        detail: '比较版未测该位置，不计入比较，也不能据此判定基准版更好。',
      }
    }),
    ...[...rightAt.keys()].filter(position => !leftAt.has(position)).sort((a, b) => a - b).map(position => {
      const row = rightAt.get(position)!
      return {
        position, name: row.name, side: 'right' as const, original: originalFlag(right, row.id),
        detail: '基准版未测该位置，不计入比较，也不能据此判定比较版更好。',
      }
    }),
  ]

  const leftMax = Math.max(...points.map(row => Math.abs(row.correctedLeft)))
  const rightMax = Math.max(...points.map(row => Math.abs(row.correctedRight)))
  const sameLimit = Math.abs(parameters.left.limit - parameters.right.limit) <= EPSILON
  const basis = {
    fitPositions: common,
    start, end,
    limitLeft: parameters.left.limit,
    limitRight: parameters.right.limit,
    sameLimit,
    fit: `两版共用同一条基准线：仅用共同测点 ${common.join('、')} mm 的基准轨高度作最小二乘拟合（斜度 ${(slope * 1000).toFixed(3)} mm/m）`,
    shim: `两版各用自身近端/远端增厚参数，但统一在共同区间 ${start}–${end} mm 上线性插值`,
  }
  const missingNote = missing.length
    ? `另有 ${missing.length} 个位置仅一版测量，已单列且不参与判定。`
    : '两版测点集合一致，全部位置参与比较。'

  if (!sameLimit) {
    return {
      ...base, points, missing, basis, leftMax, rightMax,
      verdict: 'incomparable', headline: '两版容差不同，不能判优劣',
      detail: `两版目标残差不同（${parameters.left.limit} mm / ${parameters.right.limit} mm），通过口径不一致，不能判优劣。${missingNote}`,
    }
  }

  const limit = parameters.left.limit
  const outcome = (value: number) => value <= limit ? '在容差内' : '超出容差'
  const smaller = Math.abs(leftMax - rightMax) <= EPSILON ? 'equal' : leftMax < rightMax ? 'left' : 'right'
  const fixNote = degraded ? ' ' + degraded : ''
  const alignedDetail = [
    `仅比较共同位置 ${common.join('、')} mm；基准版最大 ${leftMax.toFixed(3)} mm（${outcome(leftMax)}），比较版最大 ${rightMax.toFixed(3)} mm（${outcome(rightMax)}）。`,
    missingNote,
    '两版原始结论按各自测区与插值区间生成，不能直接据此判优劣。',
  ].join(' ') + fixNote

  if (missing.length || degraded) {
    const which = smaller === 'equal' ? '两版在共同位置一致' : smaller === 'left' ? '共同位置下基准版残差更小' : '共同位置下比较版残差更小'
    const cause = degraded
      ? '原始读数未随演算快照保存，当前比对依据来自现行记录，不能视为原始读数，需同点同边界重跑后再判。'
      : `${missingNote} 需补齐同点同边界复测后才能最终判定。`
    return {
      ...base, points, missing, basis, leftMax, rightMax,
      verdict: 'incomplete',
      headline: degraded ? '原始读数来源不可靠，需重跑后判定' : '未测位置未补齐，结论不完整',
      detail: `${which}；但 ${cause}${alignedDetail}`,
    }
  }

  const headline = smaller === 'equal' ? '同口径下两版结果一致' : smaller === 'left' ? '同口径下基准版残差更小' : '同口径下比较版残差更小'
  return {
    ...base, points, missing, basis, leftMax, rightMax,
    verdict: smaller, headline, detail: alignedDetail,
  }
}
