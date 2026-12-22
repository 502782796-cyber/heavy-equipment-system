import { createI18n } from 'vue-i18n'
import zhCN from './locales/zh-CN.json'
import en from './locales/en.json'
import id from './locales/id.json'

export const LOCALES = [
  { code: 'zh-CN', name: '中文' },
  { code: 'en', name: 'English' },
  { code: 'id', name: 'Bahasa Indonesia' },
]

const STORAGE_KEY = 'app_locale'
const saved = localStorage.getItem(STORAGE_KEY) || 'zh-CN'
const initial = LOCALES.some(l => l.code === saved) ? saved : 'zh-CN'

// zh-CN 词典为「key→key」恒等映射(必须非空,否则占位符 {n} 不会被插值);未收录的 key 由 fallback 返回 key 本身(=中文原文)
export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: initial,
  fallbackLocale: 'zh-CN',
  missingWarn: false,
  fallbackWarn: false,
  messages: { 'zh-CN': zhCN, en, id },
})

export function setLocale(code: string) {
  if (!LOCALES.some(l => l.code === code)) return
  ;(i18n.global.locale as any).value = code
  localStorage.setItem(STORAGE_KEY, code)
  document.documentElement.lang = code === 'zh-CN' ? 'zh-CN' : code
  updateTitle()
}

function updateTitle() {
  document.title = (i18n.global.t as any)('东昇项目运营管理系统')
}

document.documentElement.lang = initial
updateTitle()

export default i18n
