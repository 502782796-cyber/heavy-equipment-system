<template>
  <div class="equipment-page">
    <!-- 筛选栏 -->
    <el-card class="filter-card" shadow="hover">
      <el-form :inline="true" :model="filters" class="filter-form">
        <el-form-item :label="$t('状态')">
          <el-select v-model="filters.status" :placeholder="$t('全部')" clearable style="width: 110px">
            <el-option v-for="s in statusOptions" :key="s.value" :label="statusLabel(s.value)" :value="s.value" />
          </el-select>
        </el-form-item>
        
        <el-form-item :label="$t('设备类型')">
          <el-select v-model="filters.equipment_type_id" :placeholder="$t('全部')" clearable filterable style="width: 130px">
            <el-option 
              v-for="type in equipmentTypes" 
              :key="type.id" 
              :label="dictText(type.type_name)" 
              :value="type.id" 
            />
          </el-select>
        </el-form-item>
        
        <el-form-item :label="$t('所属项目')">
          <el-select v-model="filters.project_id" :placeholder="$t('全部')" clearable filterable style="width: 140px">
            <el-option 
              v-for="project in projectList" 
              :key="project.id" 
              :label="project.project_name" 
              :value="project.id" 
            />
          </el-select>
        </el-form-item>
        
        <el-form-item :label="$t('设备编码')">
          <el-input 
            v-model="filters.equipment_id" 
            :placeholder="$t('输入设备编码查询')" 
            clearable 
            style="width: 130px"
            @keyup.enter="loadData"
          />
        </el-form-item>

        <el-form-item class="button-group">
          <el-button type="primary" @click="loadData" :loading="loading" :icon="Search">{{ $t('搜索') }}</el-button>
          <el-button @click="resetFilters" :icon="Refresh">{{ $t('重置') }}</el-button>
        </el-form-item>
      </el-form>
      <div class="card-actions">
        <el-button type="success" plain @click="handleExport" :loading="exporting" :icon="Download" class="action-top-btn">{{ $t('导出 Excel') }}</el-button>
        <el-button type="primary" @click="handleAdd" class="action-top-btn">{{ $t('新增设备') }}</el-button>
      </div>
    </el-card>

    <!-- 数据表格 -->
    <el-card class="table-card" shadow="hover">
      <AdaptiveTable
        :data="paginatedList"
        :cell-style="equipmentCellStyle"
        border
        stripe 
        v-loading="loading" 
        style="width: 100%"
        :row-key="row => row.id"
        :header-cell-style="{ background: '#f5f7fa', color: '#606266', fontWeight: '600' }"
      >
        <el-table-column prop="equipment_id" :label="$t('设备编码')" min-width="120" show-overflow-tooltip />
        <el-table-column prop="purchase_contract_no" :label="$t('合同编号')" min-width="110" show-overflow-tooltip />
        <el-table-column prop="equipment_type_name" :label="$t('设备类型')" min-width="100" :formatter="dictCell" />
        <el-table-column :label="$t('型号')" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">
            <span>{{ row.model || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('签收日期')" min-width="100">
          <template #default="{ row }">
            <span>{{ row.purchase_date ? dayjs(row.purchase_date).format('YYYY-MM-DD') : '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="tonnage" :label="$t('规格')" min-width="90" />
        <el-table-column :label="$t('所属项目')" min-width="170" show-overflow-tooltip>
          <template #default="{ row }">
            <span>{{ row.current_project_name || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="$t('还款进度')"
          column-key="paymentProgress"
          class-name="progress-col"
          width="93"
          align="center"
        >
          <template #default="{ row }">{{ getPaymentProgress(row).text }}</template>
        </el-table-column>
        <el-table-column :label="$t('状态')" width="93" align="center">
          <template #default="{ row }">
            <el-tag :type="statusType(row.status)" size="small" effect="plain">{{ statusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="220" align="center">
          <template #default="{ row }">
            <div class="action-cell">
              <el-button type="info" link size="small" class="action-btn" @click="handleViewDetail(row)">{{ $t('📄 详情') }}</el-button>
              <el-button type="primary" link size="small" class="action-btn" @click="handleEdit(row)">{{ $t('✏️ 编辑') }}</el-button>
              <el-button type="danger" link size="small" class="action-btn" @click="handleDelete(row)">{{ $t('🗑️ 删除') }}</el-button>
            </div>
          </template>
        </el-table-column>
      </AdaptiveTable>

      <!-- 分页器 -->
      <div class="pagination-container">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          :page-sizes="[20, 30, 50, 100]"
          layout="sizes, prev, pager, next, total, jumper"
          :total="total"
          @size-change="handleSizeChange"
          @current-change="handlePageChange"
          background
        />
      </div>
    </el-card>

    <!-- 新增/编辑对话框 -->
    <el-dialog 
      v-model="showDialog" 
      :title="editMode ? $t('✏️ 编辑设备') : $t('➕ 新增设备')" 
      width="1200px"
      top="4vh"
      :close-on-click-modal="false"
      class="form-dialog"
    >
      <el-form :model="form" label-width="120px" label-position="right">
        <el-row :gutter="20">
          <el-col :span="8">
            <el-form-item :label="$t('设备编码')" required>
              <el-input v-model="form.equipment_id" :disabled="editMode" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('设备类型')" required>
              <el-select v-model="form.equipment_type_id" style="width: 100%" :placeholder="$t('请选择')">
                <el-option 
                  v-for="type in equipmentTypes" 
                  :key="type.id" 
                  :label="dictText(type.type_name)" 
                  :value="type.id" 
                />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('状态')">
              <el-select v-model="form.status" style="width: 100%">
                <el-option v-for="s in statusOptions" :key="s.value" :label="statusLabel(s.value)" :value="s.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('型号')">
              <el-input v-model="form.model" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('品牌')">
              <el-input v-model="form.brand" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('吨位')">
              <el-input v-model="form.tonnage" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('车辆识别代号')">
              <el-input v-model="form.vin_number" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('发动机编号')">
              <el-input v-model="form.engine_number" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('底盘号')">
              <el-input v-model="form.chassis_number" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('生产年份')">
              <el-input v-model="form.production_year" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('签收日期')">
              <el-date-picker v-model="form.purchase_date" type="date" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('状态更新日期')">
              <el-date-picker v-model="form.status_update_date" type="date" style="width: 100%" disabled />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('所属项目')">
              <el-select v-model="form.current_project_id" style="width: 100%" :placeholder="$t('请选择项目')" clearable filterable>
                <el-option 
                  v-for="project in projectList" 
                  :key="project.id" 
                  :label="project.project_name" 
                  :value="project.id" 
                />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('所属区域')">
              <el-input v-model="form.belonging_area" disabled :placeholder="$t('自动计算')" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('当前折旧价 (Rp)')">
              <el-input v-model="form.current_depreciation_value_display" disabled :placeholder="$t('自动计算')" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('折旧归属')">
              <el-button @click="openDepreciationCalendarForCurrent" style="width: 100%">
                {{ $t('📅 查看折旧日历') }}
              </el-button>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('采购合同编号')">
              <el-select
                v-model="form.purchase_contract_no"
                style="width: 100%"
                :placeholder="$t('请选择或输入合同编号')"
                clearable
                filterable
                allow-create
                default-first-option
                :filter-method="contractFilterMethod"
                @change="handleContractChange"
                @visible-change="handleContractDropdown"
              >
                <el-option
                  v-for="c in filteredContractOptions" 
                  :key="c.id" 
                  :label="`${c.contract_no}（${c.customer_name}）`" 
                  :value="c.contract_no" 
                />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('设备总价 (Rp)')">
              <el-input-number v-model="form.total_price" :precision="2" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('首付金额 (Rp)')">
              <el-input-number v-model="form.down_payment" :precision="2" :min="0" style="width: 100%" :placeholder="$t('请输入首付金额')" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('还款方式')">
              <el-select v-model="form.repayment_method" style="width: 100%" :placeholder="$t('请选择还款方式')" clearable>
                <el-option :label="$t('按月付')" value="按月付" />
                <el-option :label="$t('按季付')" value="按季付" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('每期付款金额 (Rp)')">
              <el-input-number v-model="form.monthly_payment" :precision="2" :min="0" style="width: 100%" :placeholder="$t('请输入每期付款金额')" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('设备分期数')">
              <el-input-number v-model="form.installment_periods" :min="1" :max="100000" :step="1" step-strictly style="width: 100%" :placeholder="$t('请输入分期数')" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('已还总额')">
              <el-input-number v-model="form.total_paid" :precision="2" :min="0" style="width: 100%" :placeholder="$t('请输入已还总额')" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('还款日历')">
              <el-button @click="openRepaymentCalendarForCurrent" style="width: 100%">
                {{ $t('📅 查看还款日历') }}
              </el-button>
            </el-form-item>
          </el-col>
          <el-col :span="16">
            <el-form-item :label="$t('附件')">
              <AttachmentManager v-model="form.attachments" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="$t('备注')">
              <el-input v-model="form.remarks" type="textarea" :rows="3" resize="none" />
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
      <template #footer>
        <el-button @click="showDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="handleSubmit">{{ $t('确定') }}</el-button>
      </template>
    </el-dialog>

    <!-- 设备详情对话框 -->
    <el-dialog v-model="showDetailDialog" :title="$t('📄 设备详情')" width="850px" class="detail-dialog">
      <el-descriptions :column="2" border v-if="detailData">
        <el-descriptions-item :label="$t('设备编码')">{{ detailData.equipment_id }}</el-descriptions-item>
        <el-descriptions-item :label="$t('设备类型')">{{ dictText(detailData.equipment_type_name) }}</el-descriptions-item>
        <el-descriptions-item :label="$t('型号')">{{ detailData.model || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('品牌')">{{ detailData.brand || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('车辆识别代号')">{{ detailData.vin_number || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('发动机编号')">{{ detailData.engine_number || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('底盘号')">{{ detailData.chassis_number || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('规格')">{{ detailData.tonnage || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('生产年份')">{{ detailData.production_year || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('签收日期')">{{ detailData.purchase_date ? dayjs(detailData.purchase_date).format('YYYY-MM-DD') : '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('使用日期')">{{ detailData.usage_start_date ? dayjs(detailData.usage_start_date).format('YYYY-MM-DD') : '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('状态更新日期')">{{ detailData.status_update_date ? dayjs(detailData.status_update_date).format('YYYY-MM-DD') : '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('所属区域')">{{ detailData.belonging_area || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('所属项目')">{{ detailData.current_project_name || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('折旧归属')">
          <el-button size="small" type="primary" @click="openDepreciationCalendarFromDetail">
            {{ $t('📅 查看折旧日历') }}
          </el-button>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('当前折旧价 (Rp)')">{{ detailData.current_depreciation_value != null ? 'Rp ' + Number(detailData.current_depreciation_value).toLocaleString() : '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('设备总价 (Rp)')">{{ detailData.total_price ? 'Rp ' + detailData.total_price.toLocaleString() : '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('采购合同编号')">{{ detailData.purchase_contract_no || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('首付金额 (Rp)')">{{ detailData.down_payment ? 'Rp ' + Number(detailData.down_payment).toLocaleString() : '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('还款方式')">{{ detailData.repayment_method || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('每期付款金额 (Rp)')">{{ detailData.monthly_payment != null ? 'Rp ' + Number(detailData.monthly_payment).toLocaleString() : '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('设备分期数')">{{ detailData.installment_periods != null ? detailData.installment_periods : '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('已还总额')">{{ detailData.total_paid > 0 ? 'Rp ' + Number(detailData.total_paid).toLocaleString() : '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('还款日历')">
          <el-button size="small" type="primary" @click="openRepaymentCalendarFromDetail">
            {{ $t('📅 查看还款日历') }}
          </el-button>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('状态')">
          <el-tag :type="statusType(detailData.status)" size="small" effect="plain">{{ statusLabel(detailData.status) }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item :label="$t('备注')" :span="2">{{ detailData.remarks || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="$t('附件')" :span="2">
          <AttachmentManager readonly :model-value="detailAttachments" />
        </el-descriptions-item>
      </el-descriptions>

      <template #footer>
        <el-button @click="showDetailDialog = false">{{ $t('关闭') }}</el-button>
      </template>
    </el-dialog>

    <!-- 折旧日历对话框 -->
    <el-dialog v-model="showDepreciationCalendar" width="960px" class="depr-calendar-dialog" top="4vh">
      <template #header>
        <div class="depr-dialog-header">
          <span class="depr-dialog-title">{{ $t('📅 设备折旧日历') }}</span>
          <el-popover placement="bottom-start" :width="460" trigger="hover">
            <template #reference>
              <el-icon class="depr-help-icon"><QuestionFilled /></el-icon>
            </template>
            <div class="depr-rules">
              <h4>{{ $t('折旧计算规则') }}</h4>
              <p><b>{{ $t('1. 设备分类') }}</b>{{ $t('：分「起重机」（汽车吊、履带吊、越野吊、塔式起重机）和「非起重机」（其他设备）两类，适用不同折旧比例。') }}</p>
              <p><b>{{ $t('2. 月折旧额 = 设备原价 × 1/当月所属年限的分母') }}</b>{{ $t('，分母如下：') }}</p>
              <table class="depr-rules-table">
                <tr><th>{{ $t('使用年限') }}</th><th>{{ $t('第1年') }}</th><th>{{ $t('第2年') }}</th><th>{{ $t('第3年') }}</th><th>{{ $t('第4年') }}</th><th>{{ $t('第5年') }}</th><th>{{ $t('第6年') }}</th></tr>
                <tr><td>{{ $t('起重机') }}</td><td>30</td><td>36</td><td>42</td><td>48</td><td>72</td><td>72</td></tr>
                <tr><td>{{ $t('非起重机') }}</td><td>28</td><td>32</td><td>36</td><td>72</td><td>72</td><td>72</td></tr>
              </table>
              <p class="depr-rules-note">{{ $t('第 6 年之后固定按最后一年的分母（72）继续计算。例：原价 Rp 600,000 的起重机，第 1 年月折旧 = 600,000 × 1/30 = Rp 20,000。') }}</p>
              <p><b>{{ $t('3. 当前折旧价') }}</b> {{ $t('= 原价 ×（1 − 累计折旧率），最低不低于原价的 5%（到达底线后每月折旧成本仍继续计算）。') }}</p>
              <p><b>{{ $t('4. 成本归属') }}</b>{{ $t('：按日历上每天的项目归属天数，将当月折旧额分摊到各项目；点击「生成折旧成本归属」后写入支出明细。') }}</p>
            </div>
          </el-popover>
        </div>
      </template>
      <div v-if="currentCalendarEquipment">
        <div class="depr-calendar-header">
          <span class="depr-equip-name">{{ currentCalendarEquipment.equipment_name }}（{{ currentCalendarEquipment.equipment_id }}）</span>
          <el-date-picker v-model="calendarMonth" type="month" :placeholder="$t('选择月份')" value-format="YYYY-MM" style="width: 150px" @change="onCalendarMonthChange" />
        </div>

        <!-- 概览条 -->
        <div class="depr-overview">
          <div class="depr-overview-item">
            <div class="depr-overview-num">{{ deprDaysInMonth }}</div>
            <div class="depr-overview-label">{{ $t('本月天数') }}</div>
          </div>
          <div class="depr-overview-item">
            <div class="depr-overview-num assigned">{{ deprAssignedDays }}</div>
            <div class="depr-overview-label">{{ $t('已分配') }}</div>
          </div>
          <div class="depr-overview-item">
            <div class="depr-overview-num unassigned">{{ deprUnassignedDays }}</div>
            <div class="depr-overview-label">{{ $t('待分配') }}</div>
          </div>
          <div class="depr-overview-item">
            <div class="depr-overview-num money">Rp {{ formatMoney(deprCalendarData.monthlyDepreciation) }}</div>
            <div class="depr-overview-label">{{ $t('月折旧额') }}</div>
          </div>
        </div>

        <!-- 项目图例 -->
        <div class="depr-legend" v-if="deprLegend.length > 0">
          <span v-for="lp in deprLegend" :key="lp.key" class="depr-legend-item">
            <span class="depr-legend-dot" :style="{ background: lp.color }"></span>
            {{ lp.name }}<span class="depr-legend-days">{{ $t('{n}天', { n: lp.days }) }}</span>
          </span>
          <span class="depr-legend-item" v-if="deprUnassignedDays > 0">
            <span class="depr-legend-dot depr-legend-dot-none"></span>{{ $t('待分配') }}<span class="depr-legend-days">{{ $t('{n}天', { n: deprUnassignedDays }) }}</span>
          </span>
        </div>

        <!-- 日历网格 -->
        <div class="depr-calendar-grid">
          <div class="depr-weekday" v-for="(day, i) in weekdays" :key="day" :class="{ 'weekend-head': i === 0 || i === 6 }">{{ day }}</div>
          <div class="depr-day" v-for="cell in calendarCells" :key="cell.date || cell.emptyKey" :class="{ 'empty': !cell.date, 'weekend': cell.isWeekend, 'today': cell.isToday }">
            <div v-if="cell.date" class="day-inner">
              <div class="day-top">
                <span class="day-num">{{ cell.day }}</span>
                <span v-if="cell.isToday" class="today-badge">{{ $t('今天') }}</span>
              </div>
              <span
                class="day-proj"
                :title="cell.projectName || $t('待分配')"
                :class="cell.projectName ? '' : 'proj-unassigned'"
                :style="cell.projectName ? { background: projectColor(cell.projectName) + '1a', color: projectColor(cell.projectName), borderColor: projectColor(cell.projectName) + '55' } : {}"
              >{{ cell.projectName || $t('待分配') }}</span>
            </div>
          </div>
        </div>

        <div class="depr-bottom" v-if="deprCalendarData.totalDays > 0">
          <div class="depr-summary">
            <h4>{{ $t('月度项目归属统计') }}</h4>
            <AdaptiveTable stripe :data="deprCalendarData.daysPerProject" size="small" border style="width: 100%">
              <el-table-column prop="projectName" :label="$t('项目')" min-width="120">
                <template #default="{ row }">
                  <span class="depr-legend-dot" :style="{ background: projectColor(row.projectName), marginRight: '6px' }"></span>
                  {{ row.projectName }}
                </template>
              </el-table-column>
              <el-table-column prop="days" :label="$t('天数')" width="60" align="center" />
              <el-table-column v-if="deprCalendarData.monthlyDepreciation > 0" :label="$t('折旧成本')" width="130" align="right">
                <template #default="{ row }"><span class="depr-money">Rp {{ formatMoney(row.cost) }}</span></template>
              </el-table-column>
            </AdaptiveTable>
            <div class="depr-total" v-if="deprCalendarData.monthlyDepreciation > 0">
              {{ $t('月折旧总额：') }}<span class="depr-money">Rp {{ formatMoney(deprCalendarData.monthlyDepreciation) }}</span>
            </div>
          </div>
          <div class="depr-formula" v-if="deprCalendarData.depreciationFormula">
            <h4>{{ $t('折旧计算') }}</h4>
            <el-descriptions :column="1" border size="small">
              <el-descriptions-item :label="$t('折旧类型')">
                <el-tag :type="deprCalendarData.isCrane ? 'warning' : 'info'" size="small" effect="light">{{ deprCalendarData.isCrane ? $t('起重机') : $t('非起重机') }}</el-tag>
              </el-descriptions-item>
              <el-descriptions-item :label="$t('使用年限')">{{ $t('第 {y} 年（已使用 {m} 个月）', { y: deprCalendarData.yearOfLife, m: deprCalendarData.monthsElapsed }) }}</el-descriptions-item>
              <el-descriptions-item :label="$t('计算公式')">
                <span class="formula-text">{{ deprCalendarData.depreciationFormula }}</span>
              </el-descriptions-item>
            </el-descriptions>
          </div>
        </div>
        <div class="depr-summary depr-empty" v-else>
          <el-empty :description="$t('当月暂无日历数据')" :image-size="80" />
        </div>
      </div>
      <template #footer>
        <el-button @click="showDepreciationCalendar = false">{{ $t('关闭') }}</el-button>
      </template>
    </el-dialog>

    <!-- 还款日历对话框 -->
    <RepaymentCalendarDialog ref="repayCalendarRef" />
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { progressCellStyle, type TableCellContext } from '../utils/table'
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { ref, computed, watch, nextTick, onMounted } from 'vue'
import dayjs from 'dayjs'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh, Search, QuestionFilled, Download } from '@element-plus/icons-vue'
import { equipmentApi, projectApi, contractApi, dictApi } from '../api'
import { formatMoneyShort } from '../utils/money'
import { dictText } from '../utils/dictText'
import { exportStyledExcel } from '../utils/exportExcel'
import axios from 'axios'
import RepaymentCalendarDialog from '../components/RepaymentCalendarDialog.vue'
import AttachmentManager from '../components/AttachmentManager.vue'

// 表格直出字段的字典多语言格式化（设备类型等）
const dictCell = (_row: any, _col: any, value: any) => dictText(value)

const rawList = ref([])
const total = ref(0)
const equipmentTypes = ref([])
const projectList = ref([])

const currentPage = ref(1)
const pageSize = ref(20)

const paginatedList = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  const end = start + pageSize.value
  return rawList.value.slice(start, end)
})

const loading = ref(false)
const showDialog = ref(false)
const showDetailDialog = ref(false)
const editMode = ref(false)
const editingId = ref<number | null>(null)
const detailData = ref<any>(null)

// 折旧日历相关
const showDepreciationCalendar = ref(false)
const currentCalendarEquipment = ref<any>(null)
const calendarMonth = ref(new Date().toISOString().slice(0, 7))
const deprCalendarData = ref<any>({ days: [], monthlyDepreciation: 0, depreciationFormula: '', isCrane: false, monthsElapsed: 0, yearOfLife: 0, daysPerProject: [], totalDays: 0 })
const weekdays = computed(() => [t('日'), t('一'), t('二'), t('三'), t('四'), t('五'), t('六')])

// 项目配色（与独立日历页一致）
const PROJECT_COLORS = ['#409eff', '#67c23a', '#e6a23c', '#f56c6c', '#7262fd', '#3aa7d8', '#0d8a5a', '#c76097', '#8a6d3b', '#5b8ff9']
const projectColor = (name: string) => {
  if (!name) return '#c0c4cc'
  let sum = 0
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i)
  return PROJECT_COLORS[sum % PROJECT_COLORS.length]
}

const todayStr = (() => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})()

const formatMoney = (v: any) => formatMoneyShort(v)

// 折旧日历对话框：概览与图例
const deprDaysInMonth = computed(() => {
  if (!calendarMonth.value) return 0
  const [year, month] = calendarMonth.value.split('-').map(Number)
  return new Date(year, month, 0).getDate()
})
const deprAssignedDays = computed(() => deprCalendarData.value.days?.length || 0)
const deprUnassignedDays = computed(() => Math.max(deprDaysInMonth.value - deprAssignedDays.value, 0))
const deprLegend = computed(() => {
  const map = new Map<string, { key: string; name: string; days: number; color: string }>()
  for (const d of deprCalendarData.value.days || []) {
    const name = d.project_name || t('闲置')
    const key = d.project_id == null ? 'null' : String(d.project_id)
    if (!map.has(key)) map.set(key, { key, name, days: 0, color: projectColor(name) })
    map.get(key)!.days++
  }
  return Array.from(map.values()).sort((a, b) => b.days - a.days)
})

// 详情对话框内的折旧日历
const detailCalendarMonth = ref(new Date().toISOString().slice(0, 7))
const detailCalendarData = ref<any>({ days: [], monthlyDepreciation: 0, daysPerProject: [], totalDays: 0 })

const detailCalendarCells = computed(() => {
  if (!detailCalendarMonth.value) return []
  const [year, month] = detailCalendarMonth.value.split('-').map(Number)
  const firstDay = new Date(year, month - 1, 1)
  const lastDate = new Date(year, month, 0)
  const daysInMonth = lastDate.getDate()
  const startWeekday = firstDay.getDay()
  const cells: any[] = []
  for (let i = 0; i < startWeekday; i++) {
    cells.push({ emptyKey: `de-${i}`, date: '', day: 0, isWeekend: false, projectName: '' })
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const dateObj = new Date(year, month - 1, day)
    const dayOfWeek = dateObj.getDay()
    const dayData = detailCalendarData.value.days.find((d: any) => {
      const ld = d.log_date
      if (!ld) return false
      const ldStr = typeof ld === 'string' ? ld.substring(0, 10) : ld
      return ldStr === date
    })
    cells.push({ date, day, isWeekend: dayOfWeek === 0 || dayOfWeek === 6, projectName: dayData ? (dayData.project_name || t('闲置')) : null })
  }
  return cells
})

async function loadDetailCalendar() {
  if (!detailData.value || !detailCalendarMonth.value) return
  try {
    const token = localStorage.getItem('token')
    const res = await axios.get(
      `/api/equipment-calendar/equipment/${detailData.value.id}/calendar/${detailCalendarMonth.value}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    detailCalendarData.value = res.data.data || { days: [], monthlyDepreciation: 0, daysPerProject: [], totalDays: 0 }
  } catch (e) {
    console.error('[详情日历] 加载失败:', e)
  }
}

const calendarCells = computed(() => {
  if (!calendarMonth.value) return []
  const [year, month] = calendarMonth.value.split('-').map(Number)
  const firstDay = new Date(year, month - 1, 1)
  const lastDate = new Date(year, month, 0)
  const daysInMonth = lastDate.getDate()
  const startWeekday = firstDay.getDay()
  const cells: any[] = []
  for (let i = 0; i < startWeekday; i++) {
    cells.push({ emptyKey: `e-${i}`, date: '', day: 0, isWeekend: false, isToday: false, projectName: '' })
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const dateObj = new Date(year, month - 1, day)
    const dayOfWeek = dateObj.getDay()
    const dayData = deprCalendarData.value.days.find((d: any) => {
      const ld = d.log_date
      if (!ld) return false
      const ldStr = typeof ld === 'string' ? ld.substring(0, 10) : ld
      return ldStr === date
    })
    cells.push({ date, day, isWeekend: dayOfWeek === 0 || dayOfWeek === 6, isToday: date === todayStr, projectName: dayData ? dayData.project_name : null })
  }
  return cells
})

async function openDepreciationCalendar(row: any) {
  currentCalendarEquipment.value = row
  calendarMonth.value = dayjs().format('YYYY-MM')
  showDepreciationCalendar.value = true
  await loadDepreciationCalendar()
}

function openDepreciationCalendarForCurrent() {
  const equip = editingId.value ? rawList.value.find((r: any) => r.id === editingId.value) : form.value
  if (equip && (equip as any).id) {
    openDepreciationCalendar(equip)
  } else {
    ElMessage.warning(t('请先选择或编辑设备'))
  }
}

function openDepreciationCalendarFromDetail() {
  if (detailData.value) {
    openDepreciationCalendar(detailData.value)
  }
}

// 还款日历：完整展示首付 + 第 1 期至最后一期的逐期还款情况
const repayCalendarRef = ref<InstanceType<typeof RepaymentCalendarDialog> | null>(null)

function openRepaymentCalendarForCurrent() {
  const equip: any = editingId.value ? rawList.value.find((r: any) => r.id === editingId.value) : form.value
  if (equip && equip.id) {
    repayCalendarRef.value?.open(equip)
  } else {
    ElMessage.warning(t('请先选择或编辑设备'))
  }
}

function openRepaymentCalendarFromDetail() {
  if (detailData.value) repayCalendarRef.value?.open(detailData.value)
}

async function loadDepreciationCalendar() {
  if (!currentCalendarEquipment.value || !calendarMonth.value) return
  try {
    const token = localStorage.getItem('token')
    const res = await axios.get(
      `/api/equipment-calendar/equipment/${currentCalendarEquipment.value.id}/calendar/${calendarMonth.value}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    deprCalendarData.value = res.data.data || { days: [], monthlyDepreciation: 0, depreciationFormula: '', isCrane: false, monthsElapsed: 0, yearOfLife: 0, daysPerProject: [], totalDays: 0 }
  } catch (e) {
    console.error('[折旧日历] 加载失败:', e)
  }
}

function onCalendarMonthChange() {
  loadDepreciationCalendar()
}

const filters = ref({
  equipment_id: '',
  status: undefined,
  equipment_type_id: undefined,
  project_id: undefined,
  page: 1,
  page_size: 20
})

const form = ref({
  equipment_id: '',
  equipment_type_id: null,
  model: '',
  brand: '',
  vin_number: '',
  engine_number: '',
  chassis_number: '',
  tonnage: '',
  production_year: '',
  purchase_date: '',
  usage_start_date: '',
  status_update_date: null,
  current_project_id: null,
  belonging_area: '',
  status: '闲置中',
  total_price: null,
  is_paid_off: 1,
  purchase_contract_no: '',
  down_payment: null,
  repayment_method: '',
  monthly_payment: null,
  installment_periods: null,
  total_paid: 0,
  current_depreciation_value: null,
  current_depreciation_value_display: '',
  remarks: '',
  attachments: [] as any[]
})

// 附件 JSON 字符串→数组（后端存 JSON，口径同审批附件）
const parseAttachments = (v: any): any[] => {
  if (!v) return []
  try {
    const a = typeof v === 'string' ? JSON.parse(v) : v
    return Array.isArray(a) ? a : []
  } catch { return [] }
}
const detailAttachments = computed(() => parseAttachments(detailData.value?.attachments))

// 新增：重置表单，避免残留上一次编辑的数据（含附件）
const handleAdd = () => {
  editMode.value = false
  editingId.value = null
  const empty = {
    equipment_id: '', equipment_type_id: null, model: '', brand: '',
    vin_number: '', engine_number: '', chassis_number: '', tonnage: '', production_year: '',
    purchase_date: '', usage_start_date: '', status_update_date: null,
    current_project_id: null, belonging_area: '', status: '闲置中',
    total_price: null, is_paid_off: 1, purchase_contract_no: '', down_payment: null,
    repayment_method: '', monthly_payment: null, installment_periods: null, total_paid: 0,
    current_depreciation_value: null, current_depreciation_value_display: '',
    remarks: '', attachments: [] as any[]
  }
  suppressAutofill.value = true
  Object.assign(form.value, empty)
  nextTick(() => { suppressAutofill.value = false })
  showDialog.value = true
}

// 还款进度：只显示已付占比的百分比，底色区分已结清（绿）/ 已逾期（红）/ 还款中（橙）/ 无期次信息（灰）
const getPaymentProgress = (row: any) => {
  const totalPrice = Number(row.total_price) || 0
  const totalPaid = Number(row.total_paid) || 0
  const monthlyPayment = Number(row.monthly_payment) || 0
  const downPayment = Number(row.down_payment) || 0
  const purchaseDate = row.purchase_date
  const repaymentMethod = row.repayment_method

  if (!totalPrice) {
    return { percent: 0, color: '#909399', text: '-' }
  }

  const progressPercent = Math.min(Math.round((totalPaid / totalPrice) * 100), 100)

  // If fully paid
  if (totalPaid >= totalPrice) {
    return { percent: 100, color: '#67C23A', text: '100%' }
  }
  if (monthlyPayment && repaymentMethod && purchaseDate) {
    const purchase = new Date(purchaseDate)
    const now = new Date()

    let monthsPerPeriod: number
    if (repaymentMethod === '按月付') {
      monthsPerPeriod = 1
    } else if (repaymentMethod === '按季付') {
      monthsPerPeriod = 3
    } else {
      monthsPerPeriod = 1
    }

    const totalMonths = ((now.getFullYear() - purchase.getFullYear()) * 12) + (now.getMonth() - purchase.getMonth())
    // 首付算第1期，所以后续需要付的期数 = 总月数 - 1
    const monthsAfterDownPayment = Math.max(0, totalMonths - 1)
    const periodsElapsed = Math.max(0, Math.floor(monthsAfterDownPayment / monthsPerPeriod))
    const expectedPaid = downPayment + (periodsElapsed * monthlyPayment)

    if (totalPaid < expectedPaid) {
      return { percent: progressPercent, color: '#F56C6C', text: `${progressPercent}%` }
    }
    return { percent: progressPercent, color: '#E6A23C', text: `${progressPercent}%` }
  }

  // No period info, just show basic progress
  return { percent: progressPercent, color: '#909399', text: `${progressPercent}%` }
}

const equipmentCellStyle = ({ row, column }: TableCellContext) => {
  if (column.columnKey === 'paymentProgress') return progressCellStyle(getPaymentProgress(row))
}

// 状态可选项来自「系统管理 → 字典管理」；接口不可用时用内置 5 种状态兜底
const DEFAULT_STATUSES = ['闲置中', '使用正常', '故障维修', '维修待件', '报废']
const statusOptions = ref<{ value: string; label: string }[]>(
  DEFAULT_STATUSES.map(v => ({ value: v, label: v }))
)

async function loadDictOptions() {
  try {
    const res: any = await dictApi.getOptions()
    const list = res.data?.equipment_status || []
    if (list.length) statusOptions.value = list.map((i: any) => ({ value: i.value, label: i.label }))
  } catch (e) {
    console.error('加载字典选项失败:', e)
  }
}

const statusType = (status: string) => {
  const map: any = { 
    '闲置中': 'info', 
    '使用正常': 'success', 
    '故障维修': 'warning', 
    '维修待件': 'danger', 
    '报废': 'danger' 
  }
  return map[status] || 'info'
}

// 显示名完全以字典为准（字典管理里维护的三语显示名），字典里没有的历史值原样显示
const statusLabel = (status: string) => {
  if (!status) return status
  const item = statusOptions.value.find(o => o.value === status)
  return dictText(item ? item.label : status)
}

const loadEquipmentTypes = async () => {
  try {
    const res: any = await equipmentApi.getTypes()
    equipmentTypes.value = res.data || []
  } catch (e) {
    console.error('加载设备类型失败:', e)
  }
}

const loadData = async () => {
  loading.value = true
  try {
    filters.value.page = currentPage.value
    filters.value.page_size = pageSize.value
    
    const res: any = await equipmentApi.getList(filters.value)
    rawList.value = res.data || []
    total.value = res.total || res.count || rawList.value.length
  } catch (e) {
    ElMessage.error(t('加载失败'))
  } finally {
    loading.value = false
  }
}

const resetFilters = () => {
  filters.value = {
    equipment_id: '',
    status: undefined,
    equipment_type_id: undefined,
    project_id: undefined,
    page: 1,
    page_size: 20
  }
  currentPage.value = 1
  loadData()
}

// ===== 导出 Excel：列与表格一致，导出当前筛选后的全部数据（不限当前页） =====
const exporting = ref(false)
const STATUS_EXPORT_COLOR: Record<string, string> = {
  info: '#909399', success: '#67C23A', warning: '#E6A23C', danger: '#F56C6C'
}
async function handleExport() {
  if (!rawList.value.length) {
    ElMessage.warning(t('暂无可导出的数据'))
    return
  }
  exporting.value = true
  try {
    await exportStyledExcel({
      columns: [
        { header: t('设备编码'), value: (r: any) => r.equipment_id || '' },
        { header: t('合同编号'), value: (r: any) => r.purchase_contract_no || '' },
        { header: t('设备类型'), value: (r: any) => dictText(r.equipment_type_name || '') },
        { header: t('型号'), value: (r: any) => r.model || '-' },
        { header: t('签收日期'), value: (r: any) => r.purchase_date ? dayjs(r.purchase_date).format('YYYY-MM-DD') : '-' },
        { header: t('规格'), value: (r: any) => r.tonnage ?? '' },
        { header: t('所属项目'), value: (r: any) => r.current_project_name || '-' },
        {
          header: t('还款进度'), align: 'center',
          value: (r: any) => getPaymentProgress(r).text,
          color: (r: any) => { const p = getPaymentProgress(r); return p.text === '-' ? undefined : p.color }
        },
        {
          header: t('状态'), align: 'center',
          value: (r: any) => statusLabel(r.status),
          color: (r: any) => STATUS_EXPORT_COLOR[statusType(r.status)]
        }
      ],
      rows: rawList.value,
      sheetName: t('设备档案'),
      fileName: `${t('设备档案')}_${dayjs().format('YYYYMMDD_HHmm')}.xlsx`
    })
    ElMessage.success(t('已导出 {n} 条数据', { n: rawList.value.length }))
  } catch (e: any) {
    console.error('导出失败:', e)
    ElMessage.error(t('导出 Excel 失败：') + (e?.message || e))
  } finally {
    exporting.value = false
  }
}

const loadProjects = async () => {
  try {
    const res: any = await projectApi.getList({ project_type: 'sub' })
    projectList.value = res.data || []
  } catch (e) {
    console.error('加载项目列表失败', e)
  }
}

// ===== 采购合同下拉（数据来自合同档案，支持模糊匹配）=====
const contractOptions = ref<any[]>([])
const contractFilterQuery = ref('')

const filteredContractOptions = computed(() => {
  const q = contractFilterQuery.value.trim().toLowerCase()
  if (!q) return contractOptions.value
  return contractOptions.value.filter((c: any) =>
    (c.contract_no || '').toLowerCase().includes(q) ||
    (c.customer_name || '').toLowerCase().includes(q)
  )
})

const contractFilterMethod = (q: string) => {
  contractFilterQuery.value = q || ''
}

const loadContractOptions = async () => {
  try {
    const res: any = await contractApi.getOptions()
    contractOptions.value = res.data || []
  } catch (e) {
    console.error('加载合同选项失败', e)
  }
}

// 下拉展开时刷新选项并清空过滤词
const handleContractDropdown = async (visible: boolean) => {
  if (visible) {
    contractFilterQuery.value = ''
    await loadContractOptions()
  }
}

// 选中合同后自动回填：设备价格、首付、还款方式、分期数、每期金额
// 规则：
//   设备价格 = 合同明细中同设备类型的单价
//   首付金额 = 设备单价 × 合同预付款 / 合同总价
//   还款方式 = 合同付款周期（按月/按季）
//   设备分期数 = 合同分期数
//   每期付款金额 = （设备价格 - 首付）/ 期数
const applyContractAutofill = () => {
  const no = form.value.purchase_contract_no
  if (!no) return
  const c = contractOptions.value.find((x: any) => x.contract_no === no)
  if (!c) return // 手输的旧编号（allow-create）不触发回填

  const typeId = form.value.equipment_type_id
  let unitPrice: number | null = null
  if (typeId && Array.isArray(c.items)) {
    const matched = c.items.find((it: any) => Number(it.equipment_type_id) === Number(typeId))
    if (matched) unitPrice = Number(matched.unit_price) || 0
  }

  const totalPrice = Number(c.total_price) || 0
  const advance = Number(c.advance_payment) || 0
  const installments = Number(c.installments) || 0

  if (unitPrice !== null) {
    form.value.total_price = unitPrice
  } else if (typeId) {
    ElMessage.info(t('合同中未找到该设备类型的价格'))
  }

  const basePrice = unitPrice !== null ? unitPrice : (Number(form.value.total_price) || 0)

  // 首付金额 = 设备单价 × 合同预付款 / 合同总价
  if (basePrice > 0 && totalPrice > 0) {
    form.value.down_payment = Number((basePrice * advance / totalPrice).toFixed(2))
  }

  // 还款方式 ← 合同付款周期（存中文原值，与下拉 value 一致）
  form.value.repayment_method = c.payment_cycle === 'quarterly' ? '按季付' : '按月付'
  // 设备分期数 ← 合同分期数
  if (installments > 0) {
    form.value.installment_periods = installments
  }

  // 每期付款金额 = （设备价格 - 首付）/ 期数
  const dp = Number(form.value.down_payment) || 0
  if (basePrice > 0 && installments > 0) {
    form.value.monthly_payment = Number(((basePrice - dp) / installments).toFixed(2))
  }
}

const handleContractChange = () => {
  applyContractAutofill()
}

// 先选合同后选/改设备类型时，重新按类型取价并回填（编辑弹窗回填数据时不触发，避免覆盖已存值）
const suppressAutofill = ref(false)
watch(() => form.value.equipment_type_id, () => {
  if (suppressAutofill.value) return
  if (showDialog.value && form.value.purchase_contract_no) {
    applyContractAutofill()
  }
})

const handlePageChange = (page: number) => {
  currentPage.value = page
  loadData()
}

const handleSizeChange = (size: number) => {
  pageSize.value = size
  currentPage.value = 1
  loadData()
}

const handleSubmit = async () => {
  try {
    const submitData = {
      ...form.value,
      purchase_date: form.value.purchase_date ? new Date(form.value.purchase_date).toISOString().split('T')[0] : null,
      usage_start_date: form.value.usage_start_date ? new Date(form.value.usage_start_date).toISOString().split('T')[0] : null
    }
    
    if (editMode.value && editingId.value) {
      await equipmentApi.update(editingId.value, submitData)
      ElMessage.success(t('更新成功'))
    } else {
      await equipmentApi.create(submitData)
      ElMessage.success(t('创建成功'))
    }
    showDialog.value = false
    loadData()
  } catch (e: any) {
    console.error('操作错误:', e)
    ElMessage.error(e.response?.data?.error || t('操作失败'))
  }
}

const handleViewDetail = async (row: any) => {
  try {
    const res: any = await equipmentApi.getDetail(row.id)
    detailData.value = res.data
    detailCalendarMonth.value = dayjs().format('YYYY-MM')
    showDetailDialog.value = true
    await loadDetailCalendar()
  } catch (e: any) {
    ElMessage.error(t('加载设备详情失败'))
  }
}

const handleEdit = (row: any) => {
  editMode.value = true
  editingId.value = row.id
  const formData = { ...row }
  formData.attachments = parseAttachments(row.attachments)
  if (formData.purchase_date) {
    formData.purchase_date = new Date(formData.purchase_date)
  }
  if (formData.usage_start_date) {
    formData.usage_start_date = new Date(formData.usage_start_date)
  }
  if (formData.status_update_date) {
    formData.status_update_date = new Date(formData.status_update_date)
  }
  // 设置折旧价显示值
  formData.current_depreciation_value_display = row.current_depreciation_value != null 
    ? 'Rp ' + Number(row.current_depreciation_value).toLocaleString() 
    : '-'
  // 回填期间挂起自动取价，避免 watch 触发覆盖已保存的付款数据
  suppressAutofill.value = true
  Object.assign(form.value, formData)
  nextTick(() => { suppressAutofill.value = false })
  showDialog.value = true
}

const handleDelete = async (row: any) => {
  await ElMessageBox.confirm(t('确定删除该设备？'), t('提示'), { type: 'warning' })
  try {
    await equipmentApi.delete(row.id)
    ElMessage.success(t('删除成功'))
    loadData()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('删除失败'))
  }
}

onMounted(() => {
  loadDictOptions()
  loadEquipmentTypes()
  loadProjects()
  loadContractOptions()
  loadData()
})
</script>

<script lang="ts">
export default {
  name: 'EquipmentManagement'
}
</script>

<style scoped>
.equipment-page {
  padding: 20px;
  background: linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%);
  min-height: calc(100vh - 60px);
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
  padding: 0 4px;
}

.page-title {
  font-size: 24px;
  font-weight: 600;
  color: #2c3e50;
  margin: 0;
}

.filter-card {
  margin-bottom: 20px;
  border-radius: 12px;
}

.filter-card :deep(.el-card__body) {
  padding: 20px 24px;
  display: flex;
  align-items: flex-end;
  gap: 12px;
}

.filter-form {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: flex-end;
  flex: 1;
  min-width: 0;
}

.filter-form .el-form-item {
  margin-bottom: 0;
}

.filter-form :deep(.el-form-item__label) {
  line-height: 32px;
  height: 32px;
}

.button-group {
  margin-left: auto;
  display: flex;
  gap: 8px;
  align-items: flex-end;
  flex-shrink: 0;
}

.button-group .el-button {
  height: 32px;
}

.card-actions {
  display: flex;
  gap: 8px;
  align-items: flex-end;
  flex-shrink: 0;
}

.action-top-btn {
  height: 32px;
  margin-left: 0 !important;
}

.table-card {
  border-radius: 12px;
}

.table-card :deep(.el-card__body) {
  padding: 20px 24px;
}

.model-brand {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.model {
  font-weight: 500;
  color: #303133;
}

.brand {
  font-size: 12px;
  color: #909399;
}

.pagination-container {
  margin-top: 20px;
  display: flex;
  justify-content: flex-end;
}

/* 操作列：按钮间留空、整体调小 */
.action-cell {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 6px;
}
.action-cell .action-btn {
  font-size: 12px;
  padding: 2px 0;
  min-height: auto;
  margin-left: 0 !important; /* 覆盖 Element Plus 相邻按钮默认 12px 左外边距，避免与 gap 叠加 */
}

.form-dialog {
  max-width: 94vw;
  max-height: 92vh;
  display: flex;
  flex-direction: column;
}
.form-dialog :deep(.el-dialog__body) {
  padding: 18px 24px 6px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #9FC4EE #EAF0F7;
}
.form-dialog :deep(.el-dialog__body::-webkit-scrollbar) { width: 6px; }
.form-dialog :deep(.el-dialog__body::-webkit-scrollbar-thumb) { background: #9FC4EE; border-radius: 3px; }
.form-dialog :deep(.el-dialog__body::-webkit-scrollbar-thumb:hover) { background: #1677FF; }
.form-dialog :deep(.el-dialog__body::-webkit-scrollbar-track) { background: #EAF0F7; }
.form-dialog :deep(.el-form-item) { margin-bottom: 12px; }
.form-dialog :deep(.el-form-item__label) { line-height: 1.25; }
@media (max-height: 800px) {
  .form-dialog :deep(.el-dialog__body) { padding: 12px 24px 2px; }
  .form-dialog :deep(.el-form-item) { margin-bottom: 10px; }
}
@media (max-height: 740px) {
  .form-dialog :deep(.el-dialog__body) { padding: 10px 24px 0; }
  .form-dialog :deep(.el-dialog__footer) { padding: 8px 16px 12px; }
  .form-dialog :deep(.el-form-item) { margin-bottom: 8px; }
}

.detail-dialog :deep(.el-dialog__body) {
  padding: 24px 32px 12px;
}

:deep(.el-descriptions__label) {
  font-weight: 600;
  width: 120px;
}

:deep(.el-table th) {
  font-weight: 600;
}

:deep(.el-table--striped .el-table__body tr.el-table__row--striped td) {
  background: #fafafa;
}

:deep(.el-table__row:hover) {
  background: #f5f7fa !important;
}

/* 折旧日历对话框样式 */
.depr-calendar-dialog :deep(.el-dialog__header) {
  padding: 12px 20px;
  margin-right: 0;
}

.depr-dialog-header {
  display: flex;
  align-items: center;
  gap: 6px;
}

.depr-dialog-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2329;
}

.depr-help-icon {
  font-size: 16px;
  color: #909399;
  cursor: pointer;
  transition: color 0.15s;
}

.depr-help-icon:hover {
  color: #409eff;
}

/* 折旧规则提示框 */
.depr-rules h4 {
  margin: 0 0 8px 0;
  font-size: 14px;
  color: #1f2329;
}

.depr-rules p {
  margin: 6px 0;
  font-size: 12px;
  color: #606266;
  line-height: 1.6;
}

.depr-rules-table {
  width: 100%;
  border-collapse: collapse;
  margin: 6px 0;
  font-size: 12px;
}

.depr-rules-table th,
.depr-rules-table td {
  border: 1px solid var(--table-grid-color);
  padding: 4px 8px;
  text-align: center;
}

.depr-rules-table th {
  background: #f5f7fa;
  color: #303133;
  font-weight: 600;
}

.depr-rules-table td {
  color: #606266;
}

.depr-rules-note {
  color: #909399;
}

.depr-calendar-dialog :deep(.el-dialog__body) {
  padding: 12px 20px 12px;
}

.depr-calendar-dialog :deep(.el-dialog__footer) {
  padding: 8px 20px 12px;
}

.depr-calendar-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.depr-equip-name {
  font-size: 15px;
  font-weight: 600;
  color: #1f2329;
}

/* 概览条 */
.depr-overview {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}

.depr-overview-item {
  flex: 1;
  background: #f7f9fc;
  border: 1px solid #eef1f6;
  border-radius: 6px;
  padding: 6px 10px;
  text-align: center;
}

.depr-overview-num {
  font-size: 16px;
  font-weight: 700;
  color: #303133;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.depr-overview-num.assigned { color: #67c23a; }
.depr-overview-num.unassigned { color: #e6a23c; }
.depr-overview-num.money { color: #409eff; font-size: 14px; }

.depr-overview-label {
  font-size: 11px;
  color: #909399;
  margin-top: 2px;
}

/* 图例 */
.depr-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin-bottom: 8px;
  padding: 5px 12px;
  background: #fafbfc;
  border: 1px solid #eef1f6;
  border-radius: 6px;
}

.depr-legend-item {
  display: inline-flex;
  align-items: center;
  font-size: 12px;
  color: #606266;
}

.depr-legend-dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  margin-right: 5px;
}

.depr-legend-dot-none {
  background: #fff;
  border: 1.5px dashed #c0c4cc;
}

.depr-legend-days {
  color: #909399;
  font-size: 11px;
  margin-left: 4px;
}

/* 日历网格 */
.depr-calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
  margin-bottom: 10px;
}

.depr-weekday {
  text-align: center;
  font-weight: 600;
  padding: 4px;
  background: #f5f7fa;
  border-radius: 5px;
  font-size: 12px;
  color: #606266;
}

.depr-weekday.weekend-head {
  color: #f56c6c;
  background: #fef0f0;
}

.depr-day {
  min-height: 48px;
  border: 1px solid #e8ecf2;
  border-radius: 6px;
  padding: 3px;
  background: #fff;
  transition: all 0.18s ease;
}

.depr-day.empty {
  background: transparent;
  border-color: transparent;
}

.depr-day.weekend {
  background: #fafafa;
}

.depr-day.today {
  border: 1.5px solid #409eff;
  box-shadow: 0 0 0 2px rgba(64, 158, 255, 0.12);
}

.day-inner {
  height: 100%;
  padding: 1px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.day-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.day-num {
  font-weight: 600;
  font-size: 12px;
  color: #303133;
}

.today-badge {
  font-size: 9px;
  color: #409eff;
  background: #ecf5ff;
  border-radius: 3px;
  padding: 0 4px;
}

.day-proj {
  display: block;
  margin-top: auto;
  font-size: 10px;
  line-height: 1.3;
  padding: 1px 4px;
  border-radius: 4px;
  border: 1px solid transparent;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: center;
}

.day-proj.proj-unassigned {
  color: #c0c4cc;
  border: 1px dashed #dcdfe6;
  background: #fafafa;
}

/* 底部：归属统计 + 折旧计算 左右并排 */
.depr-bottom {
  display: flex;
  gap: 10px;
  align-items: stretch;
}

.depr-summary {
  flex: 1.1;
  min-width: 0;
  padding: 10px 12px;
  background: #f7f9fc;
  border: 1px solid #eef1f6;
  border-radius: 6px;
}

.depr-summary h4,
.depr-formula h4 {
  margin: 0 0 8px 0;
  color: #303133;
  font-size: 13px;
}

.depr-total {
  margin-top: 8px;
  text-align: right;
  font-size: 13px;
  color: #303133;
}

.depr-money {
  white-space: nowrap;
  color: #409eff;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.depr-empty {
  padding: 16px;
}

.depr-formula {
  flex: 1;
  min-width: 0;
  padding: 10px 12px;
  background: #f0f7ff;
  border-radius: 6px;
  border: 1px solid #d0e4ff;
}

.depr-formula :deep(.el-descriptions) {
  width: 100%;
}

.formula-text {
  font-size: 12px;
  color: #606266;
  font-family: 'JetBrains Mono', 'Courier New', monospace;
  font-weight: 600;
}

/* 详情对话框内的折旧日历样式 */
.detail-calendar-section {
  margin-top: 24px;
  padding-top: 20px;
  border-top: 1px solid #ebeef5;
}

.detail-cal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

.detail-cal-title {
  font-size: 15px;
  font-weight: 600;
  color: #2c3e50;
}

.detail-cal-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
  margin-bottom: 16px;
}

.detail-cal-weekday {
  text-align: center;
  font-weight: 600;
  padding: 6px;
  background: #f5f7fa;
  border-radius: 4px;
  font-size: 12px;
}

.detail-cal-day {
  min-height: 52px;
  border: 1px solid #ebeef5;
  border-radius: 4px;
  padding: 3px;
  background: #fff;
}

.detail-cal-day.empty {
  background: #fafafa;
  border-color: transparent;
}

.detail-cal-day.weekend {
  background: #fef0f0;
}

.detail-day-inner {
  padding: 2px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
}

.detail-day-num {
  font-weight: 600;
  font-size: 12px;
  color: #303133;
}

.detail-day-proj {
  font-size: 10px;
  color: #909399;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
  text-align: center;
}

.detail-cal-summary {
  padding: 12px;
  background: #f5f7fa;
  border-radius: 8px;
}

.detail-cal-summary h4 {
  margin: 0 0 8px 0;
  color: #303133;
  font-size: 14px;
}

.detail-cal-total {
  margin-top: 8px;
  text-align: right;
  color: #e74c3c;
  font-size: 13px;
}
</style>
