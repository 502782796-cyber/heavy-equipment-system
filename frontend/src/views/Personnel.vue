<template>
  <div class="personnel-archive">
    <el-card>
      <!-- 搜索栏 -->
      <!-- 筛选工具栏：与设备档案同模式；筛选框弹性等分均分整行；标签与控件同行不换行 -->
      <div class="pa-toolbar">
        <div class="pa-filters">
          <div class="pa-filter pa-filter-keyword">
            <span class="pa-filter-label">{{ $t('关键词') }}</span>
            <el-input v-model="searchForm.keyword" :placeholder="$t('姓名/工号/手机/身份证/备注')" clearable style="width: 100%" @keyup.enter="handleSearch" />
          </div>
          <div class="pa-filter">
            <span class="pa-filter-label">{{ $t('部门') }}</span>
            <el-select v-model="searchForm.department" :placeholder="$t('全部')" clearable filterable style="width: 100%">
              <el-option v-for="d in departmentOptions" :key="d.value" :label="d.label" :value="d.value" />
            </el-select>
          </div>
          <div class="pa-filter">
            <span class="pa-filter-label">{{ $t('岗位') }}</span>
            <el-select v-model="searchForm.position" :placeholder="$t('全部')" clearable filterable style="width: 100%">
              <el-option v-for="p in positionOptions" :key="p.value" :label="p.label" :value="p.value" />
            </el-select>
          </div>
          <div class="pa-filter">
            <span class="pa-filter-label">{{ $t('区域') }}</span>
            <el-select v-model="searchForm.region" :placeholder="$t('全部')" clearable style="width: 100%">
              <el-option :label="$t('办公室')" value="办公室" />
              <el-option :label="$t('项目')" value="项目" />
            </el-select>
          </div>
          <div class="pa-filter">
            <span class="pa-filter-label">{{ $t('国籍') }}</span>
            <el-select v-model="searchForm.nationality" :placeholder="$t('全部')" clearable style="width: 100%">
              <el-option :label="$t('中国')" value="中国" />
              <el-option :label="$t('印尼')" value="印尼" />
              <el-option :label="$t('华人')" value="华人" />
            </el-select>
          </div>
          <div class="pa-filter">
            <span class="pa-filter-label">{{ $t('费用状态') }}</span>
            <el-select v-model="searchForm.costStatus" :placeholder="$t('全部')" clearable style="width: 100%">
              <el-option :label="$t('正常')" value="normal" />
              <el-option :label="$t('预警')" value="warning" />
              <el-option :label="$t('超限')" value="over" />
            </el-select>
          </div>
        </div>
        <div class="pa-actions">
          <el-button type="primary" @click="handleSearch"><el-icon><Search /></el-icon>{{ $t('搜索') }}</el-button>
          <el-button @click="resetSearch">{{ $t('重置') }}</el-button>
        </div>
        <el-button type="success" class="pa-add" @click="handleAdd"><el-icon><Plus /></el-icon>{{ $t('新增人员') }}</el-button>
      </div>

      <!-- 表格 -->
      <AdaptiveTable border :data="paginatedPersonnelList" v-loading="loading" stripe show-overflow-tooltip class="compact-table" style="width: 100%" :default-sort="{ prop: 'created_at', order: 'descending' }">
        <el-table-column prop="employee_id" :label="$t('工号')" :width="cw.employee_id" fixed />
        <el-table-column prop="name" :label="$t('姓名')" :width="cw.name" fixed />
        <el-table-column prop="gender" :label="$t('性别')" :min-width="cw.gender" />
        <el-table-column prop="nationality" :label="$t('国籍')" :min-width="cw.nationality" />
        <el-table-column prop="phone" :label="$t('手机号')" :min-width="cw.phone" />
        <el-table-column prop="department" :label="$t('部门')" :min-width="cw.department" :formatter="dictCell" />
        <el-table-column prop="position" :label="$t('岗位')" :min-width="cw.position" :formatter="dictCell" />
        <el-table-column prop="position_sequence" :label="$t('岗位序列')" :min-width="cw.sequence" />
        <el-table-column prop="rank_level" :label="$t('职级')" :min-width="cw.rank" />
        <el-table-column prop="region" :label="$t('区域')" :min-width="cw.region" />
        <el-table-column prop="project_name" :label="$t('所属项目')" :min-width="cw.project" />
        <el-table-column prop="cost_status" :label="$t('费用状态')" :min-width="cw.cost" align="center">
          <template #header>
            {{ $t('费用状态') }}<HelpTip :content="$t('正常：年度已用低于阈值80%；预警：阈值的80%-100%；超限：超过阈值；未设置阈值按0计算')" />
          </template>
          <template #default="{ row }">
            <el-tag :type="costStatusMeta(row.cost_status).type" size="small" effect="plain">{{ $t(costStatusMeta(row.cost_status).label) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('账号状态')" :width="cw.account" align="center" fixed="right" :show-overflow-tooltip="false">
          <template #default="{ row }">
            <el-switch
              v-model="row.account_enabled"
              size="small"
              :active-value="1"
              :inactive-value="0"
              @change="(val) => handleAccountToggle(row, val)"
              :loading="row._accountLoading"
              :active-text="$t('已开通')"
              :inactive-text="$t('未开通')"
            />
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" :width="cw.ops" align="center" fixed="right" :show-overflow-tooltip="false">
          <template #default="{ row }">
            <el-button link size="small" type="primary" @click="handleEdit(row)">{{ $t('编辑') }}</el-button>
            <el-tooltip :disabled="row.account_enabled === 1" :content="$t('账号开通后该人员登录才能看到已配置的菜单')" placement="top">
              <el-button link size="small" type="warning" @click="handlePermission(row)">{{ $t('权限') }}</el-button>
            </el-tooltip>
            <el-button v-if="row.status === 1" link size="small" type="danger" @click="handleResign(row)">{{ $t('离职') }}</el-button>
            <el-tag v-else size="small" type="info">{{ $t('已离职') }}</el-tag>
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
          :total="personnelList.length"
          @size-change="handleSizeChange"
          background
        />
      </div>
    </el-card>

    <!-- 新增/编辑对话框：1000px 宽，分区卡片上下排布，每排 4 字段，小尺寸控件压低高度 -->
    <el-dialog
      v-model="showDialog"
      :title="editMode ? $t('编辑人员档案') : $t('新增人员档案')"
      width="1000px"
      top="4vh"
      class="pn-dialog"
      :close-on-click-modal="false"
    >
      <el-form :model="form" :rules="rules" ref="formRef" label-width="100px" size="small" class="pn-form">
        <!-- 员工基础信息 -->
        <section class="pn-sec">
          <div class="pn-sec-head">{{ $t('📋 员工基础信息') }}</div>
          <el-row :gutter="14">
            <el-col :span="6">
              <el-form-item :label="$t('员工工号')" prop="employee_id">
                <el-input v-model="form.employee_id" :disabled="editMode" :placeholder="$t('唯一标识')" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('姓名')" prop="name">
                <el-input v-model="form.name" :placeholder="$t('姓名')" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('性别')" prop="gender">
                <el-select v-model="form.gender" style="width: 100%">
                  <el-option :label="$t('男')" value="男" />
                  <el-option :label="$t('女')" value="女" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('出生日期')">
                <el-date-picker v-model="form.birth_date" type="date" :placeholder="$t('选择日期')" style="width: 100%" format="YYYY-MM-DD" value-format="YYYY-MM-DD" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('国籍')">
                <el-select v-model="form.nationality" style="width: 100%">
                  <el-option :label="$t('中国')" value="中国" />
                  <el-option :label="$t('印尼')" value="印尼" />
                  <el-option :label="$t('华人')" value="华人" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('身份证号')">
                <el-input v-model="form.id_card" :placeholder="$t('可选')" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('手机号')">
                <el-input v-model="form.phone" :placeholder="$t('手机号')" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('邮箱')">
                <el-input v-model="form.email" :placeholder="$t('邮箱')" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('入职日期')">
                <el-date-picker v-model="form.hire_date" type="date" :placeholder="$t('选择日期')" style="width: 100%" format="YYYY-MM-DD" value-format="YYYY-MM-DD" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('WA/Wechat')">
                <el-input v-model="form.wa_wechat" :placeholder="$t('WA/Wechat')" />
              </el-form-item>
            </el-col>
          </el-row>
        </section>

        <!-- 组织与上级 -->
        <section class="pn-sec">
          <div class="pn-sec-head">{{ $t('🏢 组织与上级') }}</div>
          <el-row :gutter="14">
            <el-col :span="6">
              <el-form-item :label="$t('所属部门')">
                <el-select v-model="form.department" style="width: 100%" clearable filterable :placeholder="$t('请选择所属部门')">
                  <el-option v-for="d in departmentOptions" :key="d.value" :label="d.label" :value="d.value" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('岗位')">
                <el-select v-model="form.position" style="width: 100%" clearable filterable :placeholder="$t('请选择岗位')">
                  <el-option v-for="p in positionOptions" :key="p.value" :label="p.label" :value="p.value" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('岗位序列')">
                <el-select v-model="form.position_sequence" style="width: 100%" clearable :placeholder="$t('请选择岗位序列')" @change="handleSequenceChange">
                  <el-option v-for="s in sequenceOptions" :key="s.value" :label="$t(s.label)" :value="s.value" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('职级')">
                <el-select v-model="form.rank_level" style="width: 100%" clearable :disabled="rankOptions.length === 0" :placeholder="rankOptions.length ? $t('请选择职级') : $t('请先选择岗位序列')">
                  <el-option v-for="r in rankOptions" :key="r" :label="r" :value="r" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('直接上级')">
                <el-select v-model="form.supervisor_id" :placeholder="$t('选择上级')" style="width: 100%" clearable filterable>
                  <el-option v-for="p in activePersonnel" :key="p.id" :label="`${p.name} (${p.employee_id})`" :value="p.id" :disabled="p.id === editingId" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('区域')">
                <el-select v-model="form.region" :placeholder="$t('请选择')" style="width: 100%" clearable @change="handleRegionChange">
                  <el-option :label="$t('办公室')" value="办公室" />
                  <el-option :label="$t('项目')" value="项目" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="6" v-if="form.region === '项目'">
              <el-form-item :label="$t('所属项目')">
                <el-select v-model="form.project_id" :placeholder="$t('请选择项目')" style="width: 100%" clearable filterable>
                  <el-option :label="$t('无')" :value="null" />
                  <el-option v-for="proj in subProjects" :key="proj.id" :label="proj.project_name" :value="proj.id" />
                </el-select>
              </el-form-item>
            </el-col>
          </el-row>
        </section>

        <!-- 薪资福利 -->
        <section class="pn-sec">
          <div class="pn-sec-head">{{ $t('💰 薪资福利 (Rp)') }}</div>
          <el-row :gutter="14">
            <el-col :span="6">
              <el-form-item :label="$t('基本工资')">
                <el-input v-model="form.basic_salary" inputmode="decimal" style="width: 100%" placeholder="0.00" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('伙食费')">
                <el-input v-model="form.meal_allowance" inputmode="decimal" style="width: 100%" placeholder="0.00" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('社保')">
                <el-input v-model="form.social_insurance" inputmode="decimal" style="width: 100%" placeholder="0.00" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('公积金')">
                <el-input v-model="form.housing_fund" inputmode="decimal" style="width: 100%" placeholder="0.00" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('其他福利')">
                <el-input v-model="form.other_benefits" inputmode="decimal" style="width: 100%" placeholder="0.00" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('福利假')">
                <div class="welfare-quota-boxes">
                  <el-input-number v-model="editWelfareUsed" :precision="1" :min="0" :max="365" :controls="false" style="flex: 1" placeholder="0" />
                  <span class="wq-slash">/</span>
                  <el-input-number v-model="form.welfare_leave_quota" :precision="1" :min="0" :max="365" :controls="false" style="flex: 1" placeholder="0" />
                </div>
              </el-form-item>
            </el-col>
          </el-row>
        </section>

        <!-- 其他信息 -->
        <section class="pn-sec">
          <div class="pn-sec-head">{{ $t('🏦 其他信息') }}</div>
          <el-row :gutter="14">
            <el-col :span="6">
              <el-form-item :label="$t('银行卡号')">
                <el-input v-model="form.bank_card" :placeholder="$t('银行卡号')" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('开户行')">
                <el-input v-model="form.bank_name" :placeholder="$t('开户行名称')" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('离职日期')">
                <el-date-picker v-model="form.resignation_date" type="date" :placeholder="$t('选择日期')" style="width: 100%" format="YYYY-MM-DD" value-format="YYYY-MM-DD" />
              </el-form-item>
            </el-col>
            <el-col :span="6" v-if="editingId">
              <el-form-item :label="$t('费用归属')">
                <el-button @click="openCostCalendarForEdit" style="width: 100%">{{ $t('📅 查看费用日历') }}</el-button>
              </el-form-item>
            </el-col>
          </el-row>
        </section>

        <!-- 年度费用：阈值 + 实时已用（费用报销归档联动） -->
        <section class="pn-sec">
          <div class="pn-sec-head">{{ $t('💼 年度费用 (Rp)') }}</div>
          <el-row :gutter="14">
            <el-col :span="6">
              <el-form-item :label="$t('年度费用阈值')">
                <el-input v-model="form.annual_cost_threshold" inputmode="decimal" style="width: 100%" placeholder="0.00" />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('当前已使用')">
                <el-input :model-value="Number(editCostUsed || 0).toLocaleString()" disabled />
              </el-form-item>
            </el-col>
            <el-col :span="6">
              <el-form-item :label="$t('使用进度')">
                <el-progress :percentage="Math.min(editCostPercent, 100)" :status="editCostOver ? 'exception' : undefined" :stroke-width="8" style="width: 100%; margin-top: 6px" />
              </el-form-item>
            </el-col>
            <el-col :span="6" v-if="editingId">
              <el-form-item :label="$t('费用明细')">
                <el-button @click="openCostDialog({ id: editingId, name: form.name })" style="width: 100%">{{ $t('💼 查看费用明细') }}</el-button>
              </el-form-item>
            </el-col>
          </el-row>
        </section>

        <!-- 附件与备注 -->
        <section class="pn-sec">
          <div class="pn-sec-head">{{ $t('📎 附件与备注') }}</div>
          <el-form-item :label="$t('附件')" class="pn-att-item">
            <AttachmentManager v-model="form.attachments" />
          </el-form-item>
          <el-form-item :label="$t('备注')">
            <el-input v-model="form.remarks" type="textarea" :rows="2" resize="none" :placeholder="$t('可选')" />
          </el-form-item>
        </section>
      </el-form>
      <template #footer>
        <el-button @click="showDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="handleSubmit" :loading="submitting">{{ $t('确定') }}</el-button>
      </template>
    </el-dialog>

    <!-- 年度费用明细弹窗：机票次数/金额 + 酒店住宿 + 劳保费，实时汇总费用报销归档 -->
    <el-dialog v-model="showCostDialog" :title="$t('费用明细') + (costPerson ? ' - ' + costPerson.name : '')" width="900px" top="6vh" class="pn-dialog">
      <div v-loading="costLoading" class="pc-body">
        <div class="pc-toolbar">
          <span>{{ $t('年份') }}</span>
          <el-select v-model="costYear" size="small" style="width: 100px" @change="loadCostSummary">
            <el-option v-for="y in costYearOptions" :key="y" :label="String(y)" :value="y" />
          </el-select>
          <span v-if="costSummary" class="pc-threshold">
            {{ $t('年度费用阈值') }}: <strong>Rp {{ Number(costSummary.threshold || 0).toLocaleString() }}</strong>
          </span>
        </div>
        <div class="pc-cards">
          <div class="pc-card pc-flight">
            <div class="pc-card-label">{{ $t('机票次数') }}</div>
            <div class="pc-card-value">{{ costSummary?.flight_count ?? 0 }}<span class="pc-unit">{{ $t('次') }}</span></div>
          </div>
          <div class="pc-card pc-flight-amt">
            <div class="pc-card-label">{{ $t('机票金额') }}</div>
            <div class="pc-card-value">Rp {{ fmtCost(costSummary?.flight_amount) }}</div>
          </div>
          <div class="pc-card pc-hotel">
            <div class="pc-card-label">{{ $t('酒店住宿') }}</div>
            <div class="pc-card-value">Rp {{ fmtCost(costSummary?.hotel_amount) }}</div>
          </div>
          <div class="pc-card pc-labor">
            <div class="pc-card-label">{{ $t('劳保费') }}</div>
            <div class="pc-card-value">Rp {{ fmtCost(costSummary?.labor_amount) }}</div>
          </div>
        </div>
        <div class="pc-used">
          <div class="pc-used-head">
            <span>{{ $t('当前已使用') }}: <strong :class="{ 'pc-over': costOver }">Rp {{ fmtCost(costSummary?.total_used) }}</strong></span>
            <span v-if="costSummary?.threshold != null" class="pc-percent" :class="{ 'pc-over': costOver }">{{ costPercent }}%</span>
          </div>
          <el-progress v-if="costSummary?.threshold != null" :percentage="Math.min(costPercent, 100)" :status="costOver ? 'exception' : undefined" :stroke-width="8" :show-text="false" />
        </div>
        <AdaptiveTable stripe :data="costSummary?.records || []" border size="small" max-height="300" class="pc-table">
          <el-table-column prop="cost_date" :label="$t('日期')" width="100" />
          <el-table-column :label="$t('类型')" width="100">
            <template #default="{ row }">{{ $t(row.expense_type) }}</template>
          </el-table-column>
          <el-table-column :label="$t('金额')" width="140" align="right">
            <template #default="{ row }">Rp {{ Number(row.amount || 0).toLocaleString() }}</template>
          </el-table-column>
          <el-table-column prop="description" :label="$t('说明')" min-width="180" show-overflow-tooltip />
          <el-table-column prop="created_by" :label="$t('来源')" min-width="140" show-overflow-tooltip />
          <template #empty>{{ $t('暂无数据') }}</template>
        </AdaptiveTable>
      </div>
      <template #footer>
        <el-button @click="showCostDialog = false">{{ $t('关闭') }}</el-button>
      </template>
    </el-dialog>

    <!-- 菜单权限配置对话框 -->
    <el-dialog v-model="showPermDialog" :title="$t('菜单权限配置')" width="480px" :close-on-click-modal="false">
      <div v-if="permPersonnel" class="perm-dialog-body" v-loading="permLoading">
        <div class="perm-person-info">
          <el-avatar :size="36" class="perm-avatar">{{ permPersonnel.name?.charAt(0) }}</el-avatar>
          <div class="perm-person-text">
            <div class="perm-person-name">{{ permPersonnel.name }}（{{ permPersonnel.employee_id }}）</div>
            <div class="perm-person-account">
              <el-tag :type="permPersonnel.account_enabled === 1 ? 'success' : 'info'" size="small">
                {{ permPersonnel.account_enabled === 1 ? $t('账号已开通') : $t('账号未开通') }}
              </el-tag>
            </div>
          </div>
        </div>

        <el-alert
          v-if="permPersonnel.account_enabled !== 1"
          type="info"
          :closable="false"
          show-icon
          :title="$t('该人员账号尚未开通，开通后登录即可看到下方勾选的菜单功能')"
          style="margin-bottom: 12px"
        />

        <div class="perm-toolbar">
          <span class="perm-label">{{ $t('可见菜单（登录后左侧菜单显示）') }}</span>
          <div>
            <el-button link type="primary" size="small" @click="selectAllPerms">{{ $t('全选') }}</el-button>
            <el-button link size="small" @click="clearAllPerms">{{ $t('清空') }}</el-button>
          </div>
        </div>

        <el-checkbox-group v-model="permChecked" class="perm-grid">
          <el-checkbox v-for="item in permMenuItems" :key="item.path" :value="item.path" class="perm-item">
            <el-icon class="perm-icon"><component :is="item.icon" /></el-icon>
            <template v-if="item.group && MENU_GROUPS[item.group]">{{ $t(MENU_GROUPS[item.group].label) }} / </template>{{ $t(item.label) }}
          </el-checkbox>
        </el-checkbox-group>

        <div class="perm-tip">
          <el-icon><InfoFilled /></el-icon>
          {{ $t('已选 {a} / {b} 项；保存后该人员刷新页面或重新登录即生效', { a: permCheckedCount, b: permMenuItems.length }) }}
        </div>
      </div>
      <template #footer>
        <el-button @click="showPermDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="handlePermSubmit" :loading="permSubmitting">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 费用归属日历对话框 -->
    <el-dialog v-model="showCostCalendar" width="960px" class="cost-calendar-dialog" top="4vh">
      <template #header>
        <div class="cost-dialog-header">
          <span class="cost-dialog-title">{{ $t('📅 人员费用归属日历') }}</span>
          <el-popover placement="bottom-start" :width="430" trigger="hover">
            <template #reference>
              <el-icon class="cost-help-icon"><QuestionFilled /></el-icon>
            </template>
            <div class="cost-rules">
              <h4>{{ $t('费用归属规则') }}</h4>
              <p><b>{{ $t('1. 月度总费用') }}</b> {{ $t('= 基本工资 + 伙食费 + 社保 + 公积金 + 其他福利') }}</p>
              <p><b>{{ $t('2. 日均费用') }}</b> {{ $t('= 月度总费用 ÷ 当月天数') }}</p>
              <p><b>{{ $t('3. 项目归属金额') }}</b> {{ $t('= 日均费用 × 该项目归属天数') }}</p>
              <p class="cost-rules-note">{{ $t('在日历上为每天指定归属项目（未指定默认计入平台支出），系统按天数比例将该人员的月度费用分摊到各项目，生成人员工资支出记录。') }}</p>
            </div>
          </el-popover>
        </div>
      </template>
      <div v-if="costCalendarPersonnel">
        <div class="cost-calendar-header">
          <span class="cost-person-name">{{ costCalendarPersonnel.name }}（{{ costCalendarPersonnel.employee_id }}）</span>
          <el-date-picker v-model="costCalendarMonth" type="month" :placeholder="$t('选择月份')" value-format="YYYY-MM" style="width: 150px" @change="loadCostCalendar" />
        </div>

        <!-- 概览条 -->
        <div class="cost-overview">
          <div class="cost-overview-item">
            <div class="cost-overview-num">{{ daysInSelectedMonth }}</div>
            <div class="cost-overview-label">{{ $t('本月天数') }}</div>
          </div>
          <div class="cost-overview-item">
            <div class="cost-overview-num assigned">{{ costAssignedDays }}</div>
            <div class="cost-overview-label">{{ $t('已分配') }}</div>
          </div>
          <div class="cost-overview-item">
            <div class="cost-overview-num unassigned">{{ costUnassignedDays }}</div>
            <div class="cost-overview-label">{{ $t('待分配') }}</div>
          </div>
          <div class="cost-overview-item">
            <div class="cost-overview-num money">Rp {{ formatMoney2(monthlyTotal) }}</div>
            <div class="cost-overview-label">{{ $t('月度总费用') }}</div>
          </div>
        </div>

        <!-- 项目图例 -->
        <div class="cost-legend" v-if="costLegend.length > 0">
          <span v-for="lp in costLegend" :key="lp.key" class="cost-legend-item">
            <span class="cost-legend-dot" :style="{ background: lp.color }"></span>
            {{ lp.name }}<span class="cost-legend-days">{{ $t('{n}天', { n: lp.days }) }}</span>
          </span>
          <span class="cost-legend-item" v-if="costUnassignedDays > 0">
            <span class="cost-legend-dot cost-legend-dot-none"></span>{{ $t('待分配') }}<span class="cost-legend-days">{{ $t('{n}天', { n: costUnassignedDays }) }}</span>
          </span>
        </div>

        <!-- 日历网格 -->
        <div class="cost-calendar-grid">
          <div class="cost-weekday" v-for="(day, i) in costWeekdays" :key="day" :class="{ 'weekend-head': i === 0 || i === 6 }">{{ day }}</div>
          <div class="cost-day" v-for="cell in costCalendarCells" :key="cell.date || cell.emptyKey" :class="{ 'empty': !cell.date, 'weekend': cell.isWeekend, 'today': cell.isToday }">
            <div v-if="cell.date" class="day-inner">
              <div class="day-top">
                <span class="day-num">{{ cell.day }}</span>
                <span v-if="cell.isToday" class="today-badge">{{ $t('今天') }}</span>
              </div>
              <span
                class="day-proj"
                :title="cell.projectName || $t('待分配')"
                :class="cell.projectName ? '' : 'proj-unassigned'"
                :style="cell.projectName ? { background: costProjectColor(cell.projectName) + '1a', color: costProjectColor(cell.projectName), borderColor: costProjectColor(cell.projectName) + '55' } : {}"
              >{{ cell.projectName || $t('待分配') }}</span>
            </div>
          </div>
        </div>

        <!-- 底部：归属统计 + 月度费用统计 左右并排 -->
        <div class="cost-bottom" v-if="costCalendarData.totalDays > 0">
          <div class="cost-summary">
            <h4>{{ $t('月度项目归属统计') }}</h4>
            <AdaptiveTable stripe :data="costCalendarData.daysPerProject" size="small" border style="width: 100%">
              <el-table-column prop="projectName" :label="$t('项目')" min-width="120">
                <template #default="{ row }">
                  <span class="cost-legend-dot" :style="{ background: costProjectColor(row.projectName), marginRight: '6px' }"></span>
                  {{ row.projectName }}
                </template>
              </el-table-column>
              <el-table-column prop="days" :label="$t('天数')" width="60" align="center" />
              <el-table-column :label="$t('金额')" width="130" align="right">
                <template #default="{ row }">
                  <span class="cost-money">Rp {{ formatMoney2(calcProjectAmount(row.days)) }}</span>
                </template>
              </el-table-column>
            </AdaptiveTable>
            <div class="cost-total-row">
              {{ $t('分摊合计：') }}<span class="cost-money">Rp {{ formatMoney2(monthlyTotal) }}</span>
            </div>
          </div>
          <div class="cost-detail-box" v-if="costPersonDetail">
            <h4>{{ $t('月度费用构成') }}</h4>
            <div class="cost-formula">{{ $t('月度总费用 = 基本工资 + 伙食费 + 社保 + 公积金 + 其他福利') }}</div>
            <div class="cost-detail-rows">
              <div class="cost-detail-row"><span>{{ $t('基本工资') }}</span><span class="cost-detail-val">Rp {{ formatMoney2(costPersonDetail.basic_salary || 0) }}</span></div>
              <div class="cost-detail-row"><span>{{ $t('伙食费') }}</span><span class="cost-detail-val">Rp {{ formatMoney2(costPersonDetail.meal_allowance || 0) }}</span></div>
              <div class="cost-detail-row"><span>{{ $t('社保') }}</span><span class="cost-detail-val">Rp {{ formatMoney2(costPersonDetail.social_insurance || 0) }}</span></div>
              <div class="cost-detail-row"><span>{{ $t('公积金') }}</span><span class="cost-detail-val">Rp {{ formatMoney2(costPersonDetail.housing_fund || 0) }}</span></div>
              <div class="cost-detail-row"><span>{{ $t('其他福利') }}</span><span class="cost-detail-val">Rp {{ formatMoney2(costPersonDetail.other_benefits || 0) }}</span></div>
            </div>
            <div class="cost-detail-total">{{ $t('月度总费用：') }}<span class="cost-money">Rp {{ formatMoney2(monthlyTotal) }}</span></div>
          </div>
        </div>
        <div class="cost-summary cost-empty" v-else>
          <el-empty :description="$t('当月暂无日历数据')" :image-size="80" />
        </div>
      </div>
      <template #footer>
        <el-button @click="showCostCalendar = false">{{ $t('关闭') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
const { t, locale } = useI18n()
// 三语列宽/控件宽：按当前语言取实测像素值，保证信息完整不截断
const W = (zh: number, en: number, id: number) => (locale.value === 'zh-CN' ? zh : locale.value === 'en' ? en : id)
// 列宽（min-width）单一来源：与设备档案一致，弹性列按比例均分整宽，项目列不再独大
const cw = computed(() => ({
  employee_id: W(80, 90, 90),
  name: W(80, 70, 70),
  gender: W(60, 70, 90),
  nationality: W(70, 90, 110),
  phone: W(110, 110, 105),
  department: W(100, 100, 100),
  position: W(90, 90, 90),
  sequence: W(90, 100, 90),
  rank: W(60, 60, 65),
  region: W(70, 70, 70),
  project: W(110, 120, 120),
  cost: W(100, 105, 105),
  account: W(135, 135, 135),
  ops: W(140, 185, 135)
}))
import { ref, reactive, computed, onMounted } from 'vue'
import dayjs from 'dayjs'
import { ElMessage, ElMessageBox } from 'element-plus'
import { personnelApi, projectApi, leaveApi, dictApi } from '../api'
import { QuestionFilled, InfoFilled } from '@element-plus/icons-vue'
import { MENU_ITEMS, MENU_GROUPS } from '../config/menus'
import { formatMoneyShort } from '../utils/money'
import { dictText } from '../utils/dictText'
import HelpTip from '../components/HelpTip.vue'
import AttachmentManager from '../components/AttachmentManager.vue'

// 表格直出字段的字典多语言格式化（部门、岗位等）
const dictCell = (_row: any, _col: any, value: any) => dictText(value)

// 费用状态标签口径（后端 list 接口实时计算 cost_status，未设阈值按 0 计算）
const costStatusMeta = (s: string) => {
  if (s === 'warning') return { type: 'warning' as const, label: '预警' }
  if (s === 'over') return { type: 'danger' as const, label: '超限' }
  return { type: 'success' as const, label: '正常' }
}

const loading = ref(false)
const submitting = ref(false)
const personnelList = ref([])
const activePersonnel = ref([])
const subProjects = ref([])
const showDialog = ref(false)
const editMode = ref(false)
const editingId = ref<number | null>(null)
const formRef = ref()

// 附件 JSON 字符串→数组（后端存 JSON，口径同设备/审批附件）
const parseAttachments = (v: any): any[] => {
  if (!v) return []
  try {
    const a = typeof v === 'string' ? JSON.parse(v) : v
    return Array.isArray(a) ? a : []
  } catch { return [] }
}
const currentPage = ref(1)
const pageSize = ref(20)

// 菜单权限配置相关
const showPermDialog = ref(false)
const permPersonnel = ref<any>(null)
const permChecked = ref<string[]>([])
// 权限配置只展示可见菜单（隐藏项如 /dashboard 不出现在列表，但已有权限会保留）
const permMenuItems = computed(() => MENU_ITEMS.filter(m => !m.hidden))
const permCheckedCount = computed(() => permChecked.value.filter(p => permMenuItems.value.some(m => m.path === p)).length)
const permLoading = ref(false)
const permSubmitting = ref(false)

// 费用归属日历相关
const showCostCalendar = ref(false)
const costCalendarPersonnel = ref<any>(null)
const costCalendarMonth = ref(dayjs().format('YYYY-MM'))
const costCalendarData = ref<any>({ days: [], daysPerProject: [], totalDays: 0 })
const costWeekdays = computed(() => [t('日'), t('一'), t('二'), t('三'), t('四'), t('五'), t('六')])
const costPersonDetail = ref<any>(null)

// 项目配色（与折旧日历一致）
const COST_PROJECT_COLORS = ['#409eff', '#67c23a', '#e6a23c', '#f56c6c', '#7262fd', '#3aa7d8', '#0d8a5a', '#c76097', '#8a6d3b', '#5b8ff9']
const costProjectColor = (name: string) => {
  if (!name) return '#c0c4cc'
  let sum = 0
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i)
  return COST_PROJECT_COLORS[sum % COST_PROJECT_COLORS.length]
}

const costTodayStr = (() => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})()

const formatMoney2 = (v: any) => formatMoneyShort(v)

// 概览与图例
const costAssignedDays = computed(() => costCalendarData.value.days?.length || 0)
const costUnassignedDays = computed(() => Math.max(daysInSelectedMonth.value - costAssignedDays.value, 0))
const costLegend = computed(() => {
  const map = new Map<string, { key: string; name: string; days: number; color: string }>()
  for (const d of costCalendarData.value.days || []) {
    const name = d.project_name || t('平台支出')
    const key = d.project_id == null ? 'null' : String(d.project_id)
    if (!map.has(key)) map.set(key, { key, name, days: 0, color: costProjectColor(name) })
    map.get(key)!.days++
  }
  return Array.from(map.values()).sort((a, b) => b.days - a.days)
})

const costCalendarCells = computed(() => {
  if (!costCalendarMonth.value) return []
  const [year, month] = costCalendarMonth.value.split('-').map(Number)
  const firstDay = new Date(year, month - 1, 1)
  const lastDate = new Date(year, month, 0)
  const daysInMonth = lastDate.getDate()
  const startWeekday = firstDay.getDay()
  const cells: any[] = []
  for (let i = 0; i < startWeekday; i++) {
    cells.push({ emptyKey: `c-${i}`, date: '', day: 0, isWeekend: false, projectName: '' })
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const dateObj = new Date(year, month - 1, day)
    const dayOfWeek = dateObj.getDay()
    const dayData = costCalendarData.value.days.find((d: any) => {
      const ld = d.log_date
      if (!ld) return false
      const ldStr = typeof ld === 'string' ? ld.substring(0, 10) : ld
      return ldStr === date
    })
    cells.push({ date, day, isWeekend: dayOfWeek === 0 || dayOfWeek === 6, isToday: date === costTodayStr, projectName: dayData ? (dayData.project_name || t('平台支出')) : null })
  }
  return cells
})

const monthlyTotal = computed(() => {
  if (!costPersonDetail.value) return 0
  const bs = Number(costPersonDetail.value.basic_salary) || 0
  const ma = Number(costPersonDetail.value.meal_allowance) || 0
  const si = Number(costPersonDetail.value.social_insurance) || 0
  const hf = Number(costPersonDetail.value.housing_fund) || 0
  const ob = Number(costPersonDetail.value.other_benefits) || 0
  return bs + ma + si + hf + ob
})

const daysInSelectedMonth = computed(() => {
  if (!costCalendarMonth.value) return 0
  const [year, month] = costCalendarMonth.value.split('-').map(Number)
  return new Date(year, month, 0).getDate()
})

function calcProjectAmount(projectDays) {
  const days = daysInSelectedMonth.value || costCalendarData.value.totalDays
  if (days === 0) return 0
  return Math.round((monthlyTotal.value / days) * projectDays * 100) / 100
}

async function loadCostCalendar() {
  if (!costCalendarPersonnel.value || !costCalendarMonth.value) return
  try {
    const res: any = await personnelApi.getCostCalendar(costCalendarPersonnel.value.id, costCalendarMonth.value)
    costCalendarData.value = res.data || { days: [], daysPerProject: [], totalDays: 0 }
    // 加载人员薪资详情
    const detailRes: any = await personnelApi.getDetail(costCalendarPersonnel.value.id)
    costPersonDetail.value = detailRes.data
  } catch (e) {
    console.error('加载费用日历失败:', e)
  }
}

function openCostCalendarForEdit() {
  if (editingId.value) {
    const person = personnelList.value.find((r: any) => r.id === editingId.value)
    if (person) {
      costCalendarPersonnel.value = { id: person.id, name: person.name, employee_id: person.employee_id }
      costPersonDetail.value = { ...person }
      costCalendarMonth.value = dayjs().format('YYYY-MM')
      showCostCalendar.value = true
      loadCostCalendar()
    } else {
      ElMessage.warning(t('找不到人员信息'))
    }
  }
}

// 年度费用明细弹窗：实时汇总费用报销归档（机票次数/金额、酒店住宿、劳保费）
const showCostDialog = ref(false)
const costLoading = ref(false)
const costPerson = ref<any>(null)
const costYear = ref(new Date().getFullYear())
const costYearOptions = computed(() => { const y = new Date().getFullYear(); return [y, y - 1, y - 2, y - 3] })
const costSummary = ref<any>(null)
const fmtCost = (v: any) => Number(v || 0).toLocaleString()
const costPercent = computed(() => {
  const thr = Number(costSummary.value?.threshold)
  if (!thr) return 0
  return Math.round(Number(costSummary.value?.total_used || 0) / thr * 100)
})
const costOver = computed(() => Number(costSummary.value?.total_used || 0) > Number(costSummary.value?.threshold || 0))
const loadCostSummary = async () => {
  if (!costPerson.value) return
  costLoading.value = true
  try {
    const res: any = await personnelApi.getCostSummary(costPerson.value.id, costYear.value)
    costSummary.value = res.data || null
  } catch (e) {
    costSummary.value = null
  } finally {
    costLoading.value = false
  }
}
const openCostDialog = (person: any) => {
  costPerson.value = person
  costYear.value = new Date().getFullYear()
  costSummary.value = null
  showCostDialog.value = true
  loadCostSummary()
}
// 编辑弹窗「当前已使用」：与费用明细同源（当年）
const editCostUsed = ref(0)
const editCostPercent = computed(() => {
  const thr = Number(form.annual_cost_threshold)
  if (!thr) return 0
  return Math.round(editCostUsed.value / thr * 100)
})
const editCostOver = computed(() => editCostUsed.value > Number(form.annual_cost_threshold || 0))
const loadEditCost = async (id: number) => {
  editCostUsed.value = 0
  try {
    const res: any = await personnelApi.getCostSummary(id, new Date().getFullYear())
    editCostUsed.value = Number(res.data?.total_used || 0)
  } catch (e) { /* ignore */ }
}

// 离职：确认后软离职，后端自动记录离职日期为当天
const handleResign = async (row: any) => {
  try {
    await ElMessageBox.confirm(
      t('确认为 {name} 办理离职？离职日期将自动记录为今天', { name: row.name }),
      t('离职确认'),
      { type: 'warning', confirmButtonText: t('确定'), cancelButtonText: t('取消') }
    )
  } catch { return }
  try {
    await personnelApi.delete(row.id)
    ElMessage.success(t('离职办理成功，离职日期已更新'))
    loadData()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('操作失败'))
  }
}

// 编辑弹窗「已用」框：有效已用（请假占用+人工调整），可直接修改
const editWelfareUsed = ref(0)
// 请假记录实际占用天数（不含人工调整），用于把框值换算回调整值
const editWelfareRecordsUsed = ref(0)

// 分页计算
const paginatedPersonnelList = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return personnelList.value.slice(start, start + pageSize.value)
})

const handleSizeChange = (size: number) => {
  pageSize.value = size
  currentPage.value = 1
}

const searchForm = reactive({
  keyword: '',
  department: '',
  position: '',
  region: null as string | null,
  nationality: '',
  costStatus: ''
})

const form = reactive<any>({
  employee_id: '',
  name: '',
  gender: '',
  birth_date: '',
  phone: '',
  email: '',
  id_card: '',
  hire_date: '',
  department: '',
  position: '',
  position_sequence: '',
  supervisor_id: null,
  rank_level: '',
  region: '',
  project_id: null,
  nationality: '中国',
  basic_salary: null,
  salary_standard: null,
  meal_allowance: null,
  social_insurance: null,
  housing_fund: null,
  other_benefits: null,
  welfare_leave_quota: 0,
  bank_card: '',
  bank_name: '',
  wa_wechat: '',
  annual_cost_threshold: '',
  resignation_date: '',
  remarks: '',
  attachments: [] as any[]
})

const rules = {
  employee_id: [{ required: true, message: t('请输入员工工号'), trigger: 'blur' }],
  name: [{ required: true, message: t('请输入姓名'), trigger: 'blur' }]
}

const loadData = async () => {
  loading.value = true
  try {
    const params: any = {}
    if (searchForm.keyword) params.keyword = searchForm.keyword
    if (searchForm.department) params.department = searchForm.department
    if (searchForm.position) params.position = searchForm.position
    if (searchForm.region) params.region = searchForm.region
    if (searchForm.nationality) params.nationality = searchForm.nationality
    if (searchForm.costStatus) params.cost_status = searchForm.costStatus

    const res: any = await personnelApi.getList(params)
    personnelList.value = res.data || []
    // 数据变少时避免停留在超出范围的空页
    const maxPage = Math.max(1, Math.ceil(personnelList.value.length / pageSize.value))
    if (currentPage.value > maxPage) currentPage.value = maxPage
  } finally {
    loading.value = false
  }
}

const handleSearch = () => {
  currentPage.value = 1
  loadData()
}

const loadActivePersonnel = async () => {
  try {
    const res: any = await personnelApi.getActive()
    activePersonnel.value = res.data || []
  } catch (e) {
    // ignore
  }
}

const resetForm = () => {
  Object.assign(form, {
    employee_id: '', name: '', gender: '', birth_date: '', phone: '',
    email: '', id_card: '', hire_date: '', department: '', position: '', position_sequence: '',
    supervisor_id: null, rank_level: '', region: '', project_id: null, nationality: '中国',
    basic_salary: null, salary_standard: null, meal_allowance: null,
    social_insurance: null, housing_fund: null, other_benefits: null,
    welfare_leave_quota: 0,
    bank_card: '', bank_name: '',
    wa_wechat: '', annual_cost_threshold: '', resignation_date: '',
    remarks: '', attachments: []
  })
}

const handleAdd = () => {
  editMode.value = false
  editingId.value = null
  editWelfareUsed.value = 0
  editWelfareRecordsUsed.value = 0
  editCostUsed.value = 0
  resetForm()
  showDialog.value = true
}

const handleEdit = async (row: any) => {
  editMode.value = true
  editingId.value = row.id
  editWelfareUsed.value = 0
  editWelfareRecordsUsed.value = 0
  await loadActivePersonnel()
  Object.assign(form, row)
  form.attachments = parseAttachments(row.attachments)
  form.remarks = row.remarks || ''
  form.wa_wechat = row.wa_wechat || ''
  form.annual_cost_threshold = row.annual_cost_threshold ?? ''
  form.resignation_date = row.resignation_date ? String(row.resignation_date).slice(0, 10) : ''
  loadEditCost(row.id)
  showDialog.value = true
  // 拉取福利假已用天数（失败静默降级显示0）
  leaveApi.getBalance(row.id)
    .then((r: any) => {
      const item = (r.data?.balances || []).find((b: any) => b.leave_type === '福利假')
      if (item) {
        editWelfareUsed.value = Number(item.used ?? 0)
        editWelfareRecordsUsed.value = Number(item.records_used ?? item.used ?? 0)
      }
    })
    .catch(() => { /* ignore */ })
}

const resetSearch = () => {
  Object.assign(searchForm, { keyword: '', department: '', position: '', region: null, nationality: '', costStatus: '' })
  handleSearch()
}

const handleSubmit = async () => {
  if (!formRef.value) return
  
  // 使用 Promise 风格验证，确保异常被捕获
  const valid = await formRef.value.validate().catch((err: any) => {
    console.error('表单验证异常:', err)
    return false
  })
  
  if (!valid) {
    ElMessage.warning(t('表单验证失败，请检查必填字段'))
    return
  }
  
  submitting.value = true
  try {
    // 清理数据：移除后端不需要的字段，并格式化日期
    const submitData = { ...form }
    delete submitData.id
    delete submitData.created_at
    delete submitData.updated_at
    delete submitData.supervisor_name
    delete submitData.project_name
    // 已废弃的假期字段（列表行残留），后端已不再处理，提交前清理
    delete submitData.leave_usage
    delete submitData.annual_leave_quota
    delete submitData.personal_leave_quota
    delete submitData.sick_leave_quota
    // 「已用」框值 → 人工调整值（有效已用 = 请假占用 + 调整）
    submitData.welfare_leave_used_adjust = Math.round(((Number(editWelfareUsed.value) || 0) - editWelfareRecordsUsed.value) * 10) / 10
    // 注意：status/resignation_date 需保留透传，后端编辑时靠它维持离职状态
    
    // 格式化日期字段为 YYYY-MM-DD（后端返回的是 ISO 格式如 1992-11-10T16:00:00.000Z）
    if (submitData.birth_date) {
      submitData.birth_date = dayjs(submitData.birth_date).format('YYYY-MM-DD')
    }
    if (submitData.hire_date) {
      submitData.hire_date = dayjs(submitData.hire_date).format('YYYY-MM-DD')
    }
    if (submitData.resignation_date) {
      submitData.resignation_date = dayjs(submitData.resignation_date).format('YYYY-MM-DD')
    }
    // 薪酬/阈值字段为纯文本框：提交统一转数值，空值/非法值落 null
    for (const k of ['basic_salary', 'meal_allowance', 'social_insurance', 'housing_fund', 'other_benefits', 'annual_cost_threshold']) {
      const v = submitData[k]
      submitData[k] = v === '' || v == null ? null : (Number.isFinite(Number(v)) ? Number(v) : null)
    }
    
    console.log('🔍 提交数据:', submitData)
    
    if (editMode.value && editingId.value) {
      const res = await personnelApi.update(editingId.value, submitData)
      console.log('✅ 更新响应:', res)
      ElMessage.success(t('更新成功'))
    } else {
      const res = await personnelApi.create(submitData)
      console.log('✅ 创建响应:', res)
      ElMessage.success(t('创建成功'))
    }
    
    showDialog.value = false
    loadData()
  } catch (e: any) {
    console.error('❌ 提交失败:', e)
    console.error('❌ 错误详情:', {
      message: e.message,
      response: e.response?.data,
      status: e.response?.status
    })
    
    // 显示详细错误信息
    const errorMsg = e.response?.data?.error || e.response?.data?.message || e.message || '操作失败'
    ElMessage.error(`提交失败: ${errorMsg}`)
  } finally {
    submitting.value = false
  }
}

const handleAccountToggle = async (row: any, val: number) => {
  row._accountLoading = true
  try {
    const enabled = val === 1
    const action = enabled ? t('开通') : t('关闭')
    await ElMessageBox.confirm(
      t('确定{action} {name} 的账号？{hint}', { action, name: row.name, hint: enabled ? t('开通后可以使用邮箱登录，初始密码为123456') : t('关闭后将无法登录') }),
      t('提示'),
      { type: 'warning' }
    )
    await personnelApi.toggleAccount(row.id, enabled)
    ElMessage.success(t('账号已{action}', { action }))
    row.account_enabled = val
    // 首次开通且未配置过菜单权限时，提醒并引导配置
    if (enabled) {
      try {
        const res: any = await personnelApi.getMenuPermissions(row.id)
        const perms = res.data?.menu_permissions || []
        if (perms.length === 0) {
          ElMessageBox.confirm(
            t('{name} 的账号已开通，但尚未配置菜单权限，登录后左侧菜单将为空。是否立即配置？', { name: row.name }),
            t('配置菜单权限'),
            { confirmButtonText: t('立即配置'), cancelButtonText: t('稍后'), type: 'warning' }
          ).then(() => handlePermission(row)).catch(() => {})
        }
      } catch {
        // 权限查询失败不阻断开通流程
      }
    }
  } catch (e: any) {
    // 恢复原状态
    row.account_enabled = val === 1 ? 0 : 1
    if (e !== 'cancel') {
      ElMessage.error(e.response?.data?.error || t('操作失败'))
    }
  } finally {
    row._accountLoading = false
  }
}

// 打开权限配置对话框
const handlePermission = async (row: any) => {
  permPersonnel.value = { ...row }
  permChecked.value = []
  showPermDialog.value = true
  permLoading.value = true
  try {
    const res: any = await personnelApi.getMenuPermissions(row.id)
    permChecked.value = res.data?.menu_permissions || []
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('获取菜单权限失败'))
    showPermDialog.value = false
  } finally {
    permLoading.value = false
  }
}

const selectAllPerms = () => {
  // 只全选可见菜单；保留已有的隐藏项权限（如 /dashboard）
  const hidden = permChecked.value.filter(p => !MENU_ITEMS.some(m => !m.hidden && m.path === p))
  permChecked.value = [...new Set([...hidden, ...permMenuItems.value.map(m => m.path)])]
}

const clearAllPerms = () => {
  permChecked.value = []
}

// 保存菜单权限
const handlePermSubmit = async () => {
  if (!permPersonnel.value) return
  if (permChecked.value.length === 0) {
    try {
      await ElMessageBox.confirm(t('未勾选任何菜单，该人员登录后将看不到任何功能。确定保存？'), t('提示'), { type: 'warning' })
    } catch {
      return
    }
  }
  permSubmitting.value = true
  try {
    const res: any = await personnelApi.saveMenuPermissions(permPersonnel.value.id, permChecked.value)
    ElMessage.success(t('权限配置已保存'))
    showPermDialog.value = false
    // 同步到列表行数据
    const row = personnelList.value.find((r: any) => r.id === permPersonnel.value.id)
    if (row) (row as any).menu_permissions = res.data?.menu_permissions || permChecked.value
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('保存权限失败'))
  } finally {
    permSubmitting.value = false
  }
}

const loadSubProjects = async () => {
  try {
    const res: any = await projectApi.getSubProjects()
    subProjects.value = res.data || []
  } catch (e) {
    console.error('加载子项目列表失败', e)
  }
}

const handleRegionChange = () => {
  if (form.region !== '项目') {
    form.project_id = null
  }
}

// 岗位/部门的可选项来自「系统管理 → 字典管理」，接口不可用时用内置选项兜底
const positionOptions = ref<{ value: string; label: string }[]>([
  { value: '管理岗', label: '管理岗' },
  { value: '技术岗', label: '技术岗' }
])
const departmentOptions = ref<{ value: string; label: string }[]>([
  { value: '工程部', label: '工程部' },
  { value: '技术部', label: '技术部' },
  { value: '安全部', label: '安全部' },
  { value: '财务部', label: '财务部' },
  { value: '人事部', label: '人事部' },
  { value: '行政部', label: '行政部' },
  { value: '总经办', label: '总经办' }
])

async function loadDictOptions() {
  try {
    const res: any = await dictApi.getOptions()
    const d = res.data || {}
    const pick = (list: any[]) => (list || []).map((i: any) => ({ value: i.value, label: t(i.label) }))
    if (d.position?.length) positionOptions.value = pick(d.position)
    if (d.department?.length) departmentOptions.value = pick(d.department)
  } catch (e) {
    console.error('加载字典选项失败:', e)
  }
}

// 岗位序列只有管理/技术两种，用于联动职级
const SEQUENCE_MANAGE = '管理序列'
const SEQUENCE_TECH = '技术序列'
const sequenceOptions = [
  { value: SEQUENCE_MANAGE, label: '管理序列' },
  { value: SEQUENCE_TECH, label: '技术序列' }
]

// 岗位序列→职级联动：管理序列 M1-7，技术序列 S1-7
const rankOptions = computed(() => {
  if (form.position_sequence === SEQUENCE_MANAGE) return ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7']
  if (form.position_sequence === SEQUENCE_TECH) return ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7']
  return []
})

const handleSequenceChange = () => {
  // 切换序列后清空旧职级，避免跨序列残留（如管理序列的 M 级留在技术序列上）
  form.rank_level = ''
}

onMounted(() => {
  loadDictOptions()
  loadData()
  loadSubProjects()
})
</script>

<style scoped>
.personnel-archive { padding: 0; }

/* 人员列表：紧凑行高 + 单元格内容不换行 */
.compact-table :deep(.el-table__cell) {
  padding: 4px 0;
}
.compact-table :deep(.cell) {
  white-space: nowrap;
  line-height: 22px;
}

/* 菜单权限配置对话框 */
.perm-dialog-body {
  padding: 4px 0;
}

.perm-person-info {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  background: #f7f9fc;
  border: 1px solid #eef1f6;
  border-radius: 8px;
  margin-bottom: 14px;
}

.perm-avatar {
  background: linear-gradient(135deg, #1677ff, #00d4ff);
  color: #fff;
  font-weight: 600;
  flex-shrink: 0;
}

.perm-person-text {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.perm-person-name {
  font-size: 14px;
  font-weight: 600;
  color: #1f2329;
}

.perm-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.perm-label {
  font-size: 13px;
  color: #606266;
  font-weight: 500;
}

.perm-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px 8px;
  padding: 8px 12px;
  border: 1px solid #e8ecf2;
  border-radius: 8px;
  max-height: 320px;
  overflow-y: auto;
}

.perm-item {
  margin-right: 0;
  height: 34px;
}

.perm-item :deep(.el-checkbox__label) {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
}

.perm-icon {
  font-size: 14px;
  color: #8ba3c7;
}

.perm-tip {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 10px;
  font-size: 12px;
  color: #909399;
}
/* 筛选工具栏：与设备档案一致的单行布局；筛选框弹性等分均分整行，不换行 */
.pa-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: nowrap; margin-bottom: 16px; }
.pa-filters { display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; flex: 1; min-width: 0; }
.pa-filter { display: flex; flex-direction: row; align-items: center; gap: 4px; flex: 1 1 0; min-width: 90px; }
.pa-filter-keyword { flex: 1.6 1 0; min-width: 140px; }
.pa-filter-label { font-size: 12px; color: #606266; line-height: 1; white-space: nowrap; }
.pa-actions { display: flex; gap: 8px; flex-shrink: 0; margin-left: 4px; }
.pa-add { flex-shrink: 0; }
/* 筛选控件内边距压缩，窄宽度下保留更多文字空间 */
.pa-filter :deep(.el-select__wrapper) { padding: 4px 8px; }
.pa-filter :deep(.el-input__wrapper) { padding: 4px 8px; }
/* 表头三语不换行 + 12px；单元格左右内边距压缩，配合按语言定宽保证零横向滚动 */
.compact-table :deep(th .cell) { white-space: nowrap; font-size: 12px; }
.compact-table :deep(.cell) { padding-left: 6px; padding-right: 6px; }
.compact-table :deep(.el-button + .el-button) { margin-left: 8px; }

.pagination-container {
  margin-top: 20px;
  display: flex;
  justify-content: flex-end;
}

/* 费用归属日历样式（与折旧日历一致） */
.cost-calendar-dialog :deep(.el-dialog__header) {
  padding: 12px 20px;
  margin-right: 0;
}

.cost-calendar-dialog :deep(.el-dialog__body) {
  padding: 12px 20px 12px;
}

.cost-calendar-dialog :deep(.el-dialog__footer) {
  padding: 8px 20px 12px;
}

.cost-dialog-header {
  display: flex;
  align-items: center;
  gap: 6px;
}

.cost-dialog-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2329;
}

.cost-help-icon {
  font-size: 16px;
  color: #909399;
  cursor: pointer;
  transition: color 0.15s;
}

.cost-help-icon:hover {
  color: #409eff;
}

/* 规则提示框 */
.cost-rules h4 {
  margin: 0 0 8px 0;
  font-size: 14px;
  color: #1f2329;
}

.cost-rules p {
  margin: 6px 0;
  font-size: 12px;
  color: #606266;
  line-height: 1.6;
}

.cost-rules-note {
  color: #909399;
}

.cost-calendar-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.cost-person-name {
  font-size: 15px;
  font-weight: 600;
  color: #1f2329;
}

/* 概览条 */
.cost-overview {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}

.cost-overview-item {
  flex: 1;
  background: #f7f9fc;
  border: 1px solid #eef1f6;
  border-radius: 6px;
  padding: 6px 10px;
  text-align: center;
}

.cost-overview-num {
  font-size: 16px;
  font-weight: 700;
  color: #303133;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.cost-overview-num.assigned { color: #67c23a; }
.cost-overview-num.unassigned { color: #e6a23c; }
.cost-overview-num.money { color: #409eff; font-size: 14px; }

.cost-overview-label {
  font-size: 11px;
  color: #909399;
  margin-top: 2px;
}

/* 图例 */
.cost-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin-bottom: 8px;
  padding: 5px 12px;
  background: #fafbfc;
  border: 1px solid #eef1f6;
  border-radius: 6px;
}

.cost-legend-item {
  display: inline-flex;
  align-items: center;
  font-size: 12px;
  color: #606266;
}

.cost-legend-dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  margin-right: 5px;
}

.cost-legend-dot-none {
  background: #fff;
  border: 1.5px dashed #c0c4cc;
}

.cost-legend-days {
  color: #909399;
  font-size: 11px;
  margin-left: 4px;
}

/* 日历网格 */
.cost-calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
  margin-bottom: 10px;
}

.cost-weekday {
  text-align: center;
  font-weight: 600;
  font-size: 12px;
  color: #606266;
  padding: 4px;
  background: #f5f7fa;
  border-radius: 5px;
}

.cost-weekday.weekend-head {
  color: #f56c6c;
  background: #fef0f0;
}

.cost-day {
  min-height: 48px;
  border: 1px solid #e8ecf2;
  border-radius: 6px;
  padding: 3px;
  font-size: 12px;
  background: #fff;
  transition: all 0.18s ease;
}

.cost-day.empty {
  background: transparent;
  border-color: transparent;
}

.cost-day.weekend {
  background: #fafafa;
}

.cost-day.today {
  border: 1.5px solid #409eff;
  box-shadow: 0 0 0 2px rgba(64, 158, 255, 0.12);
}

.cost-day .day-inner {
  display: flex;
  flex-direction: column;
  gap: 2px;
  height: 100%;
  padding: 1px;
}

.cost-day .day-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.cost-day .day-num {
  font-weight: 600;
  font-size: 12px;
  color: #303133;
}

.cost-day .today-badge {
  font-size: 9px;
  color: #409eff;
  background: #ecf5ff;
  border-radius: 3px;
  padding: 0 4px;
}

.cost-day .day-proj {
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

.cost-day .day-proj.proj-unassigned {
  color: #c0c4cc;
  border: 1px dashed #dcdfe6;
  background: #fafafa;
}

/* 底部：归属统计 + 费用构成 左右并排 */
.cost-bottom {
  display: flex;
  gap: 10px;
  align-items: stretch;
}

.cost-summary {
  flex: 1.1;
  min-width: 0;
  padding: 10px 12px;
  background: #f7f9fc;
  border: 1px solid #eef1f6;
  border-radius: 6px;
}

.cost-summary h4,
.cost-detail-box h4 {
  margin: 0 0 8px 0;
  color: #303133;
  font-size: 13px;
}

.cost-total-row {
  margin-top: 8px;
  text-align: right;
  font-size: 13px;
  color: #303133;
}

.cost-money {
  white-space: nowrap;
  color: #409eff;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.cost-empty {
  padding: 16px;
}

.cost-detail-box {
  flex: 1;
  min-width: 0;
  padding: 10px 12px;
  background: #f0f7ff;
  border: 1px solid #d0e4ff;
  border-radius: 6px;
}

.cost-formula {
  font-size: 12px;
  color: #606266;
  background: #fff;
  border: 1px dashed #c0c4cc;
  border-radius: 5px;
  padding: 5px 10px;
  margin-bottom: 8px;
}

.cost-detail-rows { border: 1px solid var(--table-grid-color); }
.cost-detail-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  text-align: center;
  font-size: 12px;
  color: #606266;
}
.cost-detail-row + .cost-detail-row { border-top: 1px solid var(--table-grid-color); }
.cost-detail-row:nth-child(even) { background: #fafafa; }
.cost-detail-row span { padding: 4px; line-height: 20px; }

.cost-detail-val {
  border-left: 1px solid var(--table-grid-color);
  color: #303133;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.cost-detail-total {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid #d0e4ff;
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  color: #303133;
  font-weight: 600;
}

/* 福利假 已用/共 双框展示（平齐，无说明文字） */
.welfare-quota-boxes {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}
.welfare-quota-boxes .wq-slash {
  font-size: 16px;
  color: #606266;
}
.welfare-quota-boxes :deep(.el-input-number) {
  width: auto;
}
.welfare-quota-boxes :deep(.el-input-number .el-input__inner) {
  text-align: center;
}

/* 人员编辑/查看弹窗：分区卡片 + 右栏，弹窗内滚动使用主题色细滚动条 */
.pn-dialog :deep(.el-dialog__body) {
  padding: 10px 16px;
  max-height: calc(92vh - 118px);
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #9FC4EE #EAF0F7;
}
.pn-dialog :deep(.el-dialog__body)::-webkit-scrollbar { width: 6px; }
.pn-dialog :deep(.el-dialog__body)::-webkit-scrollbar-thumb { background: #9FC4EE; border-radius: 3px; }
.pn-dialog :deep(.el-dialog__body)::-webkit-scrollbar-thumb:hover { background: #1677FF; }
.pn-dialog :deep(.el-dialog__body)::-webkit-scrollbar-track { background: #EAF0F7; }
.pn-form :deep(.el-form-item) { margin-bottom: 6px; }
.pn-form :deep(.el-form-item__label) { font-size: 12px; color: #5A6B85; }
.pn-sec {
  background: #F8FAFD;
  border: 1px solid #E2EAF4;
  border-radius: 10px;
  padding: 8px 12px 0;
}
.pn-sec + .pn-sec { margin-top: 8px; }
.pn-sec-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 700;
  color: #12294A;
}
.pn-sec-head::before {
  content: '';
  width: 4px;
  height: 14px;
  border-radius: 2px;
  background: linear-gradient(180deg, #1677FF, #00D4FF);
}
/* 附件区压缩标签占位，保证上传区与文件卡片宽度 */
.pn-att-item :deep(.el-form-item__label) { width: 46px !important; }
.pn-att-item :deep(.el-form-item__content) { margin-left: 46px !important; }
/* 全宽上传区：内容居中、压低高度，文件卡片自动换行铺满 */
.pn-att-item :deep(.el-upload-dragger) { padding: 8px 14px; }
.pn-att-item :deep(.att-drop) { justify-content: center; text-align: center; }

/* 年度费用明细弹窗：统计卡 + 使用进度 + 明细表（主题色细滚动条） */
.pc-body { display: flex; flex-direction: column; gap: 10px; }
.pc-toolbar { display: flex; align-items: center; gap: 10px; font-size: 12px; color: #5A6B85; }
.pc-threshold strong { color: #12294A; }
.pc-cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
.pc-card { border-radius: 10px; padding: 10px 12px; border: 1px solid #E2EAF4; background: #F8FAFD; }
.pc-card-label { font-size: 12px; color: #5A6B85; margin-bottom: 4px; }
.pc-card-value { font-size: 16px; font-weight: 700; color: #12294A; }
.pc-unit { font-size: 12px; font-weight: 400; color: #5A6B85; margin-left: 2px; }
.pc-flight { background: linear-gradient(135deg, #EAF3FF, #F8FAFD); border-color: #C5D4E8; }
.pc-flight-amt { background: linear-gradient(135deg, #E8FBFF, #F8FAFD); border-color: #BFE7F2; }
.pc-hotel { background: linear-gradient(135deg, #FFF4E8, #F8FAFD); border-color: #F2DCC0; }
.pc-labor { background: linear-gradient(135deg, #EDFBEF, #F8FAFD); border-color: #C4E8C9; }
.pc-used { background: #F8FAFD; border: 1px solid #E2EAF4; border-radius: 10px; padding: 8px 12px; }
.pc-used-head { display: flex; justify-content: space-between; font-size: 12px; color: #5A6B85; margin-bottom: 6px; }
.pc-used-head strong { color: #1677FF; font-size: 14px; }
.pc-percent { font-weight: 700; color: #1677FF; }
.pc-over, .pc-used-head strong.pc-over { color: #D92D20; }
.pc-table :deep(.el-scrollbar__thumb) { background: #9FC4EE; }
.pc-table :deep(.el-scrollbar__thumb:hover) { background: #1677FF; }
</style>
