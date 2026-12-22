<template>
  <div class="dashboard">
    <!-- 顶部统计卡片（一行8个，每个span=3） -->
    <el-row :gutter="10" class="stat-cards">
      <el-col :span="3">
        <div class="stat-card" style="--card-color: #1677FF">
          <div class="stat-card-bar"></div>
          <div class="stat-icon-wrap" style="background: linear-gradient(135deg,#1677FF,#4096FF)">
            <el-icon><Setting /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value" style="color:#1677FF">{{ stats.equipment?.total || 0 }}</div>
            <div class="stat-label">{{ $t('设备总数') }}</div>
          </div>
        </div>
      </el-col>
      <el-col :span="3">
        <div class="stat-card" style="--card-color: #22C55E">
          <div class="stat-card-bar"></div>
          <div class="stat-icon-wrap" style="background: linear-gradient(135deg,#22C55E,#4ADE80)">
            <el-icon><VideoPlay /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value" style="color:#22C55E">{{ stats.equipment?.using_count || 0 }}</div>
            <div class="stat-label">{{ $t('使用中') }}</div>
          </div>
        </div>
      </el-col>
      <el-col :span="3">
        <div class="stat-card" style="--card-color: #909399">
          <div class="stat-card-bar"></div>
          <div class="stat-icon-wrap" style="background: linear-gradient(135deg,#909399,#B0B3B8)">
            <el-icon><SwitchButton /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value" style="color:#909399">{{ stats.equipment?.idle_count || 0 }}</div>
            <div class="stat-label">{{ $t('空闲') }}</div>
          </div>
        </div>
      </el-col>
      <el-col :span="3">
        <div class="stat-card" style="--card-color: #E6A23C">
          <div class="stat-card-bar"></div>
          <div class="stat-icon-wrap" style="background: linear-gradient(135deg,#E6A23C,#F5C77E)">
            <el-icon><Tools /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value" style="color:#E6A23C">{{ stats.equipment?.fault_maintenance_count || 0 }}</div>
            <div class="stat-label">{{ $t('故障维修') }}</div>
          </div>
        </div>
      </el-col>
      <el-col :span="3">
        <div class="stat-card" style="--card-color: #E67E22">
          <div class="stat-card-bar"></div>
          <div class="stat-icon-wrap" style="background: linear-gradient(135deg,#E67E22,#F0A84C)">
            <el-icon><Timer /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value" style="color:#E67E22">{{ stats.equipment?.waiting_parts_count || 0 }}</div>
            <div class="stat-label">{{ $t('维修待件') }}</div>
          </div>
        </div>
      </el-col>
      <el-col :span="3">
        <div class="stat-card" style="--card-color: #409EFF">
          <div class="stat-card-bar"></div>
          <div class="stat-icon-wrap" style="background: linear-gradient(135deg,#409EFF,#66B1FF)">
            <el-icon><Coin /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value" style="color:#409EFF;font-size:16px">Rp {{ formatPrice(stats.total_equipment_price) }}</div>
            <div class="stat-label">{{ $t('设备总价') }}</div>
          </div>
        </div>
      </el-col>
      <el-col :span="3">
        <div class="stat-card" style="--card-color: #A0522D">
          <div class="stat-card-bar"></div>
          <div class="stat-icon-wrap" style="background: linear-gradient(135deg,#A0522D,#CD853F)">
            <el-icon><TrendCharts /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value" style="color:#A0522D;font-size:16px">Rp {{ formatPrice(stats.total_depreciation) }}</div>
            <div class="stat-label">{{ $t('折旧总价') }}</div>
          </div>
        </div>
      </el-col>
      <el-col :span="3">
        <div class="stat-card" style="--card-color: #F59E0B">
          <div class="stat-card-bar"></div>
          <div class="stat-icon-wrap" style="background: linear-gradient(135deg,#F59E0B,#FCD34D)">
            <el-icon><OfficeBuilding /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value" style="color:#F59E0B">{{ stats.projects?.ongoing_count || 0 }}</div>
            <div class="stat-label">{{ $t('进行中项目') }}</div>
          </div>
        </div>
      </el-col>
    </el-row>

    <!-- 主要内容区域：设备类型状态分布 -->
    <div class="full-card">
      <div class="category-grid" v-if="categoryStats.length > 0">
        <div 
          v-for="cat in categoryStats" 
          :key="cat.category" 
          class="category-item"
        >
          <div class="category-header">
            <span class="cat-title">{{ cat.category }}</span>
            <span class="cat-count">{{ cat.total_count }}{{ $t('台') }}</span>
          </div>
          
          <div class="status-list">
            <div 
              v-for="(item, idx) in formatCategoryData(cat)" 
              :key="idx"
              class="status-row"
            >
              <span class="status-label" :style="{ color: statusColors[idx] }">{{ item.status }}</span>
              <span class="status-num">{{ item.count }}</span>
              <div class="progress-bar">
                <span class="progress-pct">{{ item.percentage }}%</span>
                <div class="progress-fill" :style="{ width: item.percentage + '%', backgroundColor: statusColors[idx] }"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <el-empty v-else :description="$t('暂无数据')" :image-size="60" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { ref, onMounted } from 'vue'
import { Setting, VideoPlay, OfficeBuilding, SwitchButton, Tools, Timer, Coin, TrendCharts } from '@element-plus/icons-vue'
import { reportApi } from '../api'
import { formatMoneyShort } from '../utils/money'

const stats = ref<any>({})
const categoryStats = ref<any[]>([])
const loading = ref(false)

const statusColors = ['#67C23A', '#409EFF', '#E6A23C', '#F56C6C', '#909399']

function formatPrice(val: number): string {
  return formatMoneyShort(val)
}

function formatCategoryData(cat: any) {
  const total = parseInt(cat.total_count as unknown as string) || 0
  const idleCount = parseInt(cat.idle_count as unknown as string) || 0
  const usingCount = parseInt(cat.using_count as unknown as string) || 0
  const faultMaintenanceCount = parseInt(cat.fault_maintenance_count as unknown as string) || 0
  const waitingPartsCount = parseInt(cat.waiting_parts_count as unknown as string) || 0
  const scrappedCount = parseInt(cat.scrapped_count as unknown as string) || 0
  
  return [
    { status: t('闲置'), count: idleCount, percentage: total > 0 ? Math.round(idleCount / total * 100) : 0 },
    { status: t('使用中'), count: usingCount, percentage: total > 0 ? Math.round(usingCount / total * 100) : 0 },
    { status: t('故障维修'), count: faultMaintenanceCount, percentage: total > 0 ? Math.round(faultMaintenanceCount / total * 100) : 0 },
    { status: t('维修待件'), count: waitingPartsCount, percentage: total > 0 ? Math.round(waitingPartsCount / total * 100) : 0 },
    { status: t('报废'), count: scrappedCount, percentage: total > 0 ? Math.round(scrappedCount / total * 100) : 0 }
  ]
}

onMounted(async () => {
  loading.value = true
  try {
    const dashboardRes = await reportApi.getDashboard()
    const data = dashboardRes.data.data || dashboardRes.data
    stats.value = data
    categoryStats.value = data.category_status_stats || []
  } catch (e) {
    console.error('加载仪表盘数据失败', e)
  } finally {
    loading.value = false
  }
})
</script>

<style scoped>
.dashboard {
  padding: 0;
  height: calc(100vh - 100px);
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden;
}

/* ===================== 统计卡片 ===================== */
.stat-cards {
  flex-shrink: 0;
}

.stat-card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  background: #fff;
  border-radius: 12px;
  padding: 10px 12px 10px 16px;
  box-shadow: var(--shadow-card);
  overflow: hidden;
  transition: box-shadow 0.2s, transform 0.2s;
  border: 1px solid var(--color-border);
}

.stat-card:hover {
  box-shadow: 0 6px 24px rgba(10, 22, 40, 0.12);
  transform: translateY(-1px);
}

.stat-card-bar {
  position: absolute;
  left: 0; top: 0; bottom: 0;
  width: 4px;
  background: var(--card-color);
}

.stat-icon-wrap {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 17px;
  flex-shrink: 0;
  box-shadow: 0 4px 12px rgba(0,0,0,0.15);
}

.stat-info { flex: 1; min-width: 0; }

.stat-value {
  font-size: 18px;
  font-weight: 700;
  line-height: 1.1;
  margin-bottom: 2px;
  white-space: nowrap;
}

.stat-label {
  color: var(--color-text-secondary);
  font-size: 11px;
}

/* ===================== 设备类型卡片区 ===================== */
.full-card {
  flex: 1;
  background: #fff;
  border-radius: 12px;
  box-shadow: var(--shadow-card);
  border: 1px solid var(--color-border);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

/* 6列网格 — 所有行等高 */
.category-grid {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  grid-auto-rows: 1fr;
  gap: 6px;
  padding: 8px 10px 10px;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  align-items: stretch;
}

/* 每个方格填满网格单元格 */
.category-item {
  background: #fafbfc;
  border-radius: 8px;
  padding: 8px 10px;
  min-width: 0;
  min-height: 0;
  border: 1px solid var(--color-border);
  display: flex;
  flex-direction: column;
}

.category-item:hover {
  box-shadow: 0 2px 12px rgba(22, 119, 255, 0.1);
  border-color: rgba(22, 119, 255, 0.3);
}

.category-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
  padding-bottom: 5px;
  border-bottom: 1px solid #e8ecf0;
  position: relative;
  padding-left: 8px;
  flex-shrink: 0;
}

.category-header::before {
  content: '';
  position: absolute;
  left: 0; top: 0; bottom: 5px;
  width: 3px;
  background: linear-gradient(180deg, #1677FF, #00D4FF);
  border-radius: 2px;
}

.cat-title {
  color: var(--color-text-primary);
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cat-count {
  font-size: 11px;
  color: var(--color-text-secondary);
  background: #f0f2f5;
  border-radius: 4px;
  padding: 1px 6px;
  white-space: nowrap;
  flex-shrink: 0;
}

/* 状态列表铺满剩余空间 */
.status-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-height: 0;
  justify-content: space-between;
}

/* 状态行 */
.status-row {
  display: grid;
  grid-template-columns: 68px 16px 1fr;
  align-items: center;
  gap: 4px;
  flex: 1;
  min-height: 0;
}

.status-label {
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  line-height: 1;
  text-align: right;
}

.status-num {
  font-size: 12px;
  font-weight: 700;
  color: var(--color-text-primary);
  font-variant-numeric: tabular-nums;
  text-align: right;
  line-height: 1;
}

/* 进度条 */
.progress-bar {
  position: relative;
  height: 14px;
  background: #e8e8e8;
  min-width: 0;
  clip-path: inset(0 round 7px);
}

/* 百分比 */
.progress-pct {
  position: absolute;
  left: 0; right: 0; top: 0; bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  font-weight: 700;
  white-space: nowrap;
  color: #ffffff;
  line-height: 1;
  text-shadow: 0 1px 2px rgba(0,0,0,0.6);
  pointer-events: none;
  z-index: 1;
}

.progress-fill {
  height: 100%;
  transition: width 0.3s ease;
}
</style>
