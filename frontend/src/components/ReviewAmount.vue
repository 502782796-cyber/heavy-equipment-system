<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{
  value: number | null
  original?: number | null
  editable: boolean
  label: string
}>()
const emit = defineEmits<{ change: [value: number | null] }>()
const focused = ref(false)
const raw = ref('')
const format = (n: number | null) => n == null ? '—' : n.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
function focus(event: FocusEvent) {
  raw.value = props.value == null ? raw.value : String(props.value)
  focused.value = true
  const el = event.target as HTMLInputElement
  el.value = raw.value
  el.select()
}
function input(event: Event) {
  raw.value = (event.target as HTMLInputElement).value
  const text = raw.value.trim()
  const valid = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)
  const value = Number(text.replaceAll(',', ''))
  emit('change', valid && value < 1e13 ? value : null)
}
</script>

<template>
  <div class="review-amount" :class="{ changed: original != null && original !== value }">
    <input v-if="editable" type="text" inputmode="decimal" autocomplete="off"
      :aria-label="label" :aria-invalid="value == null"
      :value="focused || value == null ? raw : format(value)"
      @focus="focus" @input="input" @blur="focused = false" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()" />
    <span v-else>{{ format(value) }}</span>
    <small v-if="original != null && original !== value">{{ $t('原金额') }} {{ format(original) }}</small>
  </div>
</template>

<style scoped>
input {
  box-sizing: border-box;
  width: 100%;
  min-width: 104px;
  max-width: 174px;
  border: 1px solid #365875;
  border-radius: 6px;
  background: #0b1d32;
  color: inherit;
  font: inherit;
  text-align: center;
  padding: 6px 3px;
}
input:hover { border-color: #6092ba; }
input:focus { outline: 2px solid #4ec4db; outline-offset: 1px; }
.changed input { border-color: #b48c52; padding-block: 3px; }
input[aria-invalid=true] { border-color: #fa8181; }
small { display: block; font-weight: 400; color: #efc68e; font-size: 11px; line-height: 18px; }
</style>
