<script setup lang="ts">
import { computed } from 'vue'
import { binHistogram, type Histogram } from '@/game/standing'
import { formatSeconds } from '@/stores/game'

const props = defineProps<{
  histogram: Histogram
  /** Seconds of the run to highlight. */
  mark: number
}>()

const chart = computed(() => binHistogram(props.histogram, props.mark))
const peak = computed(() => Math.max(1, ...chart.value.bins.map((b) => b.count)))
const last = computed(() => chart.value.bins.at(-1)!)

function binLabel(from: number, to: number, isLast: boolean) {
  if (isLast) return `${formatSeconds(from)} 以上`
  return to - from === 1 ? formatSeconds(from) : `${formatSeconds(from)}–${formatSeconds(to - 1)}`
}
</script>

<template>
  <figure class="histogram">
    <div class="bars" role="img" aria-label="所有對局的完成時間分布，深色長條是這一局">
      <div
        v-for="(bin, i) in chart.bins"
        :key="bin.from"
        class="slot"
        :title="`${binLabel(bin.from, bin.to, i === chart.bins.length - 1)}：${bin.count} 局`"
      >
        <span
          class="bar"
          :class="{ mine: i === chart.markIndex }"
          :style="{ height: `${(bin.count / peak) * 100}%` }"
        />
      </div>
    </div>
    <figcaption class="axis">
      <span>{{ formatSeconds(chart.bins[0]!.from) }}</span>
      <span>{{ formatSeconds(last.from) }}+</span>
    </figcaption>
  </figure>
</template>

<style scoped>
.histogram {
  margin: 14px 0 0;
}

.bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 40px;
  border-bottom: 1px solid var(--line);
}

/* The whole column is the hover target, not just the (maybe tiny) bar. */
.slot {
  display: flex;
  align-items: flex-end;
  flex: 1;
  height: 100%;
}

.bar {
  width: 100%;
  border-radius: 3px 3px 0 0;
  background: var(--ink-3);
}

.bar.mine {
  background: var(--ink);
}

.axis {
  display: flex;
  justify-content: space-between;
  margin-top: 4px;
  font-size: 10px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}
</style>
