<template>
  <div class="project">
    <!-- 顶部统计卡片（全量口径，不受筛选影响） -->
    <div class="stat-cards">
      <el-tooltip v-for="card in statCards" :key="card.label" :content="card.tip ? $t(card.tip) : $t(card.label)" placement="top">
        <div class="stat-card" :style="{ '--card-color': card.color }">
          <div class="stat-card-bar"></div>
          <div class="stat-icon-wrap" :style="{ background: card.gradient }">
            <el-icon><component :is="card.icon" /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value" :style="{ color: card.color }">{{ card.value }}</div>
            <div class="stat-label" :title="$t(card.label)">{{ $t(card.label) }}</div>
          </div>
        </div>
      </el-tooltip>
    </div>

    <el-card>
      <!-- 工具栏 -->
      <div class="toolbar">
        <el-form :inline="true">
          <el-form-item :label="$t('项目类型')">
            <el-select v-model="filters.project_type" :placeholder="$t('全部')" clearable style="width: 120px" @change="loadData">
              <el-option :label="$t('母项目')" value="parent" />
              <el-option :label="$t('子项目')" value="sub" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('状态')">
            <el-select v-model="filters.status" :placeholder="$t('全部')" clearable style="width: 120px" @change="loadData">
              <el-option :label="$t('进行中')" :value="1" />
              <el-option :label="$t('已完成')" :value="2" />
              <el-option :label="$t('已暂停')" :value="3" />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="showParentDialog = true"><el-icon><Plus /></el-icon>{{ $t('新建母项目') }}</el-button>
            <el-button type="success" @click="loadData"><el-icon><Refresh /></el-icon>{{ $t('刷新') }}</el-button>
          </el-form-item>
        </el-form>
      </div>

      <!-- 项目列表（按母项目分页，子项目随母项目展开） -->
      <AdaptiveTable border :data="paginatedProjectList" v-loading="loading" stripe row-key="id" :tree-props="{children: 'children'}">
        <el-table-column prop="project_id" :label="$t('项目编号')" width="150" />
        <el-table-column prop="project_name" :label="$t('项目名称')" min-width="180" />
        <el-table-column prop="customer_name" :label="$t('客户公司')" min-width="150">
          <template #default="{ row }">
            {{ row.customer_name || (row.project_type === 'parent' ? '-' : '') }}
          </template>
        </el-table-column>
        <el-table-column prop="contract_no" :label="$t('合同编号')" width="150" />
        <el-table-column :label="$t('租赁模式')" width="120">
          <template #default="{ row }">
            <span v-if="row.project_type === 'sub'">{{ getRentalModeLabel(row.rental_mode) }}</span>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column prop="budget" :label="$t('预估金额 (Rp)')" width="130">
          <template #default="{ row }">
            {{ row.budget ? 'Rp ' + row.budget.toLocaleString() : '-' }}
          </template>
        </el-table-column>
        <el-table-column :label="$t('状态')" width="100">
          <template #default="{ row }">
            <el-tag :type="row.status === 1 ? 'success' : row.status === 3 ? 'warning' : 'info'">
              {{ row.status === 1 ? $t('进行中') : row.status === 3 ? $t('已暂停') : $t('已完成') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="320" align="center" fixed="right">
          <template #default="{ row }">
            <el-button v-if="row.project_type === 'parent'" link type="primary" @click="openSubDialog(row)">{{ $t('添加子项目') }}</el-button>
            <el-button v-if="row.project_type === 'sub'" link type="info" @click="openEquipmentDialog(row)">{{ $t('设备管理') }}</el-button>
            <el-button v-if="row.project_type === 'sub'" link type="warning" @click="openPersonnelDialog(row)">{{ $t('人员管理') }}</el-button>
            <el-button v-if="row.project_type === 'sub'" link type="warning" @click="openEditSubDialog(row)">{{ $t('编辑') }}</el-button>
            <el-button link type="danger" @click="handleDelete(row)">{{ $t('删除') }}</el-button>
          </template>
        </el-table-column>
      </AdaptiveTable>

      <!-- 分页器：默认每页 15 条 -->
      <div class="pagination-container">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          :page-sizes="[15, 30, 50, 100]"
          layout="sizes, prev, pager, next, total, jumper"
          :total="projectList.length"
          @size-change="handleSizeChange"
          background
          small
        />
      </div>
    </el-card>

    <!-- 新建母项目对话框 -->
    <el-dialog v-model="showParentDialog" :title="$t('新建母项目')" width="600px">
      <el-form :model="parentForm" label-width="120px">
        <el-form-item :label="$t('项目编号')" required>
          <el-input v-model="parentForm.project_id" />
        </el-form-item>
        <el-form-item :label="$t('项目名称')" required>
          <el-input v-model="parentForm.project_name" />
        </el-form-item>
        <el-form-item :label="$t('项目地址')">
          <el-input v-model="parentForm.project_address" />
        </el-form-item>
        <el-form-item :label="$t('项目经理')">
          <el-input v-model="parentForm.project_manager" />
        </el-form-item>
        <el-form-item :label="$t('开始日期')">
          <el-date-picker v-model="parentForm.start_date" type="date" style="width: 100%" />
        </el-form-item>
        <el-form-item :label="$t('结束日期')">
          <el-date-picker v-model="parentForm.end_date" type="date" style="width: 100%" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showParentDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="createParent">{{ $t('确定') }}</el-button>
      </template>
    </el-dialog>

    <!-- 新建子项目对话框 -->
    <el-dialog v-model="showSubDialog" :title="$t('新建子项目')" width="700px">
      <el-form :model="subForm" label-width="120px">
        <el-form-item :label="$t('所属母项目')">
          <el-input v-model="currentParent.project_name" disabled />
        </el-form-item>
        <el-form-item :label="$t('项目编号')" required>
          <el-input v-model="subForm.project_id" />
        </el-form-item>
        <el-form-item :label="$t('项目名称')" required>
          <el-input v-model="subForm.project_name" />
        </el-form-item>
        <el-form-item :label="$t('客户公司名称')">
          <el-select
            v-model="subForm.customer_name"
            filterable allow-create default-first-option clearable
            :placeholder="$t('选择或输入客户公司名称（支持模糊匹配）')"
            style="width: 100%"
          >
            <el-option v-for="c in customerOptions" :key="c.customer_name" :label="c.customer_name" :value="c.customer_name" />
          </el-select>
          <div v-if="subCustomerIsNew" class="customer-hint">{{ $t('新名称保存后将自动加入客户档案') }}</div>
        </el-form-item>
        <el-form-item :label="$t('合同编号')">
          <el-input v-model="subForm.contract_no" />
        </el-form-item>
        <el-form-item :label="$t('预估金额 (Rp)')">
          <el-input-number v-model="subForm.budget" :precision="2" style="width: 100%" />
        </el-form-item>
        <el-form-item :label="$t('租赁模式')" required>
          <el-radio-group v-model="subForm.rental_mode">
            <el-radio value="time">{{ $t('按时间计算') }}</el-radio>
            <el-radio value="ton">{{ $t('按吨计算') }}</el-radio>
            <el-radio value="square">{{ $t('按方计算') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="$t('基础小时数')" v-if="subForm.rental_mode === 'time'">
          <el-input-number v-model="subForm.base_hours" :min="1" style="width: 100%" />
        </el-form-item>
        <el-form-item :label="$t('起步总价 (Rp)')" v-if="subForm.rental_mode === 'time'">
          <el-input-number v-model="subForm.base_price" :precision="2" style="width: 100%" />
        </el-form-item>
        <el-form-item :label="$t('加班单价 (Rp)')" v-if="subForm.rental_mode === 'time'">
          <el-input-number v-model="subForm.overtime_rate" :precision="2" style="width: 100%" />
        </el-form-item>
        <el-form-item :label="$t('单价 (Rp)')" v-if="subForm.rental_mode === 'ton' || subForm.rental_mode === 'square'">
          <el-input-number v-model="subForm.unit_price" :precision="2" style="width: 100%" />
          <span style="margin-left: 10px">{{ subForm.rental_mode === 'ton' ? $t('Rp/吨') : $t('Rp/方') }}</span>
        </el-form-item>
        <el-form-item :label="$t('所在岛屿')">
          <el-select v-model="subForm.region" :placeholder="$t('请选择')" clearable style="width: 48%" @change="onSubRegionChange">
            <el-option v-for="isl in ISLANDS" :key="isl.name" :label="$t(isl.name)" :value="isl.name" />
          </el-select>
          <el-select v-model="subForm.city" :placeholder="$t('城市')" clearable filterable style="width: 48%; margin-left: 4%" @change="onSubCityChange">
            <el-option v-for="c in subCities" :key="c.cityEn" :label="c.city + ' ' + c.cityEn" :value="c.city" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('项目地址')">
          <el-input v-model="subForm.project_address" />
        </el-form-item>
        <el-form-item :label="$t('项目经理')">
          <el-input v-model="subForm.project_manager" />
        </el-form-item>
        <el-form-item :label="$t('开始日期')">
          <el-date-picker v-model="subForm.start_date" type="date" style="width: 100%" />
        </el-form-item>
        <el-form-item :label="$t('结束日期')">
          <el-date-picker v-model="subForm.end_date" type="date" style="width: 100%" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showSubDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="createSub">{{ $t('确定') }}</el-button>
      </template>
    </el-dialog>

    <!-- 编辑子项目对话框（双列布局 + 附件区，参考设备编辑页） -->
    <el-dialog v-model="showEditSubDialog" :title="$t('编辑子项目')" width="960px" class="project-edit-dialog" top="6vh">
      <el-form ref="editSubFormRef" :model="editSubForm" :rules="editSubRules" label-width="120px">
        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="$t('所属母项目')">
              <el-input v-model="currentParent.project_name" disabled />
            </el-form-item>
            <el-form-item :label="$t('项目编号')">
              <el-input v-model="editSubForm.project_id" disabled />
            </el-form-item>
            <el-form-item :label="$t('项目名称')" prop="project_name">
              <el-input v-model="editSubForm.project_name" />
            </el-form-item>
            <el-form-item :label="$t('客户公司名称')" prop="customer_name">
              <el-select
                v-model="editSubForm.customer_name"
                filterable allow-create default-first-option clearable
                :placeholder="$t('选择或输入客户公司名称（支持模糊匹配）')"
                style="width: 100%"
              >
                <el-option v-for="c in customerOptions" :key="c.customer_name" :label="c.customer_name" :value="c.customer_name" />
              </el-select>
              <div v-if="editCustomerIsNew" class="customer-hint">{{ $t('新名称保存后将自动加入客户档案') }}</div>
            </el-form-item>
            <el-form-item :label="$t('合同编号')" prop="contract_no">
              <el-input v-model="editSubForm.contract_no" />
            </el-form-item>
            <el-form-item :label="$t('预估金额 (Rp)')" prop="budget">
              <el-input-number v-model="editSubForm.budget" :precision="2" :controls="false" style="width: 100%" />
            </el-form-item>
            <el-form-item :label="$t('租赁模式')" prop="rental_mode">
              <el-radio-group v-model="editSubForm.rental_mode">
                <el-radio value="time">{{ $t('按时间计算') }}</el-radio>
                <el-radio value="ton">{{ $t('按吨计算') }}</el-radio>
                <el-radio value="square">{{ $t('按方计算') }}</el-radio>
              </el-radio-group>
            </el-form-item>
            <el-form-item :label="$t('基础小时数')" prop="base_hours" v-if="editSubForm.rental_mode === 'time'">
              <el-input-number v-model="editSubForm.base_hours" :min="1" style="width: 100%" />
            </el-form-item>
            <el-form-item :label="$t('起步总价 (Rp)')" prop="base_price" v-if="editSubForm.rental_mode === 'time'">
              <el-input-number v-model="editSubForm.base_price" :precision="2" :controls="false" style="width: 100%" />
            </el-form-item>
            <el-form-item :label="$t('加班单价 (Rp)')" prop="overtime_rate" v-if="editSubForm.rental_mode === 'time'">
              <el-input-number v-model="editSubForm.overtime_rate" :precision="2" :controls="false" style="width: 100%" />
            </el-form-item>
            <el-form-item :label="$t('单价 (Rp)')" prop="unit_price" v-if="editSubForm.rental_mode === 'ton' || editSubForm.rental_mode === 'square'">
              <el-input-number v-model="editSubForm.unit_price" :precision="2" :controls="false" style="width: 100%" />
              <span style="margin-left: 10px">{{ editSubForm.rental_mode === 'ton' ? $t('Rp/吨') : $t('Rp/方') }}</span>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="$t('所在岛屿')" prop="region">
              <el-select v-model="editSubForm.region" :placeholder="$t('请选择')" style="width: 100%" @change="onEditRegionChange">
                <el-option v-for="isl in ISLANDS" :key="isl.name" :label="$t(isl.name)" :value="isl.name" />
              </el-select>
            </el-form-item>
            <el-form-item :label="$t('城市')" prop="city">
              <el-select v-model="editSubForm.city" :placeholder="$t('请选择')" filterable style="width: 100%" @change="onEditCityChange">
                <el-option v-for="c in editCities" :key="c.cityEn" :label="c.city + ' ' + c.cityEn" :value="c.city" />
              </el-select>
            </el-form-item>
            <el-form-item :label="$t('项目地址')" prop="project_address">
              <el-input v-model="editSubForm.project_address" />
            </el-form-item>
            <el-form-item :label="$t('项目经理')" prop="project_manager">
              <el-select
                v-model="editSubForm.project_manager"
                filterable allow-create default-first-option
                :filter-method="(q: string) => mgrFilter = q"
                :reserve-keyword="false"
                :placeholder="$t('选择或输入项目经理（支持姓名/工号/拼音模糊查询）')"
                style="width: 100%"
                @visible-change="(open: boolean) => { if (!open) mgrFilter = '' }"
              >
                <el-option v-for="m in filteredManagerOptions" :key="m.value" :label="m.label" :value="m.value" />
              </el-select>
            </el-form-item>
            <el-form-item :label="$t('开始日期')" prop="start_date">
              <el-date-picker v-model="editSubForm.start_date" type="date" style="width: 100%" />
            </el-form-item>
            <el-form-item :label="$t('结束日期')" prop="end_date">
              <el-date-picker v-model="editSubForm.end_date" type="date" style="width: 100%" />
            </el-form-item>
            <el-form-item :label="$t('状态')" prop="status">
              <el-radio-group v-model="editSubForm.status">
                <el-radio :value="1">{{ $t('进行中') }}</el-radio>
                <el-radio :value="2">{{ $t('已完成') }}</el-radio>
                <el-radio :value="3">{{ $t('已暂停') }}</el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item :label="$t('附件')">
          <AttachmentManager v-model="editSubForm.attachments" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showEditSubDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="updateSub">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 设备管理对话框 -->
    <el-dialog v-model="showEquipmentDialog" width="900px">
      <template #header>
        <div class="dialog-header-row">
          <span class="dialog-title">{{ $t('项目设备管理') }}</span>
          <el-button type="primary" @click="showAddEquipment = true"><el-icon><Plus /></el-icon>{{ $t('添加设备') }}</el-button>
        </div>
      </template>
      <AdaptiveTable border :data="paginatedEquipmentList" stripe>
        <el-table-column prop="equipment_code" :label="$t('设备编号')" width="130" />
        <el-table-column prop="equipment_type_name" :label="$t('设备类型')" width="120" :formatter="dictCell" />
        <el-table-column prop="model" :label="$t('型号')" width="160" />
        <el-table-column prop="tonnage" :label="$t('规格')" width="140" />
        <el-table-column prop="checkin_time" :label="$t('进场时间')" width="180">
          <template #default="{ row }">
            {{ dayjs(row.checkin_time).format('YYYY-MM-DD HH:mm:ss') }}
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="120" align="center">
          <template #default="{ row }">
            <el-button link type="danger" @click="removeEquipment(row)">{{ $t('签退') }}</el-button>
          </template>
        </el-table-column>
      </AdaptiveTable>
      <div class="equip-pagination">
        <el-pagination
          v-model:current-page="equipPage"
          :page-size="10"
          :total="projectEquipmentList.length"
          layout="total, prev, pager, next"
          small
        />
      </div>
    </el-dialog>

    <!-- 添加设备对话框 -->
    <el-dialog v-model="showAddEquipment" :title="$t('添加设备')" width="900px">
      <!-- 搜索区域 -->
      <div class="add-equip-search">
        <el-form :inline="true">
          <el-form-item :label="$t('设备编码/名称')">
            <el-input 
              v-model="equipSearch.keyword" 
              :placeholder="$t('请输入设备编码或名称')" 
              clearable 
              style="width: 200px"
              @keyup.enter="loadAvailableEquipment"
            />
          </el-form-item>
          <el-form-item :label="$t('设备类型')">
            <el-select 
              v-model="equipSearch.equipment_type_id" 
              :placeholder="$t('全部类型')" 
              clearable 
              style="width: 160px"
            >
              <el-option 
                v-for="t in equipmentTypes" 
                :key="t.id" 
                :label="dictText(t.type_name)" 
                :value="t.id" 
              />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="loadAvailableEquipment"><el-icon><Search /></el-icon>{{ $t('搜索') }}</el-button>
            <el-button @click="resetEquipSearch"><el-icon><Refresh /></el-icon>{{ $t('重置') }}</el-button>
          </el-form-item>
        </el-form>
      </div>

      <AdaptiveTable border
        :data="availableEquipment" 
        stripe 
        @selection-change="handleSelectionChange"
        max-height="400"
      >
        <el-table-column type="selection" width="55" />
        <el-table-column prop="equipment_id" :label="$t('设备编码')" width="130" />
        <el-table-column prop="equipment_type_name" :label="$t('设备类型')" width="120" :formatter="dictCell" />
        <el-table-column prop="model" :label="$t('型号')" min-width="280" show-overflow-tooltip />
        <el-table-column prop="tonnage" :label="$t('规格')" width="120" />
        <el-table-column :label="$t('状态')" width="100">
          <template #default="{ row }">
            <el-tag type="success" size="small">{{ dictText(row.status) }}</el-tag>
          </template>
        </el-table-column>
      </AdaptiveTable>
      <div class="selection-summary">
        <span>{{ $t('已选择') }} <strong style="color: #409eff">{{ selectedEquipment.length }}</strong> {{ $t('台设备') }}</span>
      </div>
      <template #footer>
        <el-button @click="showAddEquipment = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="addEquipment">{{ $t('确认添加') }}</el-button>
      </template>
    </el-dialog>

    <!-- 人员管理对话框 -->
    <el-dialog v-model="showPersonnelDialog" width="960px">
      <template #header>
        <div class="dialog-header-row">
          <span class="dialog-title">{{ $t('项目人员管理') }}</span>
          <el-button type="primary" @click="handleOpenAddPersonnel"><el-icon><Plus /></el-icon>{{ $t('添加人员') }}</el-button>
        </div>
      </template>
      <AdaptiveTable border :data="paginatedPersonnelList" stripe>
        <el-table-column prop="employee_id" :label="$t('工号')" width="70" />
        <el-table-column prop="name" :label="$t('姓名')" width="80" />
        <el-table-column prop="gender" :label="$t('性别')" width="60" />
        <el-table-column prop="department" :label="$t('部门')" min-width="100" :formatter="dictCell" />
        <el-table-column prop="position" :label="$t('职位')" min-width="100" :formatter="dictCell" />
        <el-table-column prop="phone" :label="$t('手机号')" width="120" />
        <el-table-column prop="assigned_at" :label="$t('分配时间')" width="160">
          <template #default="{ row }">
            {{ dayjs(row.assigned_at).format('YYYY-MM-DD HH:mm:ss') }}
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="80" align="center">
          <template #default="{ row }">
            <el-button link type="danger" @click="removePersonnel(row)">{{ $t('撤出') }}</el-button>
          </template>
        </el-table-column>
      </AdaptiveTable>
      <div class="equip-pagination">
        <el-pagination
          v-model:current-page="personnelPage"
          :page-size="10"
          :total="projectPersonnelList.length"
          layout="total, prev, pager, next"
          small
        />
      </div>
    </el-dialog>

    <!-- 添加人员对话框 -->
    <el-dialog v-model="showAddPersonnel" :title="$t('添加人员')" width="950px">
      <!-- 搜索区域 -->
      <div class="add-equip-search">
        <el-form :inline="true">
          <el-form-item :label="$t('姓名/工号')">
            <el-input
              v-model="personnelSearch.keyword"
              :placeholder="$t('请输入姓名或工号')"
              clearable
              style="width: 200px"
              @keyup.enter="loadAvailablePersonnel"
            />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="loadAvailablePersonnel"><el-icon><Search /></el-icon>{{ $t('搜索') }}</el-button>
            <el-button @click="resetPersonnelSearch"><el-icon><Refresh /></el-icon>{{ $t('重置') }}</el-button>
          </el-form-item>
        </el-form>
      </div>

      <AdaptiveTable border
        :data="paginatedAvailablePersonnel"
        stripe
        @selection-change="handlePersonnelSelectionChange"
        max-height="400"
      >
        <el-table-column type="selection" width="50" />
        <el-table-column prop="employee_id" :label="$t('工号')" width="80" />
        <el-table-column prop="name" :label="$t('姓名')" width="80" />
        <el-table-column prop="gender" :label="$t('性别')" width="60" />
        <el-table-column prop="department" :label="$t('部门')" width="100" :formatter="dictCell" />
        <el-table-column prop="position" :label="$t('职位')" width="110" :formatter="dictCell" />
        <el-table-column prop="phone" :label="$t('手机号')" width="120" />
        <el-table-column prop="project_name" :label="$t('所属项目')" min-width="140" />
      </AdaptiveTable>
      <div class="personnel-pagination">
        <el-pagination
          v-model:current-page="addPersonnelPage"
          :page-size="PERSONNEL_PAGE_SIZE"
          :total="availablePersonnel.length"
          layout="total, prev, pager, next"
          small
        />
      </div>
      <div class="selection-summary">
        <span>{{ $t('已选择') }} <strong style="color: #409eff">{{ selectedPersonnel.length }}</strong> {{ $t('名人员') }}</span>
      </div>
      <template #footer>
        <el-button @click="showAddPersonnel = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="addPersonnel">{{ $t('确认添加') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { ref, computed, onMounted, nextTick } from 'vue'
import dayjs from 'dayjs'
import { pinyin } from 'pinyin-pro'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Refresh, Search } from '@element-plus/icons-vue'
import { projectApi, equipmentApi, personnelApi, customerApi } from '../api'
import { ISLANDS, islandByName, findCoord, buildAddress } from '../config/indonesia'
import { dictText } from '../utils/dictText'
import AttachmentManager from '../components/AttachmentManager.vue'

// 表格直出字段的字典多语言格式化（部门、职位、设备类型等）
const dictCell = (_row: any, _col: any, value: any) => dictText(value)

// 附件 JSON 字符串→数组（后端存 JSON，口径同设备/合同/审批附件）
const parseAttachments = (v: any): any[] => {
  if (!v) return []
  try {
    const a = typeof v === 'string' ? JSON.parse(v) : v
    return Array.isArray(a) ? a : []
  } catch { return [] }
}

// 顶部统计卡片：全量口径（后端 /project/stats），不受列表筛选影响
const stats = ref({ total: 0, ongoing: 0, finished: 0, overdue: 0, ending_soon: 0 })
const statCards = computed(() => [
  { label: '项目总数', value: stats.value.total, color: '#1677FF', gradient: 'linear-gradient(135deg,#1677FF,#4096FF)', icon: 'FolderOpened', tip: '' },
  { label: '进行中', value: stats.value.ongoing, color: '#22C55E', gradient: 'linear-gradient(135deg,#22C55E,#4ADE80)', icon: 'VideoPlay', tip: '' },
  { label: '已结束', value: stats.value.finished, color: '#7262FD', gradient: 'linear-gradient(135deg,#7262FD,#9F8FFF)', icon: 'CircleCheck', tip: '' },
  { label: '已延期', value: stats.value.overdue, color: '#D92D20', gradient: 'linear-gradient(135deg,#D92D20,#F97066)', icon: 'AlarmClock', tip: '超过结束日期仍在进行中的项目' },
  { label: '临近结束', value: stats.value.ending_soon, color: '#E6A23C', gradient: 'linear-gradient(135deg,#E6A23C,#F3C168)', icon: 'Clock', tip: '距结束日期不足 1 个月的进行中项目' }
])
const loadStats = async () => {
  try {
    const res: any = await projectApi.getStats()
    stats.value = { ...stats.value, ...(res.data || {}) }
  } catch (e) {
    console.error('加载项目统计失败', e)
  }
}

// 列表分页：按母项目分页（子项目随母项目展开不单独计数），默认每页 15 条
const currentPage = ref(1)
const pageSize = ref(15)
const paginatedProjectList = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return projectList.value.slice(start, start + pageSize.value)
})
const handleSizeChange = () => { currentPage.value = 1 }

const projectList = ref([])
const loading = ref(false)
const showParentDialog = ref(false)
const showSubDialog = ref(false)
const showEditSubDialog = ref(false)
const showEquipmentDialog = ref(false)
const showAddEquipment = ref(false)
const showPersonnelDialog = ref(false)
const showAddPersonnel = ref(false)
const currentParent = ref<any>(null)
const currentSub = ref<any>(null)
const projectEquipmentList = ref([])
const availableEquipment = ref([])
const selectedEquipment = ref([])
const equipmentTypes = ref([])
const equipPage = ref(1)

// 人员管理
const projectPersonnelList = ref([])
const availablePersonnel = ref([])
const selectedPersonnel = ref([])
const personnelPage = ref(1)
const addPersonnelPage = ref(1)
const PERSONNEL_PAGE_SIZE = 15
const personnelSearch = ref({ keyword: '' })

// 分页计算 - 已分配人员
const paginatedPersonnelList = computed(() => {
  const start = (personnelPage.value - 1) * 10
  return projectPersonnelList.value.slice(start, start + 10)
})

// 分页计算 - 添加人员（全部人员列表）
const paginatedAvailablePersonnel = computed(() => {
  const start = (addPersonnelPage.value - 1) * PERSONNEL_PAGE_SIZE
  return availablePersonnel.value.slice(start, start + PERSONNEL_PAGE_SIZE)
})

// 分页计算
const paginatedEquipmentList = computed(() => {
  const start = (equipPage.value - 1) * 10
  return projectEquipmentList.value.slice(start, start + 10)
})

const editSubForm = ref({
  id: null,
  project_id: '',
  project_name: '',
  customer_name: '',
  project_address: '',
  region: '',
  city: '',
  lat: null as number | null,
  lng: null as number | null,
  project_manager: '',
  start_date: null,
  end_date: null,
  budget: null,
  contract_no: '',
  rental_mode: 'time',
  base_hours: 200,
  base_price: null,
  overtime_rate: null,
  unit_price: null,
  status: 1,
  attachments: [] as any[]
})

const filters = ref({
  project_type: undefined,
  status: undefined
})

const parentForm = ref({
  project_id: '',
  project_name: '',
  project_address: '',
  project_manager: '',
  start_date: null,
  end_date: null
})

const subForm = ref({
  parent_id: null,
  project_id: '',
  project_name: '',
  customer_name: '',
  project_address: '',
  region: '',
  city: '',
  lat: null as number | null,
  lng: null as number | null,
  project_manager: '',
  start_date: null,
  end_date: null,
  budget: null,
  contract_no: '',
  rental_mode: 'time',
  base_hours: 200,
  base_price: null,
  overtime_rate: null,
  unit_price: null
})

// 添加设备搜索
const equipSearch = ref({
  keyword: '',
  equipment_type_id: undefined as number | undefined
})

const getRentalModeLabel = (mode: string) => {
  const map: any = { 
    'time': t('按时间'), 
    'ton': t('按吨'), 
    'square': t('按方') 
  }
  return map[mode] || mode
}

/* ===== 印尼岛屿地址选择 ===== */
const subCities = computed(() => islandByName(subForm.value.region)?.cities || [])
const editCities = computed(() => islandByName(editSubForm.value.region)?.cities || [])

// 选岛屿/城市 → 自动拼接地址并带出坐标（用于可视化大屏地图）
const applyIslandAddress = (form: any, region: string, city: string) => {
  form.region = region || ''
  const coord = region && city ? findCoord(region, city) : null
  form.lat = coord ? coord.lat : null
  form.lng = coord ? coord.lng : null
  if (region && city) {
    const isl = islandByName(region)
    const c = isl?.cities.find(x => x.city === city)
    form.project_address = buildAddress(region, c ? `${city} ${c.cityEn}`.trim() : city)
  }
}

const onSubRegionChange = (region: string) => {
  subForm.value.city = ''
  applyIslandAddress(subForm.value, region, '')
}
const onSubCityChange = (city: string) => {
  applyIslandAddress(subForm.value, subForm.value.region, city)
}
const onEditRegionChange = (region: string) => {
  editSubForm.value.city = ''
  applyIslandAddress(editSubForm.value, region, '')
}
const onEditCityChange = (city: string) => {
  applyIslandAddress(editSubForm.value, editSubForm.value.region, city)
}

/* ===== 编辑子项目：全字段必填校验 + 项目经理模糊搜索 ===== */
const editSubFormRef = ref()

const editSubRules = computed(() => ({
  project_name: [{ required: true, message: t('请输入项目名称'), trigger: 'blur' }],
  customer_name: [{ required: true, message: t('请输入客户公司名称'), trigger: 'blur' }],
  contract_no: [{ required: true, message: t('请输入合同编号'), trigger: 'blur' }],
  budget: [{ required: true, message: t('请输入预估金额'), trigger: 'change' }],
  rental_mode: [{ required: true, message: t('请选择租赁模式'), trigger: 'change' }],
  base_hours: [{ required: true, message: t('请输入基础小时数'), trigger: 'change' }],
  base_price: [{ required: true, message: t('请输入起步总价'), trigger: 'change' }],
  overtime_rate: [{ required: true, message: t('请输入加班单价'), trigger: 'change' }],
  unit_price: [{ required: true, message: t('请输入单价'), trigger: 'change' }],
  region: [{ required: true, message: t('请选择所在岛屿'), trigger: 'change' }],
  city: [{ required: true, message: t('请选择城市'), trigger: 'change' }],
  project_address: [{ required: true, message: t('请输入项目地址'), trigger: 'blur' }],
  project_manager: [{ required: true, message: t('请选择或输入项目经理'), trigger: 'change' }],
  start_date: [{ required: true, message: t('请选择开始日期'), trigger: 'change' }],
  end_date: [{ required: true, message: t('请选择结束日期'), trigger: 'change' }],
  status: [{ required: true, message: t('请选择状态'), trigger: 'change' }],
}))

// 项目经理候选：在职人员（带工号）+ 各项目已有经理去重；支持 姓名/工号/拼音全拼/拼音首字母 模糊匹配
const mgrFilter = ref('')
const mgrOptions = ref<{ value: string, label: string, keywords: string[] }[]>([])

const pyKeywords = (name: string) => {
  let full = ''
  let initials = ''
  try {
    full = (pinyin(name, { toneType: 'none', type: 'array' }) || []).join('').toLowerCase()
    initials = (pinyin(name, { pattern: 'first', toneType: 'none', type: 'array' }) || []).join('').toLowerCase()
  } catch { /* 非中文字符降级为原文 */ }
  return [name.toLowerCase(), full, initials].filter(Boolean)
}

const loadManagerOptions = async () => {
  const map = new Map<string, string>() // name -> employee_id
  try {
    const res: any = await personnelApi.getActive()
    for (const p of res.data || []) {
      if (p.name) map.set(p.name, p.employee_id || '')
    }
  } catch { /* 人员接口失败不阻塞，退化为仅历史经理 */ }
  const collect = (list: any[]) => {
    for (const p of list) {
      if (p.project_manager && !map.has(p.project_manager)) map.set(p.project_manager, '')
      if (p.children) collect(p.children)
    }
  }
  collect(projectList.value as any[])
  mgrOptions.value = [...map.entries()].map(([name, eid]) => ({
    value: name,
    label: eid ? `${name}（${eid}）` : name,
    keywords: eid ? [...pyKeywords(name), eid.toLowerCase()] : pyKeywords(name)
  }))
}

const filteredManagerOptions = computed(() => {
  const q = String(mgrFilter.value || '').trim().toLowerCase()
  if (!q) return mgrOptions.value
  return mgrOptions.value.filter(o => o.keywords.some(k => k.includes(q)))
})

// 客户公司名称候选：来自客户档案，支持模糊匹配；allow-create 可输入全新客户名，保存后由后端写入客户档案
const customerOptions = ref<{ customer_name: string; short_name?: string }[]>([])
const loadCustomerOptions = async () => {
  try {
    const res: any = await customerApi.getNames()
    customerOptions.value = res.data || []
  } catch { /* 客户档案不可用时退化为仅手输 */ }
}
const isNewCustomerName = (v: string) => {
  const name = String(v || '').trim()
  return !!name && !customerOptions.value.some(c => String(c.customer_name).trim() === name)
}
const subCustomerIsNew = computed(() => isNewCustomerName(subForm.value.customer_name))
const editCustomerIsNew = computed(() => isNewCustomerName(editSubForm.value.customer_name))

// 从地址反推城市选择（编辑旧数据时尽量匹配）
const guessCity = (region: string, address: string) => {
  const isl = islandByName(region)
  if (!isl || !address) return ''
  const hit = isl.cities.find(c => address.includes(c.city) || address.toLowerCase().includes(c.cityEn.toLowerCase()))
  return hit ? hit.city : ''
}

const loadData = async () => {
  loading.value = true
  currentPage.value = 1
  try {
    const res: any = await projectApi.getList(filters.value)
    
    // 处理树形结构
    const allProjects = res.data || []
    const parentProjects = allProjects.filter((p: any) => p.project_type === 'parent')
    const subProjects = allProjects.filter((p: any) => p.project_type === 'sub')
    
    // 为每个母项目添加子项目
    parentProjects.forEach((parent: any) => {
      parent.children = subProjects.filter((sub: any) => sub.parent_id === parent.id)
    })
    
    projectList.value = parentProjects
  } catch (e) {
    console.error('加载项目失败', e)
    ElMessage.error(t('加载项目失败'))
  } finally {
    loading.value = false
  }
}

const createParent = async () => {
  try {
    await projectApi.createParent(parentForm.value)
    ElMessage.success(t('母项目创建成功'))
    showParentDialog.value = false
    loadData()
    loadStats()
    // 重置表单
    parentForm.value = {
      project_id: '',
      project_name: '',
      project_address: '',
      project_manager: '',
      start_date: null,
      end_date: null
    }
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('创建失败'))
  }
}

const openEditSubDialog = (sub: any) => {
  currentSub.value = sub
  // 查找母项目
  const parent = projectList.value.find((p: any) => p.id === sub.parent_id)
  if (parent) {
    currentParent.value = parent
  }
  // 填充表单
  editSubForm.value = {
    id: sub.id,
    project_id: sub.project_id,
    project_name: sub.project_name,
    customer_name: sub.customer_name || '',
    project_address: sub.project_address || '',
    region: sub.region || '',
    city: guessCity(sub.region || '', sub.project_address || ''),
    lat: sub.lat != null ? Number(sub.lat) : null,
    lng: sub.lng != null ? Number(sub.lng) : null,
    project_manager: sub.project_manager || '',
    start_date: sub.start_date ? new Date(sub.start_date) : null,
    end_date: sub.end_date ? new Date(sub.end_date) : null,
    budget: sub.budget,
    contract_no: sub.contract_no || '',
    rental_mode: sub.rental_mode || 'time',
    base_hours: sub.base_hours || 200,
    base_price: sub.base_price,
    overtime_rate: sub.overtime_rate,
    unit_price: sub.unit_price,
    status: sub.status || 1,
    attachments: parseAttachments(sub.attachments)
  }
  showEditSubDialog.value = true
  loadManagerOptions()
  loadCustomerOptions()
  nextTick(() => editSubFormRef.value?.clearValidate())
}

const updateSub = async () => {
  try {
    const valid = await editSubFormRef.value?.validate().catch(() => false)
    if (!valid) {
      ElMessage.warning(t('请完整填写必填项'))
      return
    }
    await projectApi.update(editSubForm.value.id, editSubForm.value)
    ElMessage.success(t('子项目更新成功'))
    showEditSubDialog.value = false
    loadData()
    loadStats()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('更新失败'))
  }
}

const openSubDialog = (parent: any) => {
  currentParent.value = parent
  subForm.value.parent_id = parent.id
  showSubDialog.value = true
  loadCustomerOptions()
}

const createSub = async () => {
  try {
    await projectApi.createSub(subForm.value)
    ElMessage.success(t('子项目创建成功'))
    showSubDialog.value = false
    loadData()
    loadStats()
    // 重置表单
    subForm.value = {
      parent_id: null,
      project_id: '',
      project_name: '',
      customer_name: '',
      project_address: '',
      region: '',
      city: '',
      lat: null,
      lng: null,
      project_manager: '',
      start_date: null,
      end_date: null,
      budget: null,
      contract_no: '',
      rental_mode: 'time',
      base_hours: 200,
      base_price: null,
      overtime_rate: null,
      unit_price: null
    }
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('创建失败'))
  }
}

const handleEdit = (row: any) => {
  // TODO: 实现编辑功能
  ElMessage.info(t('编辑功能开发中'))
}

const handleDelete = async (row: any) => {
  await ElMessageBox.confirm(t('确定删除该项目？'), t('提示'), { type: 'warning' })
  try {
    await projectApi.delete(row.id)
    ElMessage.success(t('删除成功'))
    loadData()
    loadStats()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('删除失败'))
  }
}

const openEquipmentDialog = async (sub: any) => {
  currentSub.value = sub
  await loadProjectEquipment(sub.id)
  showEquipmentDialog.value = true
}

const loadProjectEquipment = async (projectId: number) => {
  try {
    equipPage.value = 1
    const res: any = await projectApi.getEquipment(projectId)
    projectEquipmentList.value = res.data || []
  } catch (e) {
    ElMessage.error(t('加载设备列表失败'))
  }
}

// 加载设备类型列表
const loadEquipmentTypes = async () => {
  try {
    const res: any = await projectApi.getEquipmentTypes()
    equipmentTypes.value = res.data || []
  } catch (e) {
    console.error('加载设备类型失败', e)
  }
}

// 加载可用设备（带搜索）
const loadAvailableEquipment = async () => {
  try {
    const params: any = { project_id: currentSub.value.id }
    if (equipSearch.value.keyword) {
      params.equipment_code = equipSearch.value.keyword
    }
    if (equipSearch.value.equipment_type_id) {
      params.equipment_type_id = equipSearch.value.equipment_type_id
    }
    const res: any = await projectApi.getAvailableEquipment(params)
    availableEquipment.value = res.data || []
  } catch (e) {
    ElMessage.error(t('加载空闲设备失败'))
  }
}

// 重置设备搜索
const resetEquipSearch = () => {
  equipSearch.value = {
    keyword: '',
    equipment_type_id: undefined
  }
  loadAvailableEquipment()
}

const handleSelectionChange = (selection: any[]) => {
  selectedEquipment.value = selection
}

const addEquipment = async () => {
  if (selectedEquipment.value.length === 0) {
    ElMessage.warning(t('请选择设备'))
    return
  }
  
  try {
    // 使用批量添加接口
    const equipmentIds = selectedEquipment.value.map((e: any) => e.id)
    await projectApi.addEquipmentBatch(currentSub.value.id, { equipment_ids: equipmentIds })
    ElMessage.success(`成功添加 ${selectedEquipment.value.length} 台设备`)
    showAddEquipment.value = false
    selectedEquipment.value = []
    // 重置搜索条件
    equipSearch.value = { keyword: '', equipment_type_id: undefined }
    loadProjectEquipment(currentSub.value.id)
    loadData() // 刷新设备列表更新状态
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('添加失败'))
  }
}

const removeEquipment = async (row: any) => {
  await ElMessageBox.confirm(t('确定签退该设备？'), t('提示'), { type: 'warning' })
  try {
    await projectApi.removeEquipment(currentSub.value.id, row.equipment_id)
    ElMessage.success(t('设备签退成功'))
    loadProjectEquipment(currentSub.value.id)
    loadData() // 刷新设备列表更新状态
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('签退失败'))
  }
}

// ========== 人员管理 ==========
const openPersonnelDialog = async (sub: any) => {
  currentSub.value = sub
  await loadProjectPersonnel(sub.id)
  showPersonnelDialog.value = true
}

const loadProjectPersonnel = async (projectId: number) => {
  try {
    personnelPage.value = 1
    const res: any = await projectApi.getPersonnel(projectId)
    projectPersonnelList.value = res.data || []
  } catch (e) {
    ElMessage.error(t('加载人员列表失败'))
  }
}

const loadAvailablePersonnel = async () => {
  try {
    addPersonnelPage.value = 1
    const params: any = { region: '项目' }
    if (personnelSearch.value.keyword) {
      params.keyword = personnelSearch.value.keyword
    }
    // 只加载项目人员，不显示办公室人员
    const res: any = await personnelApi.getList(params)
    availablePersonnel.value = res.data || []
  } catch (e) {
    ElMessage.error(t('加载人员列表失败'))
  }
}

const resetPersonnelSearch = () => {
  personnelSearch.value = { keyword: '' }
  loadAvailablePersonnel()
}

// 打开添加人员对话框时自动加载
const handleOpenAddPersonnel = () => {
  personnelSearch.value = { keyword: '' }
  selectedPersonnel.value = []
  loadAvailablePersonnel()
  showAddPersonnel.value = true
}

const handlePersonnelSelectionChange = (selection: any[]) => {
  selectedPersonnel.value = selection
}

const addPersonnel = async () => {
  if (selectedPersonnel.value.length === 0) {
    ElMessage.warning(t('请选择人员'))
    return
  }

  try {
    const personnelIds = selectedPersonnel.value.map((p: any) => p.id)
    await projectApi.addPersonnelBatch(currentSub.value.id, { personnel_ids: personnelIds })
    ElMessage.success(`成功添加 ${selectedPersonnel.value.length} 名人员`)
    showAddPersonnel.value = false
    selectedPersonnel.value = []
    personnelSearch.value = { keyword: '' }
    loadProjectPersonnel(currentSub.value.id)
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('添加失败'))
  }
}

const removePersonnel = async (row: any) => {
  await ElMessageBox.confirm(`确定将 ${row.name} 从该项目撤出？`, t('提示'), { type: 'warning' })
  try {
    await projectApi.removePersonnel(currentSub.value.id, row.id)
    ElMessage.success(t('人员撤出成功'))
    loadProjectPersonnel(currentSub.value.id)
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('撤出失败'))
  }
}

onMounted(() => {
  loadData()
  loadEquipmentTypes()
  loadStats()
})
</script>

<style scoped>
.project {
  padding: 16px;
}

/* ===================== 顶部统计卡片（与设备还款同款设计语言） ===================== */
.stat-cards {
  display: flex;
  gap: 10px;
  margin-bottom: 12px;
}

.stat-card {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  background: #fff;
  border-radius: 12px;
  padding: 8px 12px 8px 14px;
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
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 16px;
  flex-shrink: 0;
  box-shadow: 0 4px 12px rgba(0,0,0,0.15);
}

.stat-info { flex: 1; min-width: 0; }

.stat-value {
  font-size: 15px;
  font-weight: 700;
  line-height: 1.2;
  margin-bottom: 1px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}

.stat-label {
  color: var(--color-text-secondary);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pagination-container {
  margin-top: 12px;
  display: flex;
  justify-content: flex-end;
}

/* 编辑子项目弹窗：双列 + 附件区，内容超高时弹窗内部滚动（主题色细滚动条） */
.project-edit-dialog :deep(.el-dialog__body) {
  max-height: calc(92vh - 150px);
  overflow-y: auto;
  padding: 14px 20px;
  scrollbar-width: thin;
  scrollbar-color: #9FC4EE #EAF0F7;
}

.project-edit-dialog :deep(.el-dialog__body)::-webkit-scrollbar { width: 6px; }
.project-edit-dialog :deep(.el-dialog__body)::-webkit-scrollbar-thumb { background: #9FC4EE; border-radius: 3px; }
.project-edit-dialog :deep(.el-dialog__body)::-webkit-scrollbar-thumb:hover { background: #1677FF; }
.project-edit-dialog :deep(.el-dialog__body)::-webkit-scrollbar-track { background: #EAF0F7; }

.toolbar {
  margin-bottom: 20px;
}

.toolbar :deep(.el-form-item) {
  margin-bottom: 0;
  margin-right: 20px;
}

.equipment-toolbar {
  margin-bottom: 16px;
}

.dialog-header-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-right: 16px;
}

.dialog-header-row .dialog-title {
  font-size: 18px;
  font-weight: 600;
  color: #303133;
}

.add-equip-search {
  margin-bottom: 16px;
  padding: 12px 16px;
  background-color: #f5f7fa;
  border-radius: 4px;
}

.add-equip-search :deep(.el-form-item) {
  margin-bottom: 0;
  margin-right: 16px;
}

.selection-summary {
  margin-top: 12px;
  font-size: 14px;
  color: #606266;
}

/* 客户公司名称：输入新名称时的提示 */
.customer-hint {
  margin-top: 2px;
  font-size: 12px;
  line-height: 18px;
  color: #E6A23C;
}

.personnel-pagination {
  margin-top: 12px;
  display: flex;
  justify-content: flex-end;
}

.equip-pagination {
  margin-top: 12px;
  display: flex;
  justify-content: flex-end;
}

:deep(.el-table) {
  font-size: 13px;
}

:deep(.el-table th) {
  background-color: #fafafa;
  color: #606266;
  font-weight: 600;
  font-size: 13px;
}
</style>
