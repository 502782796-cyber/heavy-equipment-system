<template>
  <el-dialog
    v-model="visible"
    :title="info?.name || $t('文件预览')"
    width="900px"
    top="5vh"
    append-to-body
    :close-on-click-modal="false"
    class="fpd-dialog"
  >
    <div v-if="info" class="fpd-body" v-loading="loading">
      <!-- 图片：支持点击放大 -->
      <div v-if="info.isImage" class="fpd-image-wrap">
        <el-image :src="info.url" :alt="info.name" fit="contain" class="fpd-image"
          :preview-src-list="[info.url]" preview-teleported :initial-index="0" />
        <div class="fpd-image-hint">{{ $t('点击图片可放大查看') }}</div>
      </div>
      <!-- PDF：浏览器内嵌渲染 -->
      <iframe v-else-if="info.isPdf" :src="info.url" class="fpd-frame" :title="info.name" />
      <!-- TXT/CSV -->
      <pre v-else-if="info.isText" class="fpd-text">{{ textContent }}</pre>
      <!-- Word（mammoth 转 HTML） -->
      <div v-else-if="info.isWord" class="fpd-word" v-html="htmlContent"></div>
      <!-- Excel（多工作表切换） -->
      <div v-else-if="info.isExcel" class="fpd-excel">
        <div class="fpd-excel-bar">
          <el-radio-group v-if="sheetNames.length > 1" v-model="currentSheet" size="small" @change="loadSheet">
            <el-radio-button v-for="s in sheetNames" :key="s" :value="s">{{ s }}</el-radio-button>
          </el-radio-group>
          <el-tag size="small" type="info">
            {{ $t('共 {rows} 行 × {cols} 列', { rows: excelRows.length, cols: excelHeaders.length }) }}
          </el-tag>
        </div>
        <AdaptiveTable :data="excelRows" border stripe size="small" max-height="500" class="fpd-excel-table">
          <el-table-column type="index" label="#" width="50" align="center" fixed />
          <el-table-column v-for="h in excelHeaders" :key="h" :prop="h" :label="h"
            :min-width="colWidth(h)" show-overflow-tooltip>
            <template #default="{ row }">
              <span :class="cellClass(row[h])">{{ cellText(row[h]) }}</span>
            </template>
          </el-table-column>
        </AdaptiveTable>
      </div>
      <!-- 其他格式：引导下载 -->
      <div v-else class="fpd-other">
        <span class="fpd-other-icon"><el-icon :size="56"><Document /></el-icon></span>
        <p class="fpd-other-name">{{ info.name }}</p>
        <p class="fpd-other-meta">{{ formatSize(info.size) }}<template v-if="info.isOffice"> · {{ $t('此文件为 Office 文档，浏览器无法直接预览') }}</template></p>
        <el-button type="primary" @click="download">
          <el-icon><Download /></el-icon>{{ info.isOffice ? $t('下载查看') : $t('下载文件') }}
        </el-button>
      </div>
    </div>
    <template #footer>
      <div class="fpd-foot">
        <span class="fpd-foot-meta">{{ info?.name }}<template v-if="info?.size"> · {{ formatSize(info.size) }}</template></span>
        <div>
          <el-button @click="download"><el-icon><Download /></el-icon>{{ $t('下载') }}</el-button>
          <el-button type="primary" @click="visible = false">{{ $t('关闭') }}</el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import AdaptiveTable from './AdaptiveTable.vue'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { Document, Download } from '@element-plus/icons-vue'

const { t } = useI18n()

const visible = ref(false)
const loading = ref(false)
const info = ref<any>(null)
const textContent = ref('')
const htmlContent = ref('')
const excelRows = ref<any[]>([])
const excelHeaders = ref<string[]>([])
const sheetNames = ref<string[]>([])
const currentSheet = ref('')
let workbook: any = null
let XLSXMod: any = null

const imageExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp']
const docExts = ['.doc', '.docx']
const xlsExts = ['.xls', '.xlsx']
const textExts = ['.txt', '.csv']
const extOf = (name: string) => {
  const i = name.lastIndexOf('.')
  return i >= 0 ? name.substring(i).toLowerCase() : ''
}
const formatSize = (bytes: number) => {
  if (!bytes) return ''
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}
const authFetch = (url: string) => {
  const token = localStorage.getItem('token')
  return fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
}

// 打开预览：file 需含 url，名称取 name/filename，大小可选
async function open(file: any) {
  const url = file?.url
  if (!url) { ElMessage.warning(t('文件链接无效')); return }
  const name = file.name || file.filename || t('未知文件')
  const ext = extOf(name)
  info.value = {
    name, url,
    isImage: imageExts.includes(ext),
    isPdf: ext === '.pdf',
    isWord: docExts.includes(ext),
    isExcel: xlsExts.includes(ext),
    isText: textExts.includes(ext),
    isOffice: [...docExts, ...xlsExts].includes(ext),
    size: file.size || 0
  }
  textContent.value = ''
  htmlContent.value = ''
  excelRows.value = []
  excelHeaders.value = []
  sheetNames.value = []
  workbook = null
  visible.value = true

  if (info.value.isText) await loadText(url)
  else if (info.value.isWord) await loadWord(url)
  else if (info.value.isExcel) await loadExcel(url)
}

async function loadText(url: string) {
  loading.value = true
  try {
    const resp = await authFetch(url)
    if (!resp.ok) throw new Error('load failed')
    textContent.value = await resp.text()
  } catch {
    ElMessage.error(t('文本文件加载失败'))
    textContent.value = t('加载失败，请尝试下载后查看')
  } finally { loading.value = false }
}

async function loadWord(url: string) {
  loading.value = true
  try {
    const resp = await authFetch(url)
    if (!resp.ok) throw new Error('load failed')
    const buf = await resp.arrayBuffer()
    const mammoth = (await import('mammoth')).default
    const result = await mammoth.convertToHtml({ arrayBuffer: buf })
    htmlContent.value = result.value || `<p style="color:#93A5BD;text-align:center;padding:40px;">${t('文档内容为空')}</p>`
  } catch {
    ElMessage.error(t('Word 文档加载失败'))
    htmlContent.value = `<p style="color:#93A5BD;text-align:center;padding:40px;">${t('加载失败，请尝试下载后查看')}</p>`
  } finally { loading.value = false }
}

async function loadExcel(url: string) {
  loading.value = true
  try {
    const resp = await authFetch(url)
    if (!resp.ok) throw new Error('load failed')
    const buf = await resp.arrayBuffer()
    XLSXMod = await import('xlsx')
    workbook = XLSXMod.read(buf, { type: 'array' })
    sheetNames.value = workbook.SheetNames
    if (sheetNames.value.length) {
      currentSheet.value = sheetNames.value[0]
      loadSheet(sheetNames.value[0])
    }
  } catch {
    ElMessage.error(t('Excel 文件加载失败'))
    excelRows.value = []
    excelHeaders.value = []
    sheetNames.value = []
  } finally { loading.value = false }
}

function loadSheet(name: string) {
  if (!workbook || !XLSXMod) return
  const ws = workbook.Sheets[name]
  const rows: any[] = XLSXMod.utils.sheet_to_json(ws, { defval: '', raw: false })
  excelHeaders.value = rows.length ? Object.keys(rows[0]) : []
  excelRows.value = rows
}

const colWidth = (h: string) => {
  const maxLen = excelRows.value.slice(0, 10).reduce((m, row) => Math.max(m, String(row[h] ?? '').length), 0)
  return Math.min(Math.max(Math.max(h.length, maxLen) * 14 + 40, 100), 400)
}
const cellClass = (v: any) => {
  if (v === null || v === undefined || v === '') return 'fpd-cell-empty'
  if (typeof v === 'number') return 'fpd-cell-number'
  return 'fpd-cell-text'
}
const cellText = (v: any) => (v === null || v === undefined || v === '' ? '-' : v)

function download() {
  if (!info.value?.url) return
  const a = document.createElement('a')
  a.href = info.value.url
  a.download = info.value.name || 'download'
  a.target = '_blank'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

defineExpose({ open })
</script>

<style scoped>
.fpd-dialog :deep(.el-dialog__body) { padding: 16px 20px; }
.fpd-body { min-height: 220px; }
.fpd-image-wrap { display: flex; flex-direction: column; align-items: center; gap: 8px; }
.fpd-image { max-width: 100%; max-height: 68vh; border-radius: 10px; background: #F4F7FB; cursor: zoom-in; }
.fpd-image-hint { font-size: 11px; color: #93A5BD; }
.fpd-frame { width: 100%; height: 70vh; border: 1px solid #E2EAF4; border-radius: 10px; background: #fff; }
.fpd-text {
  max-height: 64vh; overflow: auto; margin: 0;
  padding: 14px 16px; border: 1px solid #E2EAF4; border-radius: 10px;
  background: #F8FAFD; color: #12294A; font-size: 12px; line-height: 1.7;
  white-space: pre-wrap; word-break: break-all;
  scrollbar-width: thin; scrollbar-color: #9FC4EE #EAF0F7;
}
.fpd-word {
  max-height: 64vh; overflow: auto; padding: 18px 22px;
  border: 1px solid #E2EAF4; border-radius: 10px; background: #fff;
  color: #12294A; font-size: 13px; line-height: 1.75;
  scrollbar-width: thin; scrollbar-color: #9FC4EE #EAF0F7;
}
.fpd-word :deep(table) { border-collapse: collapse; width: 100%; }
.fpd-word :deep(td), .fpd-word :deep(th) { border: 1px solid #E2EAF4; padding: 5px 9px; }
.fpd-word :deep(img) { max-width: 100%; }
.fpd-excel-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.fpd-excel-table { width: 100%; }
.fpd-cell-empty { color: #B4C2D4; }
.fpd-cell-number { color: #1677FF; font-variant-numeric: tabular-nums; }
.fpd-cell-text { color: #12294A; }
.fpd-other { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 44px 0 36px; }
.fpd-other-icon {
  width: 96px; height: 96px; border-radius: 24px; display: grid; place-items: center;
  background: linear-gradient(135deg, rgba(22, 119, 255, 0.12), rgba(0, 212, 255, 0.12));
  color: #1677FF;
}
.fpd-other-name { margin: 0; font-size: 14px; font-weight: 700; color: #12294A; word-break: break-all; text-align: center; }
.fpd-other-meta { margin: 0; font-size: 12px; color: #93A5BD; text-align: center; }
.fpd-foot { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.fpd-foot-meta { font-size: 11px; color: #93A5BD; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>