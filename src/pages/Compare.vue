<script setup lang="ts">
import { computed, ref } from 'vue'
import { controls } from '../domain/controls'
import { exportReview } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import type { Snapshot } from '../core/types'
import { useWorkspace, workspace } from '../store'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const baselineId = ref(app.state.runs[1]?.id ?? app.state.runs[0]?.id ?? '')
const candidateId = ref(app.state.runs[0]?.id ?? '')
const changesOnly = ref(false)
const error = ref('')

const baseline = computed(() => app.state.runs.find(run => run.id === baselineId.value))
const candidate = computed(() => app.state.runs.find(run => run.id === candidateId.value))
const savedReview = computed(() => app.state.rechecks.find(row => row.leftRunId === baselineId.value && row.rightRunId === candidateId.value))
const reviewTone = computed(() => {
  const verdict = savedReview.value?.verdict
  if (verdict === 'equal' || verdict === 'left' || verdict === 'right') return 'good'
  if (verdict === 'incomplete') return 'warn'
  return 'neutral'
})
const verdictLabel = computed(() => ({
  left: '基准版更优', right: '比较版更优', equal: '两版一致',
  incomplete: '待补齐测点', incomparable: '不能比较',
}[savedReview.value?.verdict ?? 'incomparable']))

const parameterLabels = new Map(controls.map(field => [field.key, field.label]))
const parameterRows = (run: Snapshot) => controls.map(field => ({
  key: field.key,
  label: field.label + (field.unit ? `（${field.unit}）` : ''),
  value: String(run.parameters[field.key]),
}))

const groups = computed(() => {
  const left = baseline.value
  const right = candidate.value
  if (!left || !right) return []

  function rows(first: Map<string, string>, second: Map<string, string>, labels = new Map<string, string>()) {
    return [...new Set([...first.keys(), ...second.keys()])].map(key => ({
      key, label: labels.get(key) ?? key, before: first.get(key), after: second.get(key),
      changed: first.get(key) !== second.get(key),
    })).filter(row => !changesOnly.value || row.changed)
  }

  const parameters = (values: typeof left.parameters) => new Map(Object.entries(values).map(([key, value]) => [key, String(value)]))
  const metrics = (run: typeof left) => new Map(run.result.metrics.map(metric => [metric.label, metric.value]))
  const findings = (run: typeof left) => new Map(run.result.findings.map(finding => [
    finding.id, [finding.value, finding.detail, { good: '通过', warn: '需复核', neutral: '记录' }[finding.tone]].join(' · '),
  ]))
  const titles = new Map([...left.result.findings, ...right.result.findings].map(finding => [finding.id, finding.title]))
  return [
    { title: '方案参数', rows: rows(parameters(left.parameters), parameters(right.parameters), parameterLabels) },
    { title: '结果指标', rows: rows(metrics(left), metrics(right)) },
    { title: '当时的逐项结论', rows: rows(findings(left), findings(right), titles) },
    { title: '当时参与演算的记录', rows: rows(new Map(left.inputs.map(name => [name, '已选'])), new Map(right.inputs.map(name => [name, '已选']))) },
  ]
})

function generate() {
  error.value = workspace.review(baselineId.value, candidateId.value)
}
function swap() {
  const [left, right] = [baselineId.value, candidateId.value]
  baselineId.value = right
  candidateId.value = left
  error.value = ''
}
function resetReview() {
  error.value = ''
}
const pointsText = (run: Snapshot) => run.samples?.length
  ? run.samples.map(sample => sample.position).join('、') + ' mm'
  : '未随演算快照保存'
const signed = (value: number) => (value >= 0 ? '+' : '') + value.toFixed(3)
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[4]" hint="先查阅两版原始演算，再用原始读数对齐到同一口径；少测位置单列，不当作好转。" />
    <section v-if="!baseline || !candidate" class="empty">
      至少保存两份演算才能对照。<RouterLink class="app-link" to="/workbench">返回{{ meta.modules[2] }}</RouterLink>
    </section>
    <template v-else>
      <section class="panel comparison-controls">
        <div class="form-grid">
          <label class="field"><span>基准演算</span><select v-model="baselineId" @change="resetReview">
            <option v-for="(run, index) in app.state.runs" :key="run.id" :value="run.id" :disabled="run.id === candidateId">
              第 {{ app.state.runs.length - index }} 次 · {{ run.scenario }} · {{ rowTime(run.at) }}
            </option>
          </select></label>
          <label class="field"><span>比较演算</span><select v-model="candidateId" @change="resetReview">
            <option v-for="(run, index) in app.state.runs" :key="run.id" :value="run.id" :disabled="run.id === baselineId">
              第 {{ app.state.runs.length - index }} 次 · {{ run.scenario }} · {{ rowTime(run.at) }}
            </option>
          </select></label>
        </div>
        <div class="actions">
          <AppButton @click="swap">交换演算</AppButton>
          <label><input v-model="changesOnly" type="checkbox" /> 仅显示差异</label>
        </div>
        <p class="caliber-note">两版各自按自身测区拟合基准、按自身端点区间插值，原始结论的口径不同，不能直接并排判优劣。请以“同口径复核”的结论为准。</p>
      </section>

      <div class="form-grid comparison-summaries">
        <section class="panel" data-testid="baseline-result">
          <small>基准版原始演算 · {{ baseline.scenario }} · {{ rowTime(baseline.at) }}</small>
          <h2>{{ baseline.result.headline }}</h2>
          <p>{{ baseline.result.summary }}</p>
          <dl class="source-facts">
            <dt>参数</dt>
            <dd><span v-for="row in parameterRows(baseline)" :key="row.key">{{ row.label }} {{ row.value }}</span></dd>
            <dt>参与测点</dt>
            <dd>{{ pointsText(baseline) }}</dd>
          </dl>
        </section>
        <section class="panel" data-testid="candidate-result">
          <small>比较版原始演算 · {{ candidate.scenario }} · {{ rowTime(candidate.at) }}</small>
          <h2>{{ candidate.result.headline }}</h2>
          <p>{{ candidate.result.summary }}</p>
          <dl class="source-facts">
            <dt>参数</dt>
            <dd><span v-for="row in parameterRows(candidate)" :key="row.key">{{ row.label }} {{ row.value }}</span></dd>
            <dt>参与测点</dt>
            <dd>{{ pointsText(candidate) }}</dd>
          </dl>
        </section>
      </div>

      <section class="panel comparison-group">
        <div class="actions"><h2>同口径复核</h2>
          <StatusPill v-if="savedReview" :tone="reviewTone">{{ verdictLabel }}</StatusPill>
        </div>
        <p>只用两版共同测点重拟合基准，垫片补偿统一按共同测点端点插值；复核记录另存，不覆盖原始演算。原始读数缺失或两次读数不一致时，会要求同点同边界重跑后再判。</p>
        <div class="actions">
          <AppButton primary :disabled="app.state.role === 'reader'" @click="generate">{{ savedReview ? '重新生成复核' : '生成同口径复核' }}</AppButton>
          <AppButton v-if="savedReview" :disabled="app.state.role === 'reader'"
            @click="exportReview(savedReview, baseline, candidate)">导出复核单</AppButton>
          <small v-if="savedReview">生成于 {{ rowTime(savedReview.at) }}</small>
        </div>
        <p v-if="error" class="feedback" role="alert">{{ error }}</p>

        <p v-if="savedReview?.degraded" class="caliber-note">{{ savedReview.degraded }}</p>

        <template v-if="savedReview">
          <article class="recheck-verdict" :data-tone="reviewTone">
            <h3>{{ savedReview.headline }}</h3>
            <p>{{ savedReview.detail }}</p>
          </article>

          <h3>比较口径</h3>
          <dl class="source-facts">
            <dt>共同位置</dt><dd>{{ savedReview.basis?.fitPositions.join('、') ?? '无法建立共同位置' }} mm</dd>
            <dt>基准版参与测点</dt><dd>{{ savedReview.leftPoints.map(row => row.position).join('、') }} mm</dd>
            <dt>比较版参与测点</dt><dd>{{ savedReview.rightPoints.map(row => row.position).join('、') }} mm</dd>
            <dt>原始读数来源</dt><dd>{{ savedReview.leftSource === 'snapshot' ? '基准版：演算快照' : '基准版：按当前记录恢复' }}；{{ savedReview.rightSource === 'snapshot' ? '比较版：演算快照' : '比较版：按当前记录恢复' }}</dd>
            <dt>拟合基准</dt><dd>{{ savedReview.basis?.fit ?? '不适用' }}</dd>
            <dt>垫片插值</dt><dd>{{ savedReview.basis?.shim ?? '不适用' }}</dd>
            <dt>目标残差</dt><dd>
              {{ savedReview.basis ? `${savedReview.basis.limitLeft} mm / ${savedReview.basis.limitRight} mm` : '不适用' }}
              <StatusPill v-if="savedReview.basis && !savedReview.basis.sameLimit" tone="warn">两版容差不同</StatusPill>
            </dd>
          </dl>

          <h3>共同位置逐点对照</h3>
          <p v-if="!savedReview.points.length">{{ savedReview.reason }}</p>
          <div v-else class="table-scroll">
            <table>
              <thead><tr>
                <th scope="col">位置</th><th scope="col">测点</th><th scope="col">原始残差</th>
                <th scope="col">基准版补偿</th><th scope="col">基准版复核残差</th>
                <th scope="col">比较版补偿</th><th scope="col">比较版复核残差</th>
              </tr></thead>
              <tbody>
                <tr v-for="point in savedReview.points" :key="point.id">
                  <td>{{ point.position }} mm</td><td>{{ point.name }}</td>
                  <td>{{ signed(point.raw) }} mm</td>
                  <td>{{ signed(point.shiftLeft) }} mm</td>
                  <td><StatusPill :tone="Math.abs(point.correctedLeft) > (savedReview.basis?.limitLeft ?? 0) ? 'warn' : 'good'">{{ signed(point.correctedLeft) }} mm</StatusPill></td>
                  <td>{{ signed(point.shiftRight) }} mm</td>
                  <td><StatusPill :tone="Math.abs(point.correctedRight) > (savedReview.basis?.limitRight ?? 0) ? 'warn' : 'good'">{{ signed(point.correctedRight) }} mm</StatusPill></td>
                </tr>
              </tbody>
            </table>
          </div>

          <h3>少测位置（不参与判定）</h3>
          <p v-if="!savedReview.missing.length" class="muted">两版测点集合一致，没有单方缺失的位置。</p>
          <div v-else class="table-scroll">
            <table>
              <thead><tr><th scope="col">位置</th><th scope="col">测点</th><th scope="col">缺失方</th><th scope="col">该版原结论（口径不同，仅备查）</th><th scope="col">说明</th></tr></thead>
              <tbody>
                <tr v-for="row in savedReview.missing" :key="row.side + row.position">
                  <td>{{ row.position }} mm</td><td>{{ row.name }}</td>
                  <td>{{ row.side === 'left' ? '比较版未测' : '基准版未测' }}</td>
                  <td>{{ row.original ? `${row.original.value} · ${row.original.tone === 'warn' ? '需复核' : row.original.tone === 'good' ? '通过' : '记录'}` : '无原结论' }}</td>
                  <td>{{ row.detail }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="savedReview.verdict === 'incomplete'" class="caliber-note">
            结论标记为“待补齐测点”：如需判优劣，请在相同位置、相同插值边界重跑缺测的一版后再复核。
          </p>
        </template>
        <p v-else class="empty">尚未生成复核。两版原始结论各自成口径，请先生成同口径复核。</p>
      </section>

      <section v-for="group in groups" :key="group.title" class="panel comparison-group">
        <h2>{{ group.title }}</h2>
        <p v-if="!group.rows.length">{{ changesOnly ? '此处没有差异。' : '此处没有数据。' }}</p>
        <table v-else>
          <thead><tr><th scope="col">项目</th><th scope="col">基准</th><th scope="col">比较</th></tr></thead>
          <tbody>
            <tr v-for="row in group.rows" :key="row.key">
              <th scope="row">{{ row.label }} <StatusPill v-if="row.changed" tone="warn">有差异</StatusPill></th>
              <td>{{ row.before ?? '未记录' }}</td><td>{{ row.after ?? '未记录' }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>
  </main>
</template>
