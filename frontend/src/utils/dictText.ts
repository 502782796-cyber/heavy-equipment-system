/**
 * 字典多语言文本
 * - 后端字典项自带 中文 / 英文 / 印尼文 三种显示名
 * - 加载后把「中文显示名 → 译文」注入 i18n，页面里既有的 $t(字典值)、t(item.label)
 *   会随语言切换自动生效，无需逐页改造
 * - 表格里用 prop 直出的字典值（部门、岗位、设备类型等）用 dictText() 格式化
 */
import { ref } from 'vue'
import { i18n } from '../i18n'
import { dictApi } from '../api'

type DictTextMap = Record<string, { en?: string | null; id?: string | null }>

const textMap = ref<DictTextMap>({})
// 字典类型 → 存储值 → 中文显示名（供 dictLabel 按存储值取字典里的名字）
const valueLabels = ref<Record<string, Record<string, string>>>({})
let loaded = false
let loading: Promise<void> | null = null

/** 把 /dicts/options 的结果登记为多语言文本（同时写入 i18n 的 en / id 词典） */
export function applyDictOptions(data: Record<string, any[]>) {
  const en: Record<string, string> = {}
  const id: Record<string, string> = {}
  const next: DictTextMap = { ...textMap.value }
  const nextValues = { ...valueLabels.value }

  for (const [type, list] of Object.entries(data || {})) {
    const vmap: Record<string, string> = {}
    for (const item of (list as any[]) || []) {
      const label = item?.label
      if (label && item.value !== null && item.value !== undefined) vmap[String(item.value)] = label
      // 含英文句点的 key 会被 i18n 当成路径，跳过（字典显示名一般不含句点）
      if (!label || String(label).includes('.')) continue
      const labelEn = item.label_en || null
      const labelId = item.label_id || null
      if (labelEn) en[label] = labelEn
      if (labelId) id[label] = labelId
      if (labelEn || labelId) next[label] = { en: labelEn, id: labelId }
    }
    nextValues[type] = vmap
  }

  if (Object.keys(en).length) i18n.global.mergeLocaleMessage('en', en)
  if (Object.keys(id).length) i18n.global.mergeLocaleMessage('id', id)
  textMap.value = next
  valueLabels.value = nextValues
}

/** 拉取一次全量字典并登记（force=true 用于字典维护后刷新缓存） */
export function loadDictTexts(force = false): Promise<void> {
  if (loading) return loading
  if (loaded && !force) return Promise.resolve()
  loading = dictApi
    .getOptions()
    .then((res: any) => {
      applyDictOptions(res.data || {})
      loaded = true
    })
    .catch(() => {
      // 字典加载失败时保持已有缓存，页面继续显示中文
    })
    .finally(() => {
      loading = null
    })
  return loading
}

/** 按当前语言取字典值对应的显示名，缺失时回退原值 */
export function dictText(value: any, fallback = ''): string {
  if (value === null || value === undefined || value === '') return fallback
  const key = String(value)
  const hit = textMap.value[key]
  if (!hit) return key
  const loc = String((i18n.global.locale as any).value)
  if (loc === 'en') return hit.en || key
  if (loc === 'id') return hit.id || key
  return key
}

/** 按字典存储值取当前语言的字典显示名（如设备状态「使用正常」→ 字典里改成的「使用中」），字典里没有的值原样显示 */
export function dictLabel(type: string, value: any, fallback = ''): string {
  if (value === null || value === undefined || value === '') return fallback
  const label = valueLabels.value[type]?.[String(value)]
  return dictText(label ?? value, fallback)
}
