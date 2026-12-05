<script setup lang="ts">
import { computed } from 'vue'
import { binIndex, type Bin } from '@/game/standing'
import { formatSeconds, formatTenths } from '@/stores/game'

const props = defineProps<{
  bins: Bin[]
  /** ms of the run to highlight. */
  mark: number
}>()

const markIndex = computed(() => binIndex(props.bins, props.mark))
const peak = computed(() => Math.max(1, ...props.bins.map((b) => b.count)))
const first = computed(() => props.bins[0]!)
const last = computed(() => props.bins.at(-1)!)

/** Whole seconds when the bars are whole seconds wide, tenths otherwise. */
const format = (ms: number) =>
  (first.value.to - first.value.from) % 1000 === 0 ? formatSeconds(ms / 1000) : formatTenths(ms)

function binLabel(bin: Bin, i: number) {
  const n = props.bins.length
  if (n > 1 && i === 0) return `${format(bin.to)} 以內`
  if (n > 1 && i === n - 1) return `${format(bin.from)} 以上`
  return `${format(bin.from)}–${format(bin.to)}`
}
</script>

<template>
  <figure class="histogram">
    <div class="bars" role="img" aria-label="所有對局的完成時間分布，深色長條是這一局">
      <div
        v-for="(bin, i) in bins"
        :key="bin.from"
        class="slot"
        :title="`${binLabel(bin, i)}：${bin.count} 局`"
      >
        <span
          class="bar"
          :class="{ mine: i === markIndex }"
          :style="{ height: `${(bin.count / peak) * 100}%` }"
        />
      </div>
    </div>
    <figcaption class="axis">
      <span>{{ format(first.from) }}</span>
      <span>{{ format(last.from) }}+</span>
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
