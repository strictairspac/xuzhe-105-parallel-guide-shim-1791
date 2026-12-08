import type { Handoff, Recheck, Snapshot } from './types'
import { meta, rowTime } from './workspace'

function download(prefix: string, id: string, payload: unknown) {
  const text = JSON.stringify(payload, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: meta.slug + '-' + prefix + '-' + id.slice(0, 8) + '.json',
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportHandoff(run: Snapshot, handoff?: Handoff) {
  download('', run.id, { workspace: meta.title, run, handoff: handoff ?? null })
}

const toneLabel = { good: '通过', warn: '需复核', neutral: '记录' } as const

/** 导出复核单：两版原始参数/测点/当时结论原样保留，另附同口径比较依据与最终判断。 */
export function exportReview(recheck: Recheck, baseline: Snapshot, candidate: Snapshot) {
  const original = (run: Snapshot) => ({
    runId: run.id,
    at: run.at,
    scenario: run.scenario,
    parameters: run.parameters,
    inputs: run.inputs,
    samples: run.samples ?? [],
    headline: run.result.headline,
    summary: run.result.summary,
    metrics: run.result.metrics,
    findings: run.result.findings,
  })
  download('review', recheck.id, {
    workspace: meta.title,
    kind: '同口径复核单',
    generatedAt: rowTime(recheck.at),
    generatedAtIso: recheck.at,
    baseline: original(baseline),
    candidate: original(candidate),
    recheck: {
      leftRunId: recheck.leftRunId,
      rightRunId: recheck.rightRunId,
      leftScenario: recheck.leftScenario,
      rightScenario: recheck.rightScenario,
      status: recheck.status,
      leftPoints: recheck.leftPoints,
      rightPoints: recheck.rightPoints,
      leftSource: recheck.leftSource,
      rightSource: recheck.rightSource,
      degraded: recheck.degraded,
      commonPositions: recheck.basis?.fitPositions ?? [],
      basis: recheck.basis,
      points: recheck.points,
      missing: recheck.missing,
      leftMax: recheck.leftMax,
      rightMax: recheck.rightMax,
      verdict: recheck.verdict,
      verdictLabel: recheck.headline,
      headline: recheck.headline,
      detail: recheck.detail,
    },
    caveats: [
      '两版原始结论按各自测区拟合基准、按各自端点区间插值，口径不同，不能直接并排判优劣。',
      '本次对照只比较两版共同位置；单方缺失的位置不参与判定，也不计为好转。',
      recheck.missing.some(row => row.original && row.original.tone === 'warn')
        ? '单方缺失位置的原结论含“需复核”项；原始口径内的超差不会因未被对方复测而消失。'
        : '单方缺失位置的原结论见上方 missing 字段，仅供备查。',
      recheck.degraded || '原始读数均取自演算快照。',
    ],
    originalTone: Object.fromEntries(
      [...baseline.result.findings, ...candidate.result.findings].map(finding => [finding.id, toneLabel[finding.tone]]),
    ),
  })
}
