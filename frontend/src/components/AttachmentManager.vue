<template>
  <div class="att-manager">
    <!-- 上传区（只读模式隐藏） -->
    <el-upload
      v-if="!readonly"
      drag
      class="att-upload"
      action="/api/upload/file"
      name="file"
      :headers="uploadHeaders"
      :show-file-list="false"
      :limit="limit"
      multiple
      :before-upload="beforeUpload"
      :on-success="onSuccess"
      :on-error="onError"
      :on-exceed="onExceed"
    >
      <div class="att-drop">
        <span class="att-drop-icon"><el-icon :size="22"><UploadFilled /></el-icon></span>
        <div class="att-drop-text">
          <b>{{ $t('拖拽文件到此处，或点击上传') }}</b>
          <i>{{ $t('支持图片、PDF、Word、Excel、TXT、CSV、ZIP 等格式') }} · {{ $t('上限 30 个文件，最大 10 MB/个') }}</i>
        </div>
      </div>
    </el-upload>

    <!-- 文件列表 -->
    <div v-if="files.length" class="att-list">
      <div v-for="f in files" :key="f.storageName || f.url" class="att-item" :class="{ image: isImage(f) }">
        <img v-if="isImage(f)" :src="f.url" :alt="f.filename" class="att-thumb" loading="lazy" />
        <span v-else class="att-tile" :style="{ '--c': typeColor(f), '--tint': tint(typeColor(f), 0.12) }">
          <el-icon :size="18"><component :is="typeIcon(f)" /></el-icon>
        </span>
        <div class="att-info">
          <div class="att-name" :title="f.filename">{{ f.filename || $t('未知文件') }}</div>
          <div class="att-meta">
            <span class="att-ext" :style="{ color: typeColor(f), background: tint(typeColor(f), 0.1) }">{{ extLabel(f) }}</span>
            <span class="att-size">{{ formatSize(f.size) }}</span>
          </div>
        </div>
        <div class="att-actions">
          <el-button link type="primary" :title="$t('预览')" @click="preview(f)"><el-icon><View /></el-icon></el-button>
          <el-button link type="primary" :title="$t('下载')" @click="download(f)"><el-icon><Download /></el-icon></el-button>
          <el-button v-if="!readonly" link type="danger" :title="$t('删除')" @click="remove(f)"><el-icon><Delete /></el-icon></el-button>
        </div>
      </div>
    </div>
    <div v-else-if="readonly" class="att-empty">{{ $t('暂无附件') }}</div>

    <!-- 计数 -->
    <div v-if="files.length" class="att-count">{{ $t('共 {n} 个附件', { n: files.length }) }}</div>

    <FilePreviewDialog ref="previewRef" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { UploadFilled, View, Download, Delete, Picture, Document, Files, Grid, Folder } from '@element-plus/icons-vue'
import FilePreviewDialog from './FilePreviewDialog.vue'

const { t } = useI18n()

const props = withDefaults(defineProps<{
  modelValue?: any[]
  readonly?: boolean
  limit?: number
}>(), {
  modelValue: () => [],
  readonly: false,
  limit: 30
})
const emit = defineEmits<{ (e: 'update:modelValue', v: any[]): void }>()

const files = computed(() => Array.isArray(props.modelValue) ? props.modelValue : [])
const previewRef = ref<InstanceType<typeof FilePreviewDialog> | null>(null)

const uploadHeaders = computed(() => {
  const token = localStorage.getItem('token')
  return token ? { Authorization: `Bearer ${token}` } : {}
})

// 与后端上传白名单保持一致
const allowedExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp', '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.txt', '.csv', '.zip', '.rar']
const imageExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp']
const extOf = (name: string) => {
  const i = (name || '').lastIndexOf('.')
  return i >= 0 ? name.substring(i).toLowerCase() : ''
}
const isImage = (f: any) => imageExts.includes(extOf(f.filename || f.name || ''))
const extLabel = (f: any) => (extOf(f.filename || f.name || '') || 'file').replace('.', '').toUpperCase()

const typeColor = (f: any) => {
  const ext = extOf(f.filename || f.name || '')
  if (imageExts.includes(ext)) return '#1677FF'
  if (ext === '.pdf') return '#EF4444'
  if (['.doc', '.docx'].includes(ext)) return '#2B7CD3'
  if (['.xls', '.xlsx'].includes(ext)) return '#16A34A'
  if (['.txt', '.csv'].includes(ext)) return '#64748B'
  if (['.zip', '.rar'].includes(ext)) return '#F59E0B'
  return '#8BA3C7'
}
const typeIcon = (f: any) => {
  const ext = extOf(f.filename || f.name || '')
  if (imageExts.includes(ext)) return Picture
  if (['.xls', '.xlsx'].includes(ext)) return Grid
  if (['.doc', '.docx'].includes(ext)) return Files
  if (['.zip', '.rar'].includes(ext)) return Folder
  return Document
}
const tint = (hex: string, a: number) => {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${a})`
}
const formatSize = (bytes: number) => {
  if (!bytes) return ''
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

function beforeUpload(file: any) {
  if (file.size > 10 * 1024 * 1024) {
    ElMessage.error(t('文件 {name} 超过 10MB 限制', { name: file.name }))
    return false
  }
  if (!allowedExts.includes(extOf(file.name))) {
    ElMessage.error(t('不支持的文件类型'))
    return false
  }
  return true
}
function onSuccess(res: any, file: any) {
  if (res?.error) { ElMessage.error(res.error); return }
  emit('update:modelValue', [...files.value, {
    filename: res.filename,
    url: res.url,
    storageName: res.storageName,
    size: res.size,
    mimetype: res.mimetype
  }])
  ElMessage.success(t('{name} 上传成功', { name: res.filename || file.name }))
}
function onError() {
  ElMessage.error(t('上传失败'))
}
function onExceed() {
  ElMessage.warning(t('最多上传 {n} 个文件', { n: props.limit }))
}
function remove(f: any) {
  emit('update:modelValue', files.value.filter((x: any) => (x.storageName || x.url) !== (f.storageName || f.url)))
}
function preview(f: any) {
  previewRef.value?.open({ name: f.filename, url: f.url, size: f.size })
}
function download(f: any) {
  if (!f.url) return
  const a = document.createElement('a')
  a.href = f.url
  a.download = f.filename || 'download'
  a.target = '_blank'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}
</script>

<style scoped>
.att-manager { width: 100%; }
.att-upload { width: 100%; }
.att-upload :deep(.el-upload-dragger) {
  padding: 12px 16px; border-radius: 10px; border: 1px dashed #C9D8EC;
  background: #F8FAFD; transition: border-color 0.18s, background 0.18s, box-shadow 0.18s;
}
.att-upload :deep(.el-upload-dragger:hover) {
  border-color: #1677FF; background: rgba(22, 119, 255, 0.04);
  box-shadow: 0 4px 14px rgba(22, 119, 255, 0.1);
}
.att-upload :deep(.el-upload-dragger.is-dragover) {
  border-color: #00D4FF; background: rgba(0, 212, 255, 0.06);
}
.att-drop { display: flex; align-items: center; gap: 12px; text-align: left; }
.att-drop-icon {
  width: 40px; height: 40px; flex: none; border-radius: 11px;
  display: grid; place-items: center; color: #fff;
  background: linear-gradient(135deg, #1677FF, #00D4FF);
  box-shadow: 0 5px 14px rgba(22, 119, 255, 0.32);
}
.att-drop-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.att-drop-text b { font-size: 12px; font-weight: 700; color: #12294A; }
.att-drop-text i { font-style: normal; font-size: 10px; color: #93A5BD; line-height: 1.5; }

.att-list {
  display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px;
  max-height: 112px; overflow-y: auto; padding-right: 2px;
  scrollbar-width: thin; scrollbar-color: #9FC4EE #EAF0F7;
}
.att-list::-webkit-scrollbar { width: 6px; }
.att-list::-webkit-scrollbar-thumb { background: #9FC4EE; border-radius: 3px; }
.att-list::-webkit-scrollbar-thumb:hover { background: #1677FF; }
.att-list::-webkit-scrollbar-track { background: #EAF0F7; }
.att-item {
  display: flex; align-items: center; gap: 9px;
  width: 252px; max-width: 100%; padding: 7px 9px;
  background: #fff; border: 1px solid #E2EAF4; border-radius: 9px;
  transition: border-color 0.16s, box-shadow 0.16s, transform 0.16s;
}
.att-item:hover { border-color: #1677FF; box-shadow: 0 5px 14px rgba(10, 22, 40, 0.09); transform: translateY(-1px); }
.att-thumb {
  width: 38px; height: 38px; flex: none; object-fit: cover;
  border-radius: 7px; border: 1px solid #E2EAF4; background: #F4F7FB;
}
.att-tile {
  width: 38px; height: 38px; flex: none; border-radius: 7px;
  display: grid; place-items: center;
  background: var(--tint); color: var(--c);
}
.att-info { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.att-name {
  font-size: 12px; font-weight: 600; color: #12294A;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.att-meta { display: flex; align-items: center; gap: 6px; }
.att-ext {
  font-size: 9px; font-weight: 800; letter-spacing: 0.4px;
  padding: 1px 6px; border-radius: 4px; line-height: 1.5;
}
.att-size { font-size: 10px; color: #93A5BD; font-variant-numeric: tabular-nums; }
.att-actions { display: flex; align-items: center; gap: 2px; flex: none; }
.att-actions .el-button { padding: 4px; margin: 0; }
.att-actions .el-button + .el-button { margin-left: 0; }
.att-empty { font-size: 12px; color: #93A5BD; padding: 2px 0; }
.att-count { margin-top: 6px; font-size: 10px; color: #93A5BD; }
@media (max-height: 800px) {
  .att-upload :deep(.el-upload-dragger) { padding: 10px 16px; }
  .att-drop-icon { width: 36px; height: 36px; }
}
@media (max-height: 740px) {
  .att-upload :deep(.el-upload-dragger) { padding: 8px 14px; }
  .att-drop-icon { width: 34px; height: 34px; border-radius: 9px; }
  .att-list { max-height: 104px; }
}
</style>