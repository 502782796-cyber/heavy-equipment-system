<template>
  <div class="approval">
    <el-tabs v-model="activeTab" type="border-card" class="approval-tabs">
      <!-- 发起申请 -->
      <el-tab-pane :label="$t('发起申请')" name="submit">
        <div class="flow-grid">
          <el-card
            v-for="flow in visibleFlows"
            :key="flow.id"
            class="flow-card"
            shadow="hover"
            @click="openFlowForm(flow)"
          >
            <div class="flow-icon">
              <el-icon :size="36"><component :is="getIcon(flow.icon)" /></el-icon>
            </div>
            <div class="flow-name">{{ $t(flow.flow_name) }}</div>
            <div class="flow-desc">{{ flow.description }}</div>
          </el-card>
        </div>
      </el-tab-pane>

      <!-- 我发起的 -->
      <el-tab-pane :label="$t('我发起的')" name="my">
        <div class="stat-cards">
          <div
            v-for="card in myStatCards"
            :key="card.key"
            class="stat-card stat-clickable"
            :class="{ 'stat-active': myFilter.status === card.status }"
            :style="{ '--card-color': card.color }"
            @click="onMyStatClick(card)"
          >
            <div class="stat-card-bar"></div>
            <div class="stat-icon-wrap" :style="{ background: card.gradient }">
              <el-icon><component :is="card.icon" /></el-icon>
            </div>
            <div class="stat-info">
              <div class="stat-value" :style="{ color: card.color }">{{ card.value }}</div>
              <div class="stat-label">{{ $t(card.label) }}</div>
            </div>
          </div>
        </div>
        <div class="ap-toolbar">
          <el-form :inline="true" @submit.prevent>
            <el-form-item :label="$t('流程类型')">
              <el-select v-model="myFilter.flow_type" :placeholder="$t('全部')" clearable style="width: 160px" @change="searchMy">
                <el-option v-for="f in flowList" :key="f.flow_type" :label="$t(f.flow_name)" :value="f.flow_type" />
              </el-select>
            </el-form-item>
            <el-form-item :label="$t('状态')">
              <el-select v-model="myFilter.status" :placeholder="$t('全部')" clearable style="width: 120px" @change="searchMy">
                <el-option :label="$t('审批中')" value="pending" />
                <el-option :label="$t('已通过')" value="approved" />
                <el-option :label="$t('已驳回')" value="rejected" />
                <el-option :label="$t('已撤回')" value="withdrawn" />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-input v-model="myFilter.keyword" :placeholder="$t('搜索单号/标题')" clearable style="width: 200px" :prefix-icon="Search" @keyup.enter="searchMy" @clear="searchMy" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="searchMy"><el-icon><Search /></el-icon>{{ $t('搜索') }}</el-button>
              <el-button @click="resetMyFilter">{{ $t('重置') }}</el-button>
            </el-form-item>
          </el-form>
        </div>
        <AdaptiveTable border :data="myRequests" v-loading="myLoading" stripe :header-cell-style="tableHeaderStyle">
          <el-table-column :label="$t('单号')" :width="W(170, 170, 170)">
            <template #default="{ row }">
              <el-button link type="primary" class="req-no" @click="viewDetail(row)">{{ row.request_no }}</el-button>
            </template>
          </el-table-column>
          <el-table-column :label="$t('类型')" :width="W(150, 185, 185)">
            <template #default="{ row }">
              <div class="type-cell">
                <span class="type-icon" :style="{ background: flowColor(row.flow_type) }"><el-icon :size="12"><component :is="getIcon(row.icon)" /></el-icon></span>
                <span class="type-name" :title="$t(row.flow_name)">{{ $t(row.flow_name) }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('标题/摘要')" min-width="200" show-overflow-tooltip>
            <template #default="{ row }">{{ getSummary(row) }}</template>
          </el-table-column>
          <el-table-column :label="$t('状态')" :width="W(135, 150, 155)">
            <template #default="{ row }">
              <div class="status-cell">
                <el-tag :type="getStatusType(row.status)" size="small">{{ getStatusText(row.status) }}</el-tag>
                <span class="status-progress">{{ flowProgressText(row) }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('当前审批人')" :width="W(120, 150, 160)" show-overflow-tooltip>
            <template #default="{ row }">
              <span v-if="row.status === 'pending'">{{ row.current_approver_name || $t('未配置') }}</span>
              <span v-else class="ended-text">{{ $t('流程已结束') }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="$t('申请时间')" :width="W(145, 145, 145)">
            <template #default="{ row }">
              <div class="time-cell">
                <span>{{ row.created_at_formatted }}</span>
                <span class="time-rel">{{ formatRelativeTime(row.created_at) }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('操作')" :width="W(165, 200, 185)" align="center" fixed="right">
            <template #default="{ row }">
              <el-button v-if="row.status === 'pending'" link type="warning" @click="handleWithdraw(row)">{{ $t('撤回') }}</el-button>
              <el-button v-if="row.status === 'rejected' || row.status === 'withdrawn'" link type="success" @click="openResubmitForm(row)">{{ $t('重新发起') }}</el-button>
              <el-button link type="primary" @click="viewDetail(row)">{{ $t('详情') }}</el-button>
            </template>
          </el-table-column>
        </AdaptiveTable>
        <div class="pagination-container" v-if="myTotal > 0">
          <el-pagination
            v-model:current-page="myPage"
            v-model:page-size="myPageSize"
            :page-sizes="[10, 15, 20, 50]"
            layout="sizes, prev, pager, next, total, jumper"
            :total="myTotal"
            background
            @current-change="loadMyRequests"
            @size-change="onMySizeChange"
          />
        </div>
        <el-empty v-if="!myLoading && myRequests.length === 0" :description="$t('暂无发起记录')" :image-size="120" />
      </el-tab-pane>

      <!-- 待我审批 -->
      <el-tab-pane name="pending">
        <template #label>
          <span>{{ $t('待我审批') }}</span>
          <el-badge v-if="pendingBadge > 0" :value="pendingBadge" :max="99" class="tab-badge" />
        </template>
        <div class="stat-cards">
          <el-tooltip v-for="card in pendingStatCards" :key="card.key" :content="card.tip ? $t(card.tip) : $t(card.label)" placement="top">
            <div class="stat-card" :style="{ '--card-color': card.color }">
              <div class="stat-card-bar"></div>
              <div class="stat-icon-wrap" :style="{ background: card.gradient }">
                <el-icon><component :is="card.icon" /></el-icon>
              </div>
              <div class="stat-info">
                <div class="stat-value" :style="{ color: card.color }">{{ card.value }}</div>
                <div class="stat-label">{{ $t(card.label) }}</div>
              </div>
            </div>
          </el-tooltip>
        </div>
        <div class="ap-toolbar">
          <el-form :inline="true" @submit.prevent>
            <el-form-item :label="$t('流程类型')">
              <el-select v-model="pendingFilter.flow_type" :placeholder="$t('全部')" clearable style="width: 160px" @change="searchPending">
                <el-option v-for="f in flowList" :key="f.flow_type" :label="$t(f.flow_name)" :value="f.flow_type" />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-input v-model="pendingFilter.keyword" :placeholder="$t('搜索单号/标题')" clearable style="width: 200px" :prefix-icon="Search" @keyup.enter="searchPending" @clear="searchPending" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="searchPending"><el-icon><Search /></el-icon>{{ $t('搜索') }}</el-button>
              <el-button @click="resetPendingFilter">{{ $t('重置') }}</el-button>
              <el-button @click="loadPendingRequests"><el-icon><Refresh /></el-icon>{{ $t('刷新') }}</el-button>
            </el-form-item>
          </el-form>
        </div>
        <AdaptiveTable border :data="pendingRequests" v-loading="pendingLoading" stripe :header-cell-style="tableHeaderStyle">
          <el-table-column :label="$t('单号')" :width="W(170, 170, 170)">
            <template #default="{ row }">
              <el-button link type="primary" class="req-no" @click="openApproval(row)">{{ row.request_no }}</el-button>
            </template>
          </el-table-column>
          <el-table-column :label="$t('类型')" :width="W(150, 185, 185)">
            <template #default="{ row }">
              <div class="type-cell">
                <span class="type-icon" :style="{ background: flowColor(row.flow_type) }"><el-icon :size="12"><component :is="getIcon(row.icon)" /></el-icon></span>
                <span class="type-name" :title="$t(row.flow_name)">{{ $t(row.flow_name) }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('标题/摘要')" min-width="200" show-overflow-tooltip>
            <template #default="{ row }">{{ getSummary(row) }}</template>
          </el-table-column>
          <el-table-column :label="$t('申请人')" :width="W(130, 145, 145)">
            <template #default="{ row }">
              <div class="applicant-cell">
                <span class="applicant-avatar" :style="{ background: avatarColor(row.applicant_name) }">{{ (row.applicant_name || '-').charAt(0) }}</span>
                <div class="ah-person">
                  <span class="ah-name">{{ row.applicant_name }}</span>
                  <span class="ah-sub">{{ row.applicant_dept || '-' }}</span>
                </div>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('当前审批人')" :width="W(120, 150, 160)" show-overflow-tooltip>
            <template #default="{ row }">
              <span>{{ row.current_approver_name || $t('未配置') }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="$t('申请时间')" :width="W(145, 145, 145)">
            <template #default="{ row }">
              <div class="time-cell">
                <span>{{ row.created_at_formatted }}</span>
                <span class="time-rel">{{ formatRelativeTime(row.created_at) }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('操作')" :width="W(90, 105, 105)" fixed="right" align="center">
            <template #default="{ row }">
              <el-button type="primary" size="small" @click="openApproval(row)">{{ $t('审批') }}</el-button>
            </template>
          </el-table-column>
        </AdaptiveTable>
        <div class="pagination-container" v-if="pendingTotal > 0">
          <el-pagination
            v-model:current-page="pendingPage"
            v-model:page-size="pendingPageSize"
            :page-sizes="[10, 15, 20, 50]"
            layout="sizes, prev, pager, next, total, jumper"
            :total="pendingTotal"
            background
            @current-change="loadPendingRequests"
            @size-change="onPendingSizeChange"
          />
        </div>
        <el-empty v-if="!pendingLoading && pendingRequests.length === 0" :description="$t('暂无待审批')" :image-size="120" />
      </el-tab-pane>

      <!-- 抄送给我 -->
      <el-tab-pane name="cc">
        <template #label>
          <span>{{ $t('抄送给我') }}</span>
          <el-badge v-if="ccUnreadCount > 0" :value="ccUnreadCount" :max="99" class="tab-badge" />
        </template>
        <div class="stat-cards">
          <div
            v-for="card in ccStatCards"
            :key="card.key"
            class="stat-card stat-clickable"
            :class="{ 'stat-active': card.unread ? ccFilter.unread : (!ccFilter.unread && ccFilter.status === card.status) }"
            :style="{ '--card-color': card.color }"
            @click="onCcStatClick(card)"
          >
            <div class="stat-card-bar"></div>
            <div class="stat-icon-wrap" :style="{ background: card.gradient }">
              <el-icon><component :is="card.icon" /></el-icon>
            </div>
            <div class="stat-info">
              <div class="stat-value" :style="{ color: card.color }">{{ card.value }}</div>
              <div class="stat-label">{{ $t(card.label) }}</div>
            </div>
          </div>
        </div>
        <div class="ap-toolbar">
          <el-form :inline="true" @submit.prevent>
            <el-form-item :label="$t('流程类型')">
              <el-select v-model="ccFilter.flow_type" :placeholder="$t('全部')" clearable style="width: 160px" @change="searchCc">
                <el-option v-for="f in flowList" :key="f.flow_type" :label="$t(f.flow_name)" :value="f.flow_type" />
              </el-select>
            </el-form-item>
            <el-form-item :label="$t('状态')">
              <el-select v-model="ccFilter.status" :placeholder="$t('全部')" clearable style="width: 120px" @change="searchCc">
                <el-option :label="$t('审批中')" value="pending" />
                <el-option :label="$t('已通过')" value="approved" />
                <el-option :label="$t('已驳回')" value="rejected" />
                <el-option :label="$t('已撤回')" value="withdrawn" />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-input v-model="ccFilter.keyword" :placeholder="$t('搜索单号/标题')" clearable style="width: 200px" :prefix-icon="Search" @keyup.enter="searchCc" @clear="searchCc" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="searchCc"><el-icon><Search /></el-icon>{{ $t('搜索') }}</el-button>
              <el-button @click="resetCcFilter">{{ $t('重置') }}</el-button>
            </el-form-item>
          </el-form>
        </div>
        <AdaptiveTable border :data="ccRequests" v-loading="ccLoading" stripe :header-cell-style="tableHeaderStyle">
          <el-table-column :label="$t('单号')" :width="W(180, 180, 180)">
            <template #default="{ row }">
              <span class="cc-no-wrap">
                <span v-if="Number(row.is_read) === 0" class="cc-dot"></span>
                <el-button link type="primary" class="req-no" @click="viewCcDetail(row)">{{ row.request_no }}</el-button>
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="$t('类型')" :width="W(150, 185, 185)">
            <template #default="{ row }">
              <div class="type-cell">
                <span class="type-icon" :style="{ background: flowColor(row.flow_type) }"><el-icon :size="12"><component :is="getIcon(row.icon)" /></el-icon></span>
                <span class="type-name" :title="$t(row.flow_name)">{{ $t(row.flow_name) }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('标题/摘要')" min-width="200" show-overflow-tooltip>
            <template #default="{ row }">{{ getSummary(row) }}</template>
          </el-table-column>
          <el-table-column :label="$t('申请人')" :width="W(130, 145, 145)">
            <template #default="{ row }">
              <div class="applicant-cell">
                <span class="applicant-avatar" :style="{ background: avatarColor(row.applicant_name) }">{{ (row.applicant_name || '-').charAt(0) }}</span>
                <div class="ah-person">
                  <span class="ah-name">{{ row.applicant_name }}</span>
                  <span class="ah-sub">{{ row.applicant_dept || '-' }}</span>
                </div>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('状态')" :width="W(135, 150, 155)">
            <template #default="{ row }">
              <div class="status-cell">
                <el-tag :type="getStatusType(row.status)" size="small">{{ getStatusText(row.status) }}</el-tag>
                <span class="status-progress">{{ flowProgressText(row) }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('申请时间')" :width="W(145, 145, 145)">
            <template #default="{ row }">
              <div class="time-cell">
                <span>{{ row.created_at_formatted }}</span>
                <span class="time-rel">{{ formatRelativeTime(row.created_at) }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('操作')" :width="W(90, 105, 105)" fixed="right" align="center">
            <template #default="{ row }">
              <el-button link type="primary" @click="viewCcDetail(row)">{{ $t('详情') }}</el-button>
            </template>
          </el-table-column>
        </AdaptiveTable>
        <div class="pagination-container" v-if="ccTotal > 0">
          <el-pagination
            v-model:current-page="ccPage"
            v-model:page-size="ccPageSize"
            :page-sizes="[10, 15, 20, 50]"
            layout="sizes, prev, pager, next, total, jumper"
            :total="ccTotal"
            background
            @current-change="loadCcRequests"
            @size-change="onCcSizeChange"
          />
        </div>
        <el-empty v-if="!ccLoading && ccRequests.length === 0" :description="$t('暂无抄送')" :image-size="120" />
      </el-tab-pane>

      <!-- 审批设置（仅管理员可见）-->
      <el-tab-pane v-if="isAdmin" :label="$t('审批设置')" name="settings">
        <div class="settings-container">
          <el-alert
            :title="$t('审批设置说明')"
            type="info"
            :closable="false"
            show-icon
            style="margin-bottom: 20px"
          >
            <template #default>
              <div>{{ $t('为每个审批流程配置多级审批人。审批人必须从人员档案中已开通账号的人员中选择。') }}</div>
            </template>
          </el-alert>

          <AdaptiveTable border :data="flowList" v-loading="settingsLoading" stripe>
            <el-table-column :label="$t('流程名称')" width="200">
              <template #default="{ row }">
                <div class="flow-info">
                  <el-icon :size="20" style="margin-right: 8px;"><component :is="getIcon(row.icon)" /></el-icon>
                  <span>{{ $t(row.flow_name) }}</span>
                </div>
              </template>
            </el-table-column>
            <el-table-column :label="$t('流程说明')" min-width="200">
              <template #default="{ row }">{{ row.description || '-' }}</template>
            </el-table-column>
            <el-table-column :label="$t('审批层级')" width="150">
              <template #default="{ row }">
                <el-tag type="info" size="small">{{ $t('{n} 级', { n: getFlowApproverCount(row.id) }) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column :label="$t('抄送人')" width="150">
              <template #default="{ row }">
                <el-tag type="success" size="small" v-if="getFlowCcCount(row.id) > 0">{{ $t('{n} 人', { n: getFlowCcCount(row.id) }) }}</el-tag>
                <span v-else style="color: #909399;">{{ $t('未设置') }}</span>
              </template>
            </el-table-column>
            <el-table-column :label="$t('操作')" width="200" align="center" fixed="right">
              <template #default="{ row }">
                <el-button type="primary" link @click="openApproverSettings(row)">
                  <el-icon><Setting /></el-icon> {{ $t('设置审批人') }}
                </el-button>
                <el-button type="success" link @click="openCcSettings(row)">
                  <el-icon><Plus /></el-icon> {{ $t('设置抄送人') }}
                </el-button>
              </template>
            </el-table-column>
          </AdaptiveTable>
        </div>
      </el-tab-pane>
    </el-tabs>

    <!-- 审批人设置对话框 -->
    <el-dialog
      v-model="showApproverDialog"
      :title="$t('设置审批人') + ' - ' + $t(currentFlowForSettings?.flow_name || '')"
      width="800px"
      :close-on-click-modal="false"
    >
      <div v-if="currentFlowForSettings" class="approver-settings">
        <el-alert
          :title="$t('当前流程：') + $t(currentFlowForSettings.flow_name)"
          type="info"
          :closable="false"
          show-icon
          style="margin-bottom: 20px"
        />

        <div class="approver-levels">
          <div v-for="(level, index) in approverLevels" :key="index" class="approver-level-card">
            <div class="level-header">
              <div class="level-title">
                <el-tag type="primary" size="large">{{ $t('第 {n} 级审批', { n: index + 1 }) }}</el-tag>
                <el-button
                  v-if="approverLevels.length > 1"
                  type="danger"
                  link
                  @click="removeApproverLevel(index)"
                >
                  <el-icon><Delete /></el-icon> {{ $t('删除') }}
                </el-button>
              </div>
            </div>

            <div class="level-approvers">
              <div v-for="(approver, aIndex) in level.approvers" :key="aIndex" class="approver-item">
                <el-select
                  v-model="approver.approver_id"
                  :placeholder="$t('选择审批人')"
                  filterable
                  style="width: 300px"
                  @change="(val) => handleApproverChange(level, aIndex, val)"
                >
                  <el-option
                    v-for="person in availableApprovers"
                    :key="person.id"
                    :label="`${person.name} (${person.department || $t('无部门')})`"
                    :value="person.id"
                  />
                </el-select>
                <el-button
                  type="danger"
                  link
                  @click="removeApprover(level, aIndex)"
                  :disabled="level.approvers.length === 1"
                >
                  <el-icon><Delete /></el-icon>
                </el-button>
              </div>
              <el-button type="primary" link @click="addApprover(level)" style="margin-top: 8px;">
                <el-icon><Plus /></el-icon> {{ $t('添加审批人') }}
              </el-button>
            </div>
          </div>

          <el-button
            type="primary"
            @click="addApproverLevel"
            style="margin-top: 16px; width: 100%;"
          >
            <el-icon><Plus /></el-icon> {{ $t('添加审批级别') }}
          </el-button>
        </div>
      </div>

      <template #footer>
        <el-button @click="showApproverDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="saveApproverSettings" :loading="savingApprovers">{{ $t('保存设置') }}</el-button>
      </template>
    </el-dialog>

    <!-- 抄送人设置对话框 -->
    <el-dialog
      v-model="showCcDialog"
      :title="$t('设置抄送人') + ' - ' + $t(currentFlowForCc?.flow_name || '')"
      width="600px"
      :close-on-click-modal="false"
    >
      <div v-if="currentFlowForCc" class="cc-settings">
        <el-alert
          :title="$t('当前流程：') + $t(currentFlowForCc.flow_name)"
          type="info"
          :closable="false"
          show-icon
          style="margin-bottom: 20px"
        />

        <div class="cc-list">
          <div v-for="(cc, index) in ccUsersList" :key="index" class="cc-item">
            <el-select
              v-model="cc.cc_id"
              :placeholder="$t('选择抄送人')"
              filterable
              style="width: 300px"
              @change="(val) => handleCcChange(index, val)"
            >
              <el-option
                v-for="person in availableApprovers"
                :key="person.id"
                :label="`${person.name} (${person.department || $t('无部门')})`"
                :value="person.id"
              />
            </el-select>
            <el-button
              type="danger"
              link
              @click="removeCcUser(index)"
            >
              <el-icon><Delete /></el-icon>
            </el-button>
          </div>
          <el-button type="primary" link @click="addCcUser" style="margin-top: 8px;">
            <el-icon><Plus /></el-icon> {{ $t('添加抄送人') }}
          </el-button>
        </div>
      </div>

      <template #footer>
        <el-button @click="showCcDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="saveCcSettings" :loading="savingCc">{{ $t('保存设置') }}</el-button>
      </template>
    </el-dialog>

    <!-- 发起申请表单对话框 -->
    <el-dialog
      v-model="showFormDialog"
      :title="$t(resubmitFrom ? '重新发起' : '发起审批') + ' - ' + $t(currentFlow?.flow_name || '')"
      :width="currentFlow?.flow_type === 'payment' || currentFlow?.flow_type === 'equipment_purchase' ? '1150px' : '800px'"
      :top="currentFlow?.flow_type === 'payment' || currentFlow?.flow_type === 'equipment_purchase' ? '5vh' : currentFlow?.flow_type === 'expense_reimburse' ? '6vh' : '15vh'"
      :close-on-click-modal="false"
      @closed="resubmitFrom = null"
    >
      <el-alert
        v-if="resubmitFrom"
        type="warning"
        :closable="false"
        show-icon
        style="margin-bottom: 16px"
        :title="$t('原单据 {no} {status}，请修改后重新提交（将生成新单号并重新发起审批）', { no: resubmitFrom.request_no, status: resubmitFrom.status === 'rejected' ? $t('已被驳回') : $t('已撤回') })"
        :description="resubmitFrom.reject_comment ? ($t('驳回意见：') + resubmitFrom.reject_comment) : ''"
      />
      <!-- 请假申请：假期余额展示 -->
      <div v-if="currentFlow?.flow_type === 'leave'" class="leave-balance-bar">
        <span class="leave-balance-title">{{ $t('我的假期余额：') }}</span>
        <template v-if="leaveBalances.length > 0">
          <el-tag
            v-for="b in leaveBalances"
            :key="b.leave_type"
            :type="formData.leave_type === b.leave_type ? 'primary' : 'info'"
            :effect="formData.leave_type === b.leave_type ? 'dark' : 'plain'"
            class="leave-balance-tag"
          >
            <template v-if="b.unlimited">{{ $t('{type} 不限天数（已用 {used}，按扣除比例扣薪）', { type: b.leave_type, used: b.used }) }}</template>
            <template v-else>{{ b.leave_type }} {{ b.used }} / {{ b.quota }} {{ $t('天') }}</template>
          </el-tag>
        </template>
        <span v-else class="leave-balance-empty">{{ $t('未关联人员档案或无假期额度，请联系管理员配置') }}</span>
      </div>
      <el-alert
        v-if="leaveInsufficientTip"
        type="error"
        :closable="false"
        show-icon
        :title="leaveInsufficientTip"
        style="margin-bottom: 12px"
      />
      <div :class="{ 'expense-compact': currentFlow?.flow_type === 'expense_reimburse', 'payment-designed': currentFlow?.flow_type === 'payment', 'purchase-designed': currentFlow?.flow_type === 'equipment_purchase' }">
      <el-form :model="formData" :rules="formRules" ref="formRef" label-width="120px" v-if="currentFlow">
        <!-- 设备付款申请单：分区式布局（合同模糊匹配 + 设备分配工作台 + 说明附件） -->
        <div v-if="currentFlow?.flow_type === 'payment'" class="payment-form">
          <div class="pf-section">
            <div class="pf-head"><span class="pf-step">1</span><span class="pf-title">{{ $t('付款信息') }}</span></div>
            <el-row :gutter="16">
              <el-col :span="10">
                <el-form-item :label="$t('合同编号')" prop="contract_no" required label-width="auto">
                  <el-autocomplete
                    v-model="formData.contract_no"
                    :fetch-suggestions="queryContractSuggestions"
                    :placeholder="$t('输入合同编号模糊搜索')"
                    clearable
                    style="width: 100%"
                    @select="onContractSelect"
                    @keyup.enter="onContractEnter"
                    @clear="onContractClear"
                  >
                    <template #default="{ item }">
                      <div class="contract-sug">
                        <span class="contract-sug-no">{{ item.value }}</span>
                        <span class="contract-sug-count">{{ item.count }} {{ $t('台设备') }}</span>
                      </div>
                    </template>
                  </el-autocomplete>
                </el-form-item>
              </el-col>
              <el-col :span="7">
                <el-form-item :label="$t('付款日期')" prop="payment_date" required label-width="auto">
                  <el-date-picker v-model="formData.payment_date" type="date" :placeholder="$t('选择日期')" style="width: 100%" format="YYYY-MM-DD" value-format="YYYY-MM-DD" />
                </el-form-item>
              </el-col>
              <el-col :span="7">
                <el-form-item :label="$t('还款总金额 (Rp)')" prop="total_amount" required label-width="auto">
                  <el-input-number v-model="formData.total_amount" :precision="2" :min="0" :controls="false" style="width: 100%" />
                </el-form-item>
              </el-col>
            </el-row>
          </div>

          <div class="pf-section">
            <div class="pf-head">
              <span class="pf-step">2</span><span class="pf-title">{{ $t('设备还款明细') }}</span>
              <div class="pf-head-right">
                <el-tag v-if="loadedContractNo" size="small" effect="plain" type="primary">{{ loadedContractNo }} · {{ paymentEquipments.length }} {{ $t('台设备') }}</el-tag>
                <el-button size="small" :icon="Refresh" :disabled="!formData.contract_no" :loading="contractLoading" @click="loadContractEquipments">{{ $t('重新加载') }}</el-button>
              </div>
            </div>
            <template v-if="paymentEquipments.length > 0">
              <div class="pf-stats">
                <div class="pf-stat">
                  <span class="pf-stat-label">{{ $t('设备总欠款合计') }}</span>
                  <strong>Rp {{ fmtMoney(paymentStats.owed) }}</strong>
                </div>
                <div class="pf-stat">
                  <span class="pf-stat-label">{{ $t('当前逾期合计') }}</span>
                  <strong :class="{ 'overdue-text': paymentStats.overdue > 0 }">Rp {{ fmtMoney(paymentStats.overdue) }}</strong>
                </div>
                <div class="pf-stat">
                  <span class="pf-stat-label">{{ $t('当月该还合计') }}</span>
                  <strong>Rp {{ fmtMoney(paymentStats.curDue) }}</strong>
                </div>
                <div class="pf-stat" :class="paymentMatched ? 'ok' : (Number(formData.total_amount) > 0 ? 'bad' : '')">
                  <span class="pf-stat-label">{{ $t('已分配金额') }}</span>
                  <strong>Rp {{ fmtMoney(totalPaymentAmount) }}</strong>
                  <em v-if="Number(formData.total_amount) > 0 && !paymentMatched">{{ $t('差额') }} Rp {{ fmtMoney(paymentDiff) }}</em>
                </div>
                <el-tag v-if="paymentMatched" type="success" size="small" effect="dark">{{ $t('金额匹配') }}</el-tag>
                <el-tag v-else-if="Number(formData.total_amount) > 0" type="danger" size="small" effect="dark">{{ $t('金额不匹配') }}</el-tag>
              </div>
              <div class="pf-toolbar">
                <span class="pf-toolbar-label">{{ $t('分配方式') }}</span>
                <el-button size="small" @click="allocateEvenly">{{ $t('平均分配') }}</el-button>
                <el-button size="small" @click="allocateByCurDue">{{ $t('按当月该还分配') }}</el-button>
                <el-button size="small" @click="allocateByOwed">{{ $t('按欠款比例分配') }}</el-button>
                <el-button size="small" @click="clearAllocation">{{ $t('清零') }}</el-button>
              </div>
              <AdaptiveTable stripe :data="paymentEquipments" size="small" border class="pf-table" :max-height="230">
                <el-table-column :label="$t('设备编码')" prop="equipment_id" width="120" />
                <el-table-column :label="$t('型号')" prop="model" min-width="180" show-overflow-tooltip />
                <el-table-column :label="$t('设备总欠款')" min-width="130" align="right">
                  <template #default="{ row }"><span class="amount-nowrap">Rp {{ fmtMoney(repayInfo(row.id)?.owed) }}</span></template>
                </el-table-column>
                <el-table-column :label="$t('当前逾期金额')" min-width="140" align="right">
                  <template #default="{ row }">
                    <span class="amount-nowrap" :class="{ 'overdue-text': (repayInfo(row.id)?.overdue_amount || 0) > 0 }">Rp {{ fmtMoney(repayInfo(row.id)?.overdue_amount) }}</span>
                  </template>
                </el-table-column>
                <el-table-column :label="$t('当月该还金额')" min-width="130" align="right">
                  <template #default="{ row }"><span class="amount-nowrap">Rp {{ fmtMoney(repayInfo(row.id)?.cur_month_due) }}</span></template>
                </el-table-column>
                <el-table-column :label="$t('分配金额（Rp）')" min-width="160">
                  <template #default="{ row, $index }">
                    <el-input-number v-model="paymentEquipments[$index].amount" :precision="2" :min="0" :controls="false" size="small" style="width: 100%" />
                  </template>
                </el-table-column>
                <el-table-column :label="$t('操作')" width="100" align="center">
                  <template #default="{ row, $index }">
                    <el-button link type="primary" size="small" :title="$t('按当月该还填充')" @click="fillRowCurDue(row)">{{ $t('填充') }}</el-button>
                    <el-button link type="danger" size="small" @click="paymentEquipments.splice($index, 1)">{{ $t('删除') }}</el-button>
                  </template>
                </el-table-column>
              </AdaptiveTable>
            </template>
            <el-empty v-else :description="$t('选择合同编号后自动加载设备')" :image-size="60" />
          </div>

          <div class="pf-section">
            <div class="pf-head"><span class="pf-step">3</span><span class="pf-title">{{ $t('说明与附件') }}</span></div>
            <template v-for="field in paymentDocFields" :key="field.field">
              <el-form-item :label="$t(field.label)" :prop="field.field" :required="field.required">
                <AttachmentManager v-if="field.type === 'upload'" v-model="formData[field.field]" />
                <el-input v-else-if="field.type === 'textarea'" v-model="formData[field.field]" type="textarea" :rows="2" :placeholder="$t(field.label)" />
                <el-input v-else v-model="formData[field.field]" :placeholder="$t(field.label)" />
              </el-form-item>
            </template>
            <el-form-item :label="$t('备注')">
              <el-input v-model="formRemark" type="textarea" :rows="1" :placeholder="$t('可选备注信息')" />
            </el-form-item>
          </div>
        </div>
        <!-- 设备采购申请单：分区式布局（采购信息/设备信息/价格付款/归属说明） -->
        <div v-else-if="currentFlow?.flow_type === 'equipment_purchase'" class="purchase-form">
          <div class="pf-section">
            <div class="pf-head">
              <span class="pf-step">1</span><span class="pf-title">{{ $t('采购信息') }}</span>
              <div class="pf-head-right">
                <el-tag v-if="purchaseIdExists" type="warning" size="small" effect="plain">{{ $t('该编码已存在，审批通过后将更新现有档案') }}</el-tag>
              </div>
            </div>
            <el-row :gutter="16">
              <el-col :span="8">
                <el-form-item :label="$t('申请日期')" prop="apply_date" required label-width="auto">
                  <el-date-picker v-model="formData.apply_date" type="date" :placeholder="$t('选择日期')" style="width: 100%" format="YYYY-MM-DD" value-format="YYYY-MM-DD" />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item :label="$t('采购日期')" prop="purchase_date" label-width="auto">
                  <el-date-picker v-model="formData.purchase_date" type="date" :placeholder="$t('选择日期')" style="width: 100%" format="YYYY-MM-DD" value-format="YYYY-MM-DD" />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item :label="$t('采购合同编号')" prop="purchase_contract_no" label-width="auto">
                  <el-input v-model="formData.purchase_contract_no" :placeholder="$t('采购合同编号')" />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item :label="$t('设备编码')" prop="equipment_id" required label-width="auto">
                  <el-input v-model="formData.equipment_id" :placeholder="$t('设备编码')" />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item :label="$t('设备类型')" prop="equipment_type_id" required label-width="auto">
                  <el-select v-model="formData.equipment_type_id" style="width: 100%" filterable :placeholder="$t('设备类型')">
                    <el-option v-for="t in equipmentTypeOptions" :key="t.id" :label="dictText(t.type_name)" :value="t.id" />
                  </el-select>
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item :label="$t('数量')" prop="quantity" required label-width="auto">
                  <el-input-number v-model="formData.quantity" :min="1" :precision="0" :controls="false" style="width: 100%" />
                </el-form-item>
              </el-col>
            </el-row>
          </div>

          <div class="pf-section">
            <div class="pf-head"><span class="pf-step">2</span><span class="pf-title">{{ $t('设备信息') }}</span></div>
            <el-row :gutter="16">
              <el-col :span="8">
                <el-form-item :label="$t('型号')" prop="model" required label-width="auto">
                  <el-input v-model="formData.model" :placeholder="$t('型号')" />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item :label="$t('品牌')" prop="brand" required label-width="auto">
                  <el-input v-model="formData.brand" :placeholder="$t('品牌')" />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item :label="$t('规格/吨位')" prop="tonnage" label-width="auto">
                  <el-input v-model="formData.tonnage" :placeholder="$t('规格/吨位')" />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item :label="$t('生产年份')" prop="production_year" label-width="auto">
                  <el-date-picker v-model="formData.production_year" type="year" :placeholder="$t('生产年份')" style="width: 100%" format="YYYY" value-format="YYYY" />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item :label="$t('车辆识别代号')" prop="vin_number" label-width="auto">
                  <el-input v-model="formData.vin_number" :placeholder="$t('车辆识别代号')" />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item :label="$t('发动机编号')" prop="engine_number" label-width="auto">
                  <el-input v-model="formData.engine_number" :placeholder="$t('发动机编号')" />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item :label="$t('底盘号')" prop="chassis_number" label-width="auto">
                  <el-input v-model="formData.chassis_number" :placeholder="$t('底盘号')" />
                </el-form-item>
              </el-col>
            </el-row>
          </div>

          <div class="pf-section">
            <div class="pf-head">
              <span class="pf-step">3</span><span class="pf-title">{{ $t('价格与付款') }}</span>
              <div class="pf-head-right">
                <el-tag v-if="purchaseOverDown" type="danger" size="small" effect="dark">{{ $t('首付超出总价') }}</el-tag>
              </div>
            </div>
            <el-row :gutter="16">
              <el-col :span="6">
                <el-form-item :label="$t('设备总价 (Rp)')" prop="total_price" label-width="auto">
                  <el-input-number v-model="formData.total_price" :precision="2" :min="0" :controls="false" style="width: 100%" />
                </el-form-item>
              </el-col>
              <el-col :span="6">
                <el-form-item :label="$t('首付金额 (Rp)')" prop="down_payment" label-width="auto">
                  <el-input-number v-model="formData.down_payment" :precision="2" :min="0" :controls="false" style="width: 100%" />
                </el-form-item>
              </el-col>
              <el-col :span="6">
                <el-form-item :label="$t('每期付款金额 (Rp)')" prop="monthly_payment" label-width="auto">
                  <el-input-number v-model="formData.monthly_payment" :precision="2" :min="0" :controls="false" style="width: 100%" />
                </el-form-item>
              </el-col>
              <el-col :span="6">
                <el-form-item :label="$t('还款方式')" prop="repayment_method" label-width="auto">
                  <el-select v-model="formData.repayment_method" style="width: 100%" clearable :placeholder="$t('还款方式')">
                    <el-option :label="$t('按月付')" value="按月付" />
                    <el-option :label="$t('按季付')" value="按季付" />
                  </el-select>
                </el-form-item>
              </el-col>
            </el-row>
          </div>

          <div class="pf-section">
            <div class="pf-head"><span class="pf-step">4</span><span class="pf-title">{{ $t('归属与说明') }}</span></div>
            <el-row :gutter="16">
              <el-col :span="12">
                <el-form-item :label="$t('存放位置/项目')" prop="location" label-width="auto">
                  <el-input v-model="formData.location" :placeholder="$t('存放位置/项目')" />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item :label="$t('客户')" prop="customer" label-width="auto">
                  <el-input v-model="formData.customer" :placeholder="$t('客户')" />
                </el-form-item>
              </el-col>
            </el-row>
            <el-form-item :label="$t('采购原因')" prop="reason" required>
              <el-input v-model="formData.reason" type="textarea" :rows="2" :placeholder="$t('采购原因')" />
            </el-form-item>
            <el-form-item :label="$t('备注')" prop="remarks">
              <el-input v-model="formData.remarks" type="textarea" :rows="2" :placeholder="$t('备注')" />
            </el-form-item>
            <el-form-item :label="$t('报价单/附件')" prop="attachments">
              <AttachmentManager v-model="formData.attachments" />
            </el-form-item>
          </div>
        </div>
        <!-- 动态渲染表单字段：紧凑字段一行两个，上传/文本域等占整行 -->
        <el-row :gutter="16" v-else>
        <template v-for="field in renderSchema" :key="field.field">
          <el-col :span="fieldSpan(field)" v-if="shouldShowField(field)">
          <el-form-item
            :prop="field.field"
            :required="isRequired(field)"
          >
            <!-- 标签：schema 带 help 的字段旁加问号 hover 说明（如开票归属月份单月/跨月口径） -->
            <template #label>
              <span class="form-label">{{ $t(field.label) }}
                <el-tooltip v-if="field.help" placement="top" :content="$t(field.help)">
                  <el-icon class="label-help"><QuestionFilled /></el-icon>
                </el-tooltip>
              </span>
            </template>
            <el-select v-if="field.field === 'equipment_type_id'" v-model="formData[field.field]" style="width: 100%" filterable>
              <el-option v-for="t in equipmentTypeOptions" :key="t.id" :label="dictText(t.type_name)" :value="t.id" />
            </el-select>
            <el-input v-else-if="field.type === 'input'" v-model="formData[field.field]" :placeholder="$t(field.label)" />

            <!-- 数字输入 -->
            <el-input-number
              v-else-if="field.type === 'number'"
              v-model="formData[field.field]"
              :precision="2"
              :min="0"
              :disabled="field.field === 'amount' && isTravelExpense"
              style="width: 100%"
              :placeholder="$t(field.label)"
            />

            <!-- 文本域 -->
            <el-input v-else-if="field.type === 'textarea'" v-model="formData[field.field]" type="textarea" :rows="currentFlow?.flow_type === 'expense_reimburse' ? 2 : 3" :placeholder="$t(field.label)" />

            <!-- 日期 -->
            <el-date-picker
              v-else-if="field.type === 'date'"
              v-model="formData[field.field]"
              type="date"
              :placeholder="$t('选择日期')"
              style="width: 100%"
              format="YYYY-MM-DD"
              value-format="YYYY-MM-DD"
            />

            <!-- 日期时间 -->
            <el-date-picker
              v-else-if="field.type === 'datetime'"
              v-model="formData[field.field]"
              type="datetime"
              :placeholder="$t('选择日期时间')"
              style="width: 100%"
              format="YYYY-MM-DD HH:mm"
              value-format="YYYY-MM-DD HH:mm:ss"
            />

            <!-- 费用报销：支出类别/费用类型以字典管理为准，parent_value 联动 -->
            <el-select
              v-else-if="field.type === 'select' && field.field === 'expense_category' && currentFlow?.flow_type === 'expense_reimburse'"
              v-model="formData[field.field]"
              style="width: 100%"
              @change="onExpenseCategoryChange"
            >
              <el-option v-for="opt in expenseCategoryOpts" :key="opt.value" :label="$t(opt.label)" :value="opt.value" />
            </el-select>
            <el-select
              v-else-if="field.type === 'select' && field.field === 'expense_type' && currentFlow?.flow_type === 'expense_reimburse'"
              v-model="formData[field.field]"
              style="width: 100%"
              filterable
              @change="onExpenseTypeChange"
            >
              <el-option v-for="opt in expenseTypeFilteredOpts" :key="opt.value" :label="$t(opt.label)" :value="opt.value" />
            </el-select>

            <!-- 费用报销：报销人员（关联人员档案，年度费用汇总依据） -->
            <el-select
              v-else-if="field.type === 'select_personnel'"
              v-model="formData[field.field]"
              style="width: 100%"
              filterable
              clearable
              :placeholder="$t('选择报销人员')"
            >
              <el-option v-for="p in activePersonnelOptions" :key="p.id" :label="`${p.name} (${p.employee_id})`" :value="p.id" />
            </el-select>

            <TravelItemsEditor v-else-if="field.type === 'travel_items'" v-model="formData.travel_items" />

            <!-- 下拉选择 -->
            <el-select v-else-if="field.type === 'select'" v-model="formData[field.field]" style="width: 100%">
              <el-option v-for="opt in (field.options || [])" :key="opt" :label="$t(opt)" :value="opt" />
            </el-select>

            <!-- 项目选择（开票申请：选中后自动带出项目档案客户名称） -->
            <el-select v-else-if="field.type === 'select_project'" v-model="formData[field.field]" style="width: 100%" filterable @change="(val: any) => onProjectFieldChange(field, val)">
              <el-option v-for="p in projectOptions" :key="p.id" :label="p.project_name" :value="p.id" />
            </el-select>

            <!-- 合同选择 -->
            <el-select v-else-if="field.type === 'select_contract'" v-model="formData[field.field]" style="width: 100%" filterable>
              <el-option v-for="c in contractOptions" :key="c.id" :label="c.contract_no" :value="c.id" />
            </el-select>

            <!-- 附件上传：与设备档案一致（拖拽上传/缩略图/预览/下载/删除） -->
            <AttachmentManager v-else-if="field.type === 'upload'" v-model="formData[field.field]" />
          </el-form-item>
          </el-col>
        </template>
        </el-row>

        <!-- 跨月结算：区间校验与按天数比例拆分预览（仅开票申请且归属月份=跨月） -->
        <el-alert
          v-if="crossMonthState"
          :type="crossMonthState.status === 'ok' ? 'info' : crossMonthState.status === 'invalid' ? 'error' : 'warning'"
          :closable="false"
          show-icon
          style="margin-bottom: 10px"
        >
          <template #title>
            <span v-if="crossMonthState.status === 'incomplete'">{{ $t('请填写结算起止日期，系统将按区间天数比例把开票金额拆分到两个月') }}</span>
            <span v-else-if="crossMonthState.status === 'invalid'">{{ crossMonthState.message }}</span>
            <span v-else>{{ $t('拆分预览：{m1}（{d1} 天）→ {a1} ｜ {m2}（{d2} 天）→ {a2}（按天数比例，尾差归后月）', { m1: crossMonthState.m1, d1: crossMonthState.d1, a1: 'Rp ' + crossMonthState.a1.toLocaleString(), m2: crossMonthState.m2, d2: crossMonthState.d2, a2: 'Rp ' + crossMonthState.a2.toLocaleString() }) }}</span>
          </template>
        </el-alert>

        <el-form-item :label="$t('备注')" v-if="currentFlow?.flow_type !== 'payment' && currentFlow?.flow_type !== 'equipment_purchase'">
          <el-input v-model="formRemark" type="textarea" :rows="currentFlow?.flow_type === 'expense_reimburse' ? 1 : 2" :placeholder="$t('可选备注信息')" />
        </el-form-item>
      </el-form>
      <!-- 费用报销：粘贴信息一键智能识别 -->
      <ExpenseRecognizePanel
        v-if="currentFlow?.flow_type === 'expense_reimburse'"
        :key="formSession"
        :type-options="expenseTypeValues"
        :category-options="expenseCategoryValues"
        :type-category-map="expenseTypeCategoryMap"
        :projects="projectOptions"
        @fill="onRecognizeFill"
      />
      </div>
      <template #footer>
        <el-button @click="showFormDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitRequest" :loading="submitting">{{ resubmitFrom ? $t('重新提交申请') : $t('提交申请') }}</el-button>
      </template>
    </el-dialog>

    <!-- 批量请假对话框（仅管理员） -->
    <el-dialog v-model="showBatchLeaveDialog" :title="$t('批量请假')" width="1080px" :close-on-click-modal="false">
      <el-alert v-if="resubmitFrom" type="warning" :closable="false" show-icon style="margin-bottom: 10px"
        :title="$t('原单据 {no} {status}，修改后重新提交将生成新单号重新发起审批', { no: resubmitFrom.request_no, status: resubmitFrom.status === 'rejected' ? $t('已被驳回') : $t('已撤回') })"
        :description="resubmitFrom.reject_comment ? ($t('驳回意见：') + resubmitFrom.reject_comment) : ''" />
      <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px"
        :title="$t('管理员统一录入多人请假信息')" />
      <AdaptiveTable stripe :data="batchLeaveItems" border size="small" style="width: 100%">
        <el-table-column :label="$t('人员')" min-width="150">
          <template #default="{ row }">
            <el-select
              v-model="row.personnel_id"
              filterable allow-create default-first-option
              :filter-method="(q: string) => batchPersonFilter = q"
              :reserve-keyword="false"
              :placeholder="$t('选择或输入人员（支持拼音/工号模糊匹配）')"
              style="width: 100%"
              @change="(v: any) => handleBatchPersonChange(row, v)"
              @visible-change="(open: boolean) => { if (!open) batchPersonFilter = '' }"
            >
              <el-option
                v-for="p in filteredBatchPersonnelOptions"
                :key="p.id" :label="`${p.name}（${p.employee_id}）`" :value="p.id"
              />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column :label="$t('假期类型')" width="105">
          <template #default="{ row }">
            <el-select v-model="row.leave_type" style="width: 100%" @change="handleBatchTypeChange(row)">
              <el-option :label="$t('福利假')" value="福利假" />
              <el-option :label="$t('事假')" value="事假" />
              <el-option :label="$t('病假')" value="病假" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column :label="$t('开始日期')" width="135">
          <template #default="{ row }">
            <el-date-picker v-model="row.start_date" type="date" value-format="YYYY-MM-DD" :placeholder="$t('可选')" clearable style="width: 100%" @change="calcBatchDays(row)" />
          </template>
        </el-table-column>
        <el-table-column :label="$t('结束日期')" width="135">
          <template #default="{ row }">
            <el-date-picker v-model="row.end_date" type="date" value-format="YYYY-MM-DD" :placeholder="$t('可选')" clearable style="width: 100%" @change="calcBatchDays(row)" />
          </template>
        </el-table-column>
        <el-table-column :label="$t('天数')" width="80">
          <template #default="{ row }">
            <el-input-number v-model="row.days" :min="0.5" :max="365" :step="0.5" :precision="1" :controls="false" style="width: 100%" />
          </template>
        </el-table-column>
        <el-table-column :label="$t('福利假 已用/共')" width="105" align="center">
          <template #default="{ row }">
            <span v-if="batchBalanceMap[row.personnel_id]">{{ batchBalanceMap[row.personnel_id].used }} / {{ batchBalanceMap[row.personnel_id].quota }}</span>
            <span v-else style="color: #c0c4cc">-</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('扣除比例(%)')" width="110">
          <template #default="{ row }">
            <el-input-number v-if="row.leave_type !== '福利假'" v-model="row.salary_deduct_percent" :min="0" :max="100" :controls="false" style="width: 100%" placeholder="0-100" />
            <el-tag v-else size="small" type="success">{{ $t('不扣薪') }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="55" align="center">
          <template #default="{ $index }">
            <el-button link type="danger" @click="batchLeaveItems.splice($index, 1)">{{ $t('删除') }}</el-button>
          </template>
        </el-table-column>
      </AdaptiveTable>
      <div style="margin-top: 12px">
        <el-button @click="addBatchLeaveRow()">{{ $t('＋ 添加一行') }}</el-button>
        <span style="margin-left: 12px; font-size: 12px; color: #909399">{{ $t('共 {n} 条；事假/病假必须设置扣除比例（0=不扣薪）', { n: batchLeaveItems.length }) }}</span>
      </div>
      <div style="margin-top: 16px; display: flex; align-items: flex-start; gap: 8px">
        <span style="font-size: 13px; color: #606266; white-space: nowrap; line-height: 32px">{{ $t('批量说明') }}</span>
        <el-input v-model="batchLeaveRemark" type="textarea" :rows="2" :placeholder="$t('可选')" style="flex: 1" />
      </div>
      <template #footer>
        <el-button @click="showBatchLeaveDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="submitting" @click="submitBatchLeave">{{ $t('统一提交审批') }}</el-button>
      </template>
    </el-dialog>

    <!-- 批量报销对话框：表格化一行一条报销 -->
    <el-dialog v-model="showBatchExpenseDialog" :title="$t('批量报销')" width="1180px" :close-on-click-modal="false">
      <el-alert v-if="resubmitFrom" type="warning" :closable="false" show-icon style="margin-bottom: 10px"
        :title="$t('原单据 {no} {status}，修改后重新提交将生成新单号重新发起审批', { no: resubmitFrom.request_no, status: resubmitFrom.status === 'rejected' ? $t('已被驳回') : $t('已撤回') })"
        :description="resubmitFrom.reject_comment ? ($t('驳回意见：') + resubmitFrom.reject_comment) : ''" />
      <el-alert type="info" :closable="false" show-icon style="margin-bottom: 12px"
        :title="$t('一行一条报销；终审通过后逐行自动归档到支出明细')" />
      <AdaptiveTable stripe :data="batchExpenseItems" border size="small" style="width: 100%">
        <el-table-column type="index" :label="$t('序号')" width="50" align="center" />
        <el-table-column :label="$t('费用日期')" width="150">
          <template #default="{ row }">
            <el-date-picker v-model="row.expense_date" type="date" value-format="YYYY-MM-DD" :placeholder="$t('费用日期')" style="width: 100%" />
          </template>
        </el-table-column>
        <el-table-column :label="$t('支出类别')" width="125">
          <template #default="{ row }">
            <el-select v-model="row.expense_category" style="width: 100%" @change="onBatchExpenseCategoryChange(row)">
              <el-option v-for="opt in expenseCategoryOpts" :key="opt.value" :label="$t(opt.label)" :value="opt.value" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column :label="$t('费用类型')" width="140">
          <template #default="{ row }">
            <el-select v-model="row.expense_type" filterable style="width: 100%" :placeholder="$t('费用类型')" @change="onBatchExpenseTypeChange(row)">
              <el-option v-for="opt in batchExpenseTypeOpts(row)" :key="opt.value" :label="$t(opt.label)" :value="opt.value" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column :label="$t('所属项目')" min-width="150">
          <template #default="{ row }">
            <el-select v-model="row.project_id" filterable style="width: 100%" :placeholder="$t('所属项目')">
              <el-option v-for="p in projectOptions" :key="p.id" :label="p.project_name" :value="p.id" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column :label="$t('报销金额 (Rp)')" width="145">
          <template #default="{ row }">
            <el-input-number v-model="row.amount" :disabled="row.expense_type === travelExpense" :min="0" :precision="2" :controls="false" style="width: 100%" placeholder="0.00" />
          </template>
        </el-table-column>
        <el-table-column :label="$t('报销人员')" width="115">
          <template #default="{ row }">
            <el-select v-model="row.personnel_id" filterable clearable style="width: 100%" :placeholder="$t('可选（默认申请人）')">
              <el-option v-for="p in activePersonnelOptions" :key="p.id" :label="`${p.name}（${p.employee_id}）`" :value="p.id" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column :label="$t('事由 / 说明')" min-width="150">
          <template #default="{ row }">
            <el-button v-if="row.expense_type === travelExpense" class="edit-travel" type="primary" link @click="editTravel(row)">
              {{ row.travel_items.length ? $t('编辑事由（{n}项）', { n: row.travel_items.length }) : $t('填写差旅事由') }}
            </el-button>
            <el-input v-else v-model="row.description" maxlength="200" :placeholder="$t('可选')" />
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="55" align="center">
          <template #default="{ $index }">
            <el-button link type="danger" @click="batchExpenseItems.splice($index, 1)">{{ $t('删除') }}</el-button>
          </template>
        </el-table-column>
      </AdaptiveTable>
      <div style="margin-top: 12px">
        <el-button @click="addBatchExpenseRow()">{{ $t('＋ 添加一行') }}</el-button>
        <span style="margin-left: 12px; font-size: 12px; color: #909399">{{ $t('共 {n} 条；合计 Rp {amount}', { n: batchExpenseItems.length, amount: batchExpenseTotal.toLocaleString() }) }}</span>
      </div>
      <div style="margin-top: 16px; display: flex; align-items: flex-start; gap: 8px">
        <span style="font-size: 13px; color: #606266; white-space: nowrap; line-height: 32px">{{ $t('批量说明') }}</span>
        <el-input v-model="batchExpenseRemark" type="textarea" :rows="2" :placeholder="$t('可选')" style="flex: 1" />
      </div>
      <div style="margin-top: 12px">
        <div style="font-size: 13px; color: #606266; margin-bottom: 6px">{{ $t('附件凭证（整单共享）') }}</div>
        <AttachmentManager v-model="batchExpenseAttachments" />
      </div>
      <template #footer>
        <el-button @click="showBatchExpenseDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="submitting" @click="submitBatchExpense">{{ $t('统一提交审批') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="travelDialog" :title="$t('差旅事由')" width="min(740px, 94vw)" append-to-body
      :close-on-click-modal="false" destroy-on-close class="batch-travel-dialog">
      <TravelItemsEditor v-model="travelDraft" />
      <el-input v-model="travelRemark" maxlength="200" :placeholder="$t('费用说明') + ' · ' + $t('可选')" style="margin-top: 14px" />
      <template #footer>
        <el-button @click="travelDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="saveTravel">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 审批对话框 -->
    <el-dialog v-model="showApprovalDialog" :title="$t('审批')" :width="approvalData?.flow_type === 'batch_expense' ? '980px' : '720px'" :close-on-click-modal="false">
      <div v-if="approvalData" class="approval-detail">
        <!-- 合并基本信息 -->
        <div class="detail-header">
          <span class="detail-no">{{ approvalData.request_no }}</span>
          <el-tag :type="getStatusType(approvalData.status)" size="small">{{ getStatusText(approvalData.status) }}</el-tag>
          <span class="detail-progress">{{ approvalData.current_level }}/{{ approvalData.total_levels }}</span>
        </div>
        <div class="detail-meta">
          <span>{{ $t(approvalData.flow_name) }}</span>
          <span class="meta-sep">·</span>
          <span>{{ approvalData.applicant_name }}</span>
          <span class="meta-sep">·</span>
          <span>{{ approvalData.created_at_formatted }}</span>
        </div>

        <!-- 申请内容（紧凑列表） -->
        <div class="detail-content">
          <div v-for="val in approvalData.form_data" :key="val.field" class="detail-row">
            <span class="detail-label">{{ val.label }}</span>
            <span class="detail-value">
              <!-- 批量报销明细：表格展示 -->
              <template v-if="val.field === 'batch_items' && approvalData.flow_type === 'batch_expense'">
                <AdaptiveTable stripe :data="parseBatchItems(val)" border size="small" style="width: 100%">
                  <el-table-column prop="expense_date" :label="$t('费用日期')" width="95" />
                  <el-table-column prop="expense_category" :label="$t('支出类别')" width="90" />
                  <el-table-column prop="expense_type" :label="$t('费用类型')" width="110" />
                  <el-table-column :label="$t('所属项目')" min-width="120">
                    <template #default="{ row }">{{ batchExpenseProjectName(row.project_id) }}</template>
                  </el-table-column>
                  <el-table-column :label="$t('报销金额 (Rp)')" width="120" align="right">
                    <template #default="{ row }">{{ Number(row.amount || 0).toLocaleString() }}</template>
                  </el-table-column>
                  <el-table-column :label="$t('报销人员')" width="90">
                    <template #default="{ row }">{{ row.personnel_name || '-' }}</template>
                  </el-table-column>
                  <el-table-column :label="$t('事由 / 说明')" min-width="180">
                    <template #default="{ row }">
                      <div v-for="(it, idx) in readTravelItems(row.travel_items)" :key="idx" class="travel-detail">
                        <b>{{ $t(it.kind) }} · Rp {{ Number(it.amount).toLocaleString() }}</b>
                        <div>{{ travelText(it) }}</div>
                      </div>
                      <div v-if="row.description" class="travel-detail">{{ row.description }}</div>
                    </template>
                  </el-table-column>
                </AdaptiveTable>
                <div style="margin-top: 6px; font-size: 12px; color: #909399">{{ $t('合计 Rp {amount}', { amount: batchExpenseItemsTotal(val).toLocaleString() }) }}</div>
              </template>
              <!-- 批量请假明细：表格展示 -->
              <template v-else-if="val.field === 'batch_items'">
                <AdaptiveTable stripe :data="parseBatchItems(val)" border size="small" style="width: 100%">
                  <el-table-column prop="name" :label="$t('人员')" width="80" />
                  <el-table-column prop="leave_type" :label="$t('类型')" width="70" />
                  <el-table-column :label="$t('开始')" width="95">
                    <template #default="{ row }">{{ row.start_date || '—' }}</template>
                  </el-table-column>
                  <el-table-column :label="$t('结束')" width="95">
                    <template #default="{ row }">{{ row.end_date || '—' }}</template>
                  </el-table-column>
                  <el-table-column prop="days" :label="$t('天数')" width="55" align="center" />
                  <el-table-column :label="$t('扣薪')" width="70" align="center">
                    <template #default="{ row }">{{ row.leave_type === '福利假' ? $t('不扣') : (row.salary_deduct_percent ?? '-') + '%' }}</template>
                  </el-table-column>
                </AdaptiveTable>
              </template>
              <!-- 差旅事由列：多行表格展示 -->
              <template v-else-if="val.field === 'travel_items'">
                <AdaptiveTable stripe :data="parseTravelItems(val)" border size="small" style="width: 100%">
                  <el-table-column type="index" :label="$t('序号')" width="55" align="center" />
                  <el-table-column :label="$t('差旅类型')" width="90">
                    <template #default="{ row }">{{ row.kind ? $t(row.kind) : '—' }}</template>
                  </el-table-column>
                  <el-table-column :label="$t('事由 / 说明')" min-width="200">
                    <template #default="{ row }"><div class="travel-detail">{{ travelText(row) }}</div></template>
                  </el-table-column>
                  <el-table-column :label="$t('金额 (Rp)')" min-width="120" align="right">
                    <template #default="{ row }">Rp {{ Number(row.amount || 0).toLocaleString() }}</template>
                  </el-table-column>
                </AdaptiveTable>
                <div class="payment-summary">
                  <span>{{ $t('合计：') }}<strong>Rp {{ travelRowsTotal(val).toLocaleString() }}</strong></span>
                </div>
              </template>
              <!-- 设备还款明细：表格展示 -->
              <template v-else-if="val.field === 'equipment_payments'">
                <AdaptiveTable stripe :data="parseEquipmentPayments(val)" border size="small" style="width: 100%">
                  <el-table-column type="index" :label="$t('序号')" width="55" align="center" />
                  <el-table-column prop="equipment_id" :label="$t('设备编码')" min-width="110" show-overflow-tooltip />
                  <el-table-column prop="model" :label="$t('型号')" min-width="180" show-overflow-tooltip />
                  <el-table-column prop="brand" :label="$t('品牌')" min-width="90" show-overflow-tooltip />
                  <el-table-column :label="$t('分配金额（Rp）')" min-width="130" align="right">
                    <template #default="{ row }">Rp {{ Number(row.amount || 0).toLocaleString() }}</template>
                  </el-table-column>
                </AdaptiveTable>
                <div class="payment-summary">
                  <span>{{ $t('合计：') }}<strong>Rp {{ paymentRowsTotal(val).toLocaleString() }}</strong></span>
                </div>
              </template>
              <!-- 附件类字段：与设备档案一致的只读附件管理（空附件显示 '-'） -->
              <template v-else-if="isUploadValue(val) || val.field === 'attachments'">
                <AttachmentManager v-if="getUploadFiles(val).length" readonly :model-value="getUploadFiles(val)" />
                <template v-else>-</template>
              </template>
              <!-- 普通字段 -->
              <template v-else>
                {{ val.display_value || val.value || '-' }}
              </template>
            </span>
          </div>
          <!-- 备注（独立字段） -->
          <div v-if="approvalData.remark" class="detail-row">
            <span class="detail-label">{{ $t('备注') }}</span>
            <span class="detail-value">{{ approvalData.remark }}</span>
          </div>
        </div>

        <!-- 开票申请：最后一级审批人更新数据（回款金额 + 提交收入明细） -->
        <div
          v-if="canApprove && approvalData.flow_type === 'invoice_request' && isFinalLevel && approvalData.status === 'pending'"
          class="sync-income-section mt-16"
        >
          <div class="section-label">
            {{ $t('更新数据（最后一级审批）') }}
            <el-tag v-if="incomeSynced" type="success" size="small" style="margin-left: 8px;">{{ $t('已提交收入明细') }}</el-tag>
            <el-tag v-else type="warning" size="small" style="margin-left: 8px;">{{ $t('未提交收入明细') }}</el-tag>
          </div>
          <div class="sync-income-row">
            <span class="sync-income-label">{{ $t('回款金额（Rp）') }}</span>
            <el-input-number
              v-model="paymentAmountInput"
              :precision="2"
              :min="0"
              :step="1000"
              controls-position="right"
              :placeholder="$t('请输入回款金额')"
              style="width: 220px"
            />
            <el-button type="primary" :loading="syncingData" @click="handleSyncIncome">{{ $t('更新数据') }}</el-button>
          </div>
          <div class="sync-income-tip">
            {{ $t('点击「更新数据」将把开票数据提交到收入明细并记录回款金额；仅当回款金额与开票金额一致时，才能提交审批结束流程。') }}
          </div>
        </div>

        <!-- 请假申请：最后一级审批人必填工资扣除比例 -->
        <div
          v-if="canApprove && approvalData.flow_type === 'leave' && isFinalLevel && approvalData.status === 'pending'"
          class="sync-income-section mt-16"
        >
          <div class="section-label">
            {{ $t('工资扣除比例（最后一级审批必填）') }}
            <el-tag type="warning" size="small" style="margin-left: 8px;">{{ $t('必填') }}</el-tag>
          </div>
          <div class="sync-income-row">
            <span class="sync-income-label">{{ $t('扣除比例（%）') }}</span>
            <el-input-number
              v-model="leaveDeductInput"
              :precision="0"
              :min="0"
              :max="100"
              :step="10"
              controls-position="right"
              placeholder="0-100"
              style="width: 220px"
            />
            <el-button-group style="margin-left: 12px">
              <el-button size="small" @click="leaveDeductInput = 0">{{ $t('不扣除(0)') }}</el-button>
              <el-button size="small" @click="leaveDeductInput = 50">{{ $t('半扣(50)') }}</el-button>
              <el-button size="small" @click="leaveDeductInput = 100">{{ $t('全扣(100)') }}</el-button>
            </el-button-group>
          </div>
          <div class="sync-income-tip">
            {{ $t('0 = 请假期间工资不扣除；100 = 全额扣除请假期间当天工资。月度人员成本统计将按此比例扣减。') }}
          </div>
          <div v-if="applicantLeaveBalances.length > 0" class="sync-income-tip">
            {{ $t('申请人假期余额（含本单占用）：') }}
            <el-tag
              v-for="b in applicantLeaveBalances"
              :key="b.leave_type"
              size="small"
              :type="b.balance !== null && b.balance < 0 ? 'danger' : 'info'"
              style="margin-right: 6px"
            ><template v-if="b.unlimited">{{ $t('{type} 不限天数（已用 {used}）', { type: b.leave_type, used: b.used }) }}</template><template v-else>{{ b.leave_type }} {{ b.used }} / {{ b.quota }} {{ $t('天') }}</template></el-tag>
          </div>
        </div>

        <!-- 审批意见 -->
        <div v-if="canApprove" class="approval-comment-section">
          <div class="section-label">{{ $t('审批意见') }}</div>
          <el-input v-model="approvalComment" type="textarea" :rows="2" :placeholder="$t('请输入审批意见')" />
        </div>

        <!-- 操作按钮 -->
        <div v-if="canApprove" class="approval-actions mt-16">
          <el-button type="success" @click="doApprove('approve')">{{ $t('同意') }}</el-button>
          <el-button type="danger" @click="doApprove('reject')">{{ $t('驳回') }}</el-button>
        </div>

        <!-- 无审批权限提示 -->
        <div v-else-if="approvalData.status === 'pending'" class="approval-actions mt-16">
          <el-alert :title="approveHint || $t('您没有权限审批此单据')" type="warning" :closable="false" show-icon />
        </div>

        <!-- 审批历史（表格式） -->
        <div class="approval-history">
          <div class="section-label">{{ $t('审批历史') }}</div>
          <div class="ah-table">
            <div class="ah-head">
              <div class="ah-cell ah-node">{{ $t('节点名称') }}</div>
              <div class="ah-cell ah-approver">{{ $t('审批人') }}</div>
              <div class="ah-cell ah-result">{{ $t('审批结果') }}</div>
              <div class="ah-cell ah-comment">{{ $t('审批意见') }}</div>
              <div class="ah-cell ah-time">{{ $t('审批时间') }}</div>
            </div>
            <div v-for="(row, idx) in buildHistoryRows(approvalData, approvalRecords)" :key="idx" class="ah-row">
              <div class="ah-cell ah-node">{{ row.node }}</div>
              <div class="ah-cell ah-approver">
                <span class="ah-avatar" :style="{ background: avatarColor(row.name) }">{{ row.name ? row.name.charAt(0) : '' }}</span>
                <span class="ah-person">
                  <span class="ah-name">{{ row.name }}</span>
                  <span v-if="row.sub" class="ah-sub">{{ row.sub }}</span>
                </span>
              </div>
              <div class="ah-cell ah-result">
                <span v-if="row.resultType !== 'plain'" class="ah-badge" :class="'ah-badge-' + row.resultType">{{ row.result }}</span>
                <span v-else class="ah-plain">{{ row.result }}</span>
              </div>
              <div class="ah-cell ah-comment">{{ row.comment }}</div>
              <div class="ah-cell ah-time">
                <span class="ah-rel">{{ formatRelativeTime(row.time) }}</span>
                <span class="ah-abs">{{ formatShortTime(row.time) }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </el-dialog>

    <!-- 详情对话框 -->
    <el-dialog v-model="showDetailDialog" :title="$t('审批详情')" :width="detailData?.flow_type === 'batch_expense' ? '980px' : '720px'">
      <div v-if="detailData" class="approval-detail">
        <!-- 合并基本信息 -->
        <div class="detail-header">
          <span class="detail-no">{{ detailData.request_no }}</span>
          <el-tag :type="getStatusType(detailData.status)" size="small">{{ getStatusText(detailData.status) }}</el-tag>
          <span class="detail-progress">{{ detailData.current_level }}/{{ detailData.total_levels }}</span>
        </div>
        <div class="detail-meta">
          <span>{{ $t(detailData.flow_name) }}</span>
          <span class="meta-sep">·</span>
          <span>{{ detailData.applicant_name }}</span>
          <span class="meta-sep">·</span>
          <span>{{ detailData.created_at_formatted }}</span>
          <template v-if="detailData.approved_at_formatted">
            <span class="meta-sep">·</span>
            <span>{{ detailData.approved_at_formatted }}</span>
          </template>
        </div>

        <!-- 申请内容（紧凑列表） -->
        <div class="detail-content">
          <div v-for="val in detailData.form_data" :key="val.field" class="detail-row">
            <span class="detail-label">{{ val.label }}</span>
            <span class="detail-value">
              <!-- 批量报销明细：表格展示 -->
              <template v-if="val.field === 'batch_items' && detailData.flow_type === 'batch_expense'">
                <AdaptiveTable stripe :data="parseBatchItems(val)" border size="small" style="width: 100%">
                  <el-table-column prop="expense_date" :label="$t('费用日期')" width="95" />
                  <el-table-column prop="expense_category" :label="$t('支出类别')" width="90" />
                  <el-table-column prop="expense_type" :label="$t('费用类型')" width="110" />
                  <el-table-column :label="$t('所属项目')" min-width="120">
                    <template #default="{ row }">{{ batchExpenseProjectName(row.project_id) }}</template>
                  </el-table-column>
                  <el-table-column :label="$t('报销金额 (Rp)')" width="120" align="right">
                    <template #default="{ row }">{{ Number(row.amount || 0).toLocaleString() }}</template>
                  </el-table-column>
                  <el-table-column :label="$t('报销人员')" width="90">
                    <template #default="{ row }">{{ row.personnel_name || '-' }}</template>
                  </el-table-column>
                  <el-table-column :label="$t('事由 / 说明')" min-width="180">
                    <template #default="{ row }">
                      <div v-for="(it, idx) in readTravelItems(row.travel_items)" :key="idx" class="travel-detail">
                        <b>{{ $t(it.kind) }} · Rp {{ Number(it.amount).toLocaleString() }}</b>
                        <div>{{ travelText(it) }}</div>
                      </div>
                      <div v-if="row.description" class="travel-detail">{{ row.description }}</div>
                    </template>
                  </el-table-column>
                </AdaptiveTable>
                <div style="margin-top: 6px; font-size: 12px; color: #909399">{{ $t('合计 Rp {amount}', { amount: batchExpenseItemsTotal(val).toLocaleString() }) }}</div>
              </template>
              <!-- 批量请假明细：表格展示 -->
              <template v-else-if="val.field === 'batch_items'">
                <AdaptiveTable stripe :data="parseBatchItems(val)" border size="small" style="width: 100%">
                  <el-table-column prop="name" :label="$t('人员')" width="80" />
                  <el-table-column prop="leave_type" :label="$t('类型')" width="70" />
                  <el-table-column :label="$t('开始')" width="95">
                    <template #default="{ row }">{{ row.start_date || '—' }}</template>
                  </el-table-column>
                  <el-table-column :label="$t('结束')" width="95">
                    <template #default="{ row }">{{ row.end_date || '—' }}</template>
                  </el-table-column>
                  <el-table-column prop="days" :label="$t('天数')" width="55" align="center" />
                  <el-table-column :label="$t('扣薪')" width="70" align="center">
                    <template #default="{ row }">{{ row.leave_type === '福利假' ? $t('不扣') : (row.salary_deduct_percent ?? '-') + '%' }}</template>
                  </el-table-column>
                </AdaptiveTable>
              </template>
              <!-- 差旅事由列：多行表格展示 -->
              <template v-else-if="val.field === 'travel_items'">
                <AdaptiveTable stripe :data="parseTravelItems(val)" border size="small" style="width: 100%">
                  <el-table-column type="index" :label="$t('序号')" width="55" align="center" />
                  <el-table-column :label="$t('差旅类型')" width="90">
                    <template #default="{ row }">{{ row.kind ? $t(row.kind) : '—' }}</template>
                  </el-table-column>
                  <el-table-column :label="$t('事由 / 说明')" min-width="200">
                    <template #default="{ row }"><div class="travel-detail">{{ travelText(row) }}</div></template>
                  </el-table-column>
                  <el-table-column :label="$t('金额 (Rp)')" min-width="120" align="right">
                    <template #default="{ row }">Rp {{ Number(row.amount || 0).toLocaleString() }}</template>
                  </el-table-column>
                </AdaptiveTable>
                <div class="payment-summary">
                  <span>{{ $t('合计：') }}<strong>Rp {{ travelRowsTotal(val).toLocaleString() }}</strong></span>
                </div>
              </template>
              <!-- 设备还款明细：表格展示 -->
              <template v-else-if="val.field === 'equipment_payments'">
                <AdaptiveTable stripe :data="parseEquipmentPayments(val)" border size="small" style="width: 100%">
                  <el-table-column type="index" :label="$t('序号')" width="55" align="center" />
                  <el-table-column prop="equipment_id" :label="$t('设备编码')" min-width="110" show-overflow-tooltip />
                  <el-table-column prop="model" :label="$t('型号')" min-width="180" show-overflow-tooltip />
                  <el-table-column prop="brand" :label="$t('品牌')" min-width="90" show-overflow-tooltip />
                  <el-table-column :label="$t('分配金额（Rp）')" min-width="130" align="right">
                    <template #default="{ row }">Rp {{ Number(row.amount || 0).toLocaleString() }}</template>
                  </el-table-column>
                </AdaptiveTable>
                <div class="payment-summary">
                  <span>{{ $t('合计：') }}<strong>Rp {{ paymentRowsTotal(val).toLocaleString() }}</strong></span>
                </div>
              </template>
              <!-- 附件类字段：与设备档案一致的只读附件管理（空附件显示 '-'） -->
              <template v-else-if="isUploadValue(val) || val.field === 'attachments'">
                <AttachmentManager v-if="getUploadFiles(val).length" readonly :model-value="getUploadFiles(val)" />
                <template v-else>-</template>
              </template>
              <!-- 普通字段 -->
              <template v-else>
                {{ val.display_value || val.value || '-' }}
              </template>
            </span>
          </div>
          <!-- 备注（独立字段） -->
          <div v-if="detailData.remark" class="detail-row">
            <span class="detail-label">{{ $t('备注') }}</span>
            <span class="detail-value">{{ detailData.remark }}</span>
          </div>
        </div>

        <!-- 审批历史（表格式） -->
        <div class="approval-history">
          <div class="section-label">{{ $t('审批历史') }}</div>
          <div class="ah-table">
            <div class="ah-head">
              <div class="ah-cell ah-node">{{ $t('节点名称') }}</div>
              <div class="ah-cell ah-approver">{{ $t('审批人') }}</div>
              <div class="ah-cell ah-result">{{ $t('审批结果') }}</div>
              <div class="ah-cell ah-comment">{{ $t('审批意见') }}</div>
              <div class="ah-cell ah-time">{{ $t('审批时间') }}</div>
            </div>
            <div v-for="(row, idx) in buildHistoryRows(detailData, detailRecords)" :key="idx" class="ah-row">
              <div class="ah-cell ah-node">{{ row.node }}</div>
              <div class="ah-cell ah-approver">
                <span class="ah-avatar" :style="{ background: avatarColor(row.name) }">{{ row.name ? row.name.charAt(0) : '' }}</span>
                <span class="ah-person">
                  <span class="ah-name">{{ row.name }}</span>
                  <span v-if="row.sub" class="ah-sub">{{ row.sub }}</span>
                </span>
              </div>
              <div class="ah-cell ah-result">
                <span v-if="row.resultType !== 'plain'" class="ah-badge" :class="'ah-badge-' + row.resultType">{{ row.result }}</span>
                <span v-else class="ah-plain">{{ row.result }}</span>
              </div>
              <div class="ah-cell ah-comment">{{ row.comment }}</div>
              <div class="ah-cell ah-time">
                <span class="ah-rel">{{ formatRelativeTime(row.time) }}</span>
                <span class="ah-abs">{{ formatShortTime(row.time) }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </el-dialog>

  </div>
</template>

<script setup lang="ts">
import AdaptiveTable from '../components/AdaptiveTable.vue'
import { useI18n } from 'vue-i18n'
const { t, locale } = useI18n()
// 列宽按语言离散取值：中文紧凑、英文/印尼语按表头与内容实测像素放宽，避免换行与省略号
const W = (zh: number, en: number, id: number) => (locale.value === 'zh-CN' ? zh : locale.value === 'en' ? en : id)
import { ref, reactive, onMounted, computed, nextTick, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  Money, CreditCard, Document, ShoppingCart, Calendar, EditPen, Search, Refresh,
  Plus, Setting, Delete, QuestionFilled, Tickets
} from '@element-plus/icons-vue'
import { approvalApi, projectApi, leaveApi, personnelApi, repaymentApi, dictApi } from '../api'
import { useUserStore } from '../stores/user'
import { dictText } from '../utils/dictText'
import ExpenseRecognizePanel from '../components/ExpenseRecognizePanel.vue'
import AttachmentManager from '../components/AttachmentManager.vue'
import TravelItemsEditor from '../components/TravelItemsEditor.vue'
import { newTravelItem, readTravelItems, travelError, travelExpense, travelText, travelTotal, type TravelItem } from '../utils/travelExpense'
import { pinyin } from 'pinyin-pro'

// Tab
const activeTab = ref('submit')

// 流程列表
const flowList = ref<any[]>([])
const currentFlow = ref<any>(null)

// 我发起的
const myLoading = ref(false)
const myRequests = ref([])
const myFilter = reactive({ flow_type: '', status: '', keyword: '' })
const myPage = ref(1)
const myPageSize = ref(15)
const myTotal = ref(0)
const myStats = ref({ total: 0, pending: 0, approved: 0, rejected: 0, withdrawn: 0 })

// 待我审批
const pendingLoading = ref(false)
const pendingRequests = ref([])
const pendingFilter = reactive({ flow_type: '', keyword: '' })
const pendingPage = ref(1)
const pendingPageSize = ref(15)
const pendingTotal = ref(0)
const pendingStats = ref({ total: 0, today: 0, stale: 0 })

// 抄送给我
const ccLoading = ref(false)
const ccRequests = ref([])
const ccFilter = reactive({ flow_type: '', status: '', keyword: '', unread: false })
const ccPage = ref(1)
const ccPageSize = ref(15)
const ccTotal = ref(0)
const ccStats = ref({ total: 0, unread: 0, pending: 0, approved: 0 })

// 列表表头统一样式（与收入/支出明细一致）
const tableHeaderStyle = { background: '#f5f7fa', color: '#606266', fontWeight: '600' }

// 流程类型主题色（类型列图标 chip）
const FLOW_COLORS: Record<string, string> = {
  expense_reimburse: '#1677FF',
  payment: '#7262FD',
  invoice_request: '#3AA7D8',
  equipment_purchase: '#E6A23C',
  leave: '#22C55E',
  batch_leave: '#61C39A',
  batch_expense: '#F56C6C',
  general: '#5B8FF9'
}
const flowColor = (flowType: string) => FLOW_COLORS[flowType] || '#5B8FF9'

// 顶部统计卡（与项目档案同款设计语言）：我发起的/抄送卡片可点击联动筛选
const myStatCards = computed(() => [
  { key: 'all', label: '全部申请', value: myStats.value.total, status: '', color: '#1677FF', gradient: 'linear-gradient(135deg,#1677FF,#4096FF)', icon: 'Document' },
  { key: 'pending', label: '审批中', value: myStats.value.pending, status: 'pending', color: '#E6A23C', gradient: 'linear-gradient(135deg,#E6A23C,#F3C168)', icon: 'Clock' },
  { key: 'approved', label: '已通过', value: myStats.value.approved, status: 'approved', color: '#22C55E', gradient: 'linear-gradient(135deg,#22C55E,#4ADE80)', icon: 'CircleCheck' },
  { key: 'rejected', label: '已驳回', value: myStats.value.rejected, status: 'rejected', color: '#D92D20', gradient: 'linear-gradient(135deg,#D92D20,#F97066)', icon: 'CircleClose' },
  { key: 'withdrawn', label: '已撤回', value: myStats.value.withdrawn, status: 'withdrawn', color: '#909399', gradient: 'linear-gradient(135deg,#909399,#B8BCC4)', icon: 'RefreshLeft' }
])
const pendingStatCards = computed(() => [
  { key: 'total', label: '待审批', value: pendingStats.value.total, color: '#E6A23C', gradient: 'linear-gradient(135deg,#E6A23C,#F3C168)', icon: 'Stamp', tip: '' },
  { key: 'today', label: '今日新增', value: pendingStats.value.today, color: '#1677FF', gradient: 'linear-gradient(135deg,#1677FF,#4096FF)', icon: 'Calendar', tip: '' },
  { key: 'stale', label: '超3天未审', value: pendingStats.value.stale, color: '#D92D20', gradient: 'linear-gradient(135deg,#D92D20,#F97066)', icon: 'AlarmClock', tip: '提交超过3天仍未审批' }
])
const ccStatCards = computed(() => [
  { key: 'all', label: '全部抄送', value: ccStats.value.total, status: '', unread: false, color: '#1677FF', gradient: 'linear-gradient(135deg,#1677FF,#4096FF)', icon: 'Message' },
  { key: 'unread', label: '未读', value: ccStats.value.unread, status: '', unread: true, color: '#D92D20', gradient: 'linear-gradient(135deg,#D92D20,#F97066)', icon: 'Bell' },
  { key: 'pending', label: '审批中', value: ccStats.value.pending, status: 'pending', unread: false, color: '#E6A23C', gradient: 'linear-gradient(135deg,#E6A23C,#F3C168)', icon: 'Clock' },
  { key: 'approved', label: '已通过', value: ccStats.value.approved, status: 'approved', unread: false, color: '#22C55E', gradient: 'linear-gradient(135deg,#22C55E,#4ADE80)', icon: 'CircleCheck' }
])
const onMyStatClick = (card: any) => {
  myFilter.status = card.status
  searchMy()
}
const onCcStatClick = (card: any) => {
  ccFilter.status = card.status
  ccFilter.unread = card.unread
  searchCc()
}
const searchMy = () => { myPage.value = 1; loadMyRequests() }
const searchPending = () => { pendingPage.value = 1; loadPendingRequests() }
const searchCc = () => { ccPage.value = 1; loadCcRequests() }
const onMySizeChange = () => { myPage.value = 1; loadMyRequests() }
const onPendingSizeChange = () => { pendingPage.value = 1; loadPendingRequests() }
const onCcSizeChange = () => { ccPage.value = 1; loadCcRequests() }

// Tab 角标
const pendingBadge = ref(0)
const ccUnreadCount = ref(0)

// 发起申请表单
const showFormDialog = ref(false)
const submitting = ref(false)
const resubmitFrom = ref<any>(null)
const formData = reactive<any>({})
const formRemark = ref('')
const formRef = ref()
// “其他”在事由行内填写说明，不再要求重复填写整单说明。
const isRequired = (field: any) => field.required && !(isTravelExpense.value &&
  field.field === 'description' && travelItems.value.some(it => it.kind === '其他'))
const formRules = computed(() => {
  const rules: any = {}
  if (currentFlow.value?.form_schema) {
    for (const field of currentFlow.value.form_schema) {
      // 条件字段隐藏时不参与必填校验（如跨月结算起止日期仅在归属月份=跨月时必填）
      if (isRequired(field) && !field.approver_only && shouldShowField(field)) {
        rules[field.field] = [{ required: true, message: t('请输入{label}', { label: t(field.label) }), trigger: 'blur' }]
      }
    }
  }
  return rules
})

// 费用报销智能识别：会话号（重开表单时重置识别面板）+ 识别结果回填
const formSession = ref(0)
const onRecognizeFill = (fields: Record<string, any>) => {
  Object.assign(formData, fields)
  if (fields.expense_type) onExpenseTypeChange(fields.expense_type)
  // 反向联动：仅识别出类型时按字典归属自动带出支出类别
  if (fields.expense_type && !formData.expense_category) {
    const hit = expenseTypeOpts.value.find((o: any) => o.value === fields.expense_type)
    if (hit?.parent_value) formData.expense_category = hit.parent_value
  }
}

// 费用报销支出类别/费用类型：以「系统管理 → 字典管理」为准（与支出明细同源），parent_value 联动
const expenseCategoryDict = ref<any[]>([])
const expenseTypeDict = ref<any[]>([])
const loadExpenseDictOptions = async () => {
  try {
    const res: any = await dictApi.getOptions()
    const d = res.data || {}
    if (d.expense_category?.length) expenseCategoryDict.value = d.expense_category
    if (d.expense_type?.length) expenseTypeDict.value = d.expense_type
  } catch (e) {
    console.error('加载费用字典选项失败:', e)
  }
}
// 字典加载失败时回退流程 schema 静态选项，保证表单可用
const expenseSchemaOptions = (field: string): string[] =>
  currentFlow.value?.form_schema?.find((f: any) => f.field === field)?.options || []
const expenseCategoryOpts = computed(() =>
  expenseCategoryDict.value.length ? expenseCategoryDict.value : expenseSchemaOptions('expense_category').map((v: string) => ({ value: v, label: v }))
)
const expenseTypeOpts = computed(() =>
  expenseTypeDict.value.length ? expenseTypeDict.value : expenseSchemaOptions('expense_type').map((v: string) => ({ value: v, label: v }))
)
const expenseTypeValues = computed(() => expenseTypeOpts.value.map((o: any) => o.value))
const expenseCategoryValues = computed(() => expenseCategoryOpts.value.map((o: any) => o.value))
const expenseTypeCategoryMap = computed(() => {
  const m: Record<string, string> = {}
  for (const o of expenseTypeDict.value) if (o.parent_value) m[o.value] = o.parent_value
  return m
})
// 联动：选定类别后仅展示归属该类别的费用类型；编辑历史数据时保留当前值避免显示丢失
const expenseTypeFilteredOpts = computed(() => {
  const cat = formData.expense_category
  const list = cat ? expenseTypeOpts.value.filter((o: any) => o.parent_value === cat) : expenseTypeOpts.value
  const cur = formData.expense_type
  if (cur && !list.some((o: any) => o.value === cur)) {
    const hit = expenseTypeOpts.value.find((o: any) => o.value === cur)
    if (hit) return [hit, ...list]
  }
  return list
})
function onExpenseCategoryChange() {
  const cat = formData.expense_category
  const cur = formData.expense_type
  if (cur && cat && !expenseTypeOpts.value.some((o: any) => o.value === cur && o.parent_value === cat)) {
    formData.expense_type = ''
    onExpenseTypeChange('')
  }
}
function onExpenseTypeChange(val: string) {
  // 反向联动：未选类别时直接选类型，自动带出其归属类别
  if (val && !formData.expense_category) {
    const hit = expenseTypeOpts.value.find((o: any) => o.value === val)
    if (hit?.parent_value) formData.expense_category = hit.parent_value
  }
  if (val === travelExpense) {
    if (!travelItems.value.length) formData.travel_items = [newTravelItem()]
  } else if (travelItems.value.length) {
    formData.travel_items = []
    formData.amount = null
  }
}

const isTravelExpense = computed(() => currentFlow.value?.flow_type === 'expense_reimburse' && formData.expense_type === travelExpense)
const travelItems = computed<TravelItem[]>(() => Array.isArray(formData.travel_items) ? formData.travel_items : [])
const travelItemsTotal = computed(() => travelTotal(travelItems.value))
watch([isTravelExpense, travelItemsTotal], ([travel, total]) => {
  if (travel) formData.amount = total
})
const parseTravelItems = (val: any) => readTravelItems(val?.value)
const travelRowsTotal = (val: any) => travelTotal(parseTravelItems(val))
function checkTravel(row: any) {
  const items = row.travel_items || []
  const error = travelError(items, t)
  if (error) return error
  if (items.some((it: TravelItem) => it.kind !== '其他') && !row.personnel_id && !userStore.userInfo?.personnel_id) {
    return t('住宿和机票请选择报销人员')
  }
  return ''
}

// 项目/合同/设备类型选项
const projectOptions = ref([])
const contractOptions = ref([])
const equipmentTypeOptions = ref([])
const paymentEquipments = ref([])
// 设备列表缓存（合同选项/合同设备共用，避免重复拉取）与已加载合同号
const equipmentCache = ref<any[]>([])
const loadedContractNo = ref('')
const contractLoading = ref(false)
// 重新发起回填期间暂停总金额监听，保留原单自定义分配
const restoringForm = ref(false)

// 付款申请表单：设备还款信息（总欠款/当前逾期/当月该还），从还款总览接口实时拉取
const repaymentInfoMap = ref<Record<number, any>>({})
const repayInfo = (id: number) => repaymentInfoMap.value[id]
const loadRepaymentInfo = async () => {
  try {
    const res: any = await repaymentApi.getOverview({ year: new Date().getFullYear(), status: 'all', page: 1, page_size: 500 })
    const map: Record<number, any> = {}
    for (const row of res.data || []) map[row.id] = row
    repaymentInfoMap.value = map
  } catch (e) {
    console.error('加载设备还款信息失败', e)
  }
}
const dynamicOptions = reactive<any>({})

// 审批对话框
const showApprovalDialog = ref(false)
const approvalData = ref<any>(null)
const approvalComment = ref('')
const approvalRecords = ref([])
const canApprove = ref(false)
const approveHint = ref('')
// 开票申请：最后一级审批人更新数据（回款金额）
const incomeSynced = ref(false)
const isFinalLevel = ref(false)
const paymentAmountInput = ref<number | null>(null)
const syncingData = ref(false)

// 请假：假期余额与工资扣除比例
const leaveBalances = ref<any[]>([])
const applicantLeaveBalances = ref<any[]>([])
const leaveDeductInput = ref<number | null>(null)

// 详情对话框
const showDetailDialog = ref(false)
const detailData = ref<any>(null)
const detailRecords = ref([])

// 审批设置相关
const isAdmin = computed(() => {
  const token = localStorage.getItem('token')
  if (!token) return false
  try {
    const payload = JSON.parse(atob(token.split('.')[1]))
    return payload.role === 'admin'
  } catch {
    return false
  }
})
const settingsLoading = ref(false)
const showApproverDialog = ref(false)
const currentFlowForSettings = ref<any>(null)
const availableApprovers = ref<any[]>([])
const approverLevels = ref<any[]>([])
const savingApprovers = ref(false)
const flowApproverCountMap = ref<Record<number, number>>({})

// 抄送人设置
const showCcDialog = ref(false)
const currentFlowForCc = ref<any>(null)
const ccUsersList = ref<any[]>([])
const savingCc = ref(false)
const flowCcCountMap = ref<Record<number, number>>({})

// 图标映射
const iconMap: any = { Money, CreditCard, Document, ShoppingCart, Calendar, EditPen, Tickets }
const getIcon = (icon: string) => iconMap[icon] || EditPen

// 设备付款总金额计算
const totalPaymentAmount = computed(() => {
  return paymentEquipments.value.reduce((sum, eq) => sum + (Number(eq.amount) || 0), 0)
})

// 监听总金额变化，自动重新平分（尾差归最后一台，保证合计精确匹配）
watch(() => formData.total_amount, (newVal) => {
  if (restoringForm.value) return
  if (currentFlow.value?.flow_type === 'payment' && paymentEquipments.value.length > 0 && newVal !== undefined && newVal !== null) {
    distributeByWeights(paymentEquipments.value.map(() => 1))
  }
})

// 合同编号改动（未重新加载）时清空旧合同设备，避免串单
watch(() => formData.contract_no, (v) => {
  if (currentFlow.value?.flow_type !== 'payment') return
  if ((v || '') !== loadedContractNo.value) {
    paymentEquipments.value = []
    loadedContractNo.value = ''
  }
})

// 金额展示：千分位，最多 2 位小数
const fmtMoney = (n: any) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })

// 设备还款统计（总欠款/逾期/当月该还合计）
const paymentStats = computed(() => {
  let owed = 0, overdue = 0, curDue = 0
  for (const eq of paymentEquipments.value as any[]) {
    const info = repaymentInfoMap.value[eq.id]
    owed += Number(info?.owed || 0)
    overdue += Number(info?.overdue_amount || 0)
    curDue += Number(info?.cur_month_due || 0)
  }
  return { owed, overdue, curDue }
})
const paymentMatched = computed(() => totalPaymentAmount.value > 0 && Math.abs(totalPaymentAmount.value - (Number(formData.total_amount) || 0)) <= 0.01)
const paymentDiff = computed(() => totalPaymentAmount.value - (Number(formData.total_amount) || 0))

// 说明与附件区字段：schema 中除付款信息/设备明细外的剩余字段（保持 schema 驱动）
const paymentDocFields = computed(() =>
  (currentFlow.value?.form_schema || []).filter((f: any) => !['payment_date', 'contract_no', 'total_amount', 'equipment_payments'].includes(f.field))
)

// 设备采购申请单：编码查重提示（后端审批通过后同编码会更新现有档案）与价格付款实时汇总
const purchaseIdExists = computed(() => {
  const code = String(formData.equipment_id || '').trim()
  return !!code && (equipmentCache.value as any[]).some((eq: any) => eq.equipment_id === code)
})
const purchaseTotal = computed(() => Number(formData.total_price) || 0)
const purchaseDown = computed(() => Number(formData.down_payment) || 0)
const purchaseOverDown = computed(() => purchaseTotal.value > 0 && purchaseDown.value > purchaseTotal.value)

// 按权重分配总金额：逐台四舍五入到分，尾差归最后一台，合计与总金额精确一致；权重全 0 时退化为平均分
const distributeByWeights = (weights: number[]) => {
  const n = paymentEquipments.value.length
  if (!n) return
  const total = Number(formData.total_amount) || 0
  if (total <= 0) { (paymentEquipments.value as any[]).forEach((eq: any) => { eq.amount = 0 }); return }
  const ws = weights.map(w => Number(w) || 0)
  const sumW = ws.reduce((s, w) => s + w, 0)
  const ratios = sumW > 0 ? ws.map(w => w / sumW) : ws.map(() => 1 / n)
  let assigned = 0
  ;(paymentEquipments.value as any[]).forEach((eq: any, i: number) => {
    if (i === n - 1) {
      eq.amount = Math.round((total - assigned) * 100) / 100
    } else {
      eq.amount = Math.round(total * ratios[i] * 100) / 100
      assigned = Math.round((assigned + eq.amount) * 100) / 100
    }
  })
}
const allocateEvenly = () => distributeByWeights(paymentEquipments.value.map(() => 1))
const allocateByCurDue = () => distributeByWeights(paymentEquipments.value.map((eq: any) => Number(repayInfo(eq.id)?.cur_month_due || 0)))
const allocateByOwed = () => distributeByWeights(paymentEquipments.value.map((eq: any) => Number(repayInfo(eq.id)?.owed || 0)))
const clearAllocation = () => { (paymentEquipments.value as any[]).forEach((eq: any) => { eq.amount = 0 }) }
const fillRowCurDue = (row: any) => { row.amount = Number(repayInfo(row.id)?.cur_month_due || 0) }

// 合同编号模糊匹配：输入部分编号即下拉候选（含设备台数），空输入展示全部
const queryContractSuggestions = (q: string, cb: (list: any[]) => void) => {
  const kw = (q || '').trim().toLowerCase()
  const list = (contractOptions.value as any[])
    .filter((c: any) => !kw || String(c.contract_no).toLowerCase().includes(kw))
    .slice(0, 50)
    .map((c: any) => ({ value: c.contract_no, count: c.count }))
  cb(list)
}
const onContractSelect = (item: any) => {
  formData.contract_no = item.value
  loadContractEquipments()
}
const onContractEnter = () => {
  const no = String(formData.contract_no || '').trim()
  if (!no) return
  const hit = (contractOptions.value as any[]).find((c: any) => c.contract_no === no)
  if (hit) loadContractEquipments()
  else ElMessage.warning(t('未找到匹配的合同编号'))
}
const onContractClear = () => {
  paymentEquipments.value = []
  loadedContractNo.value = ''
}

// 加载合同关联的设备（选中候选后自动触发，也可手动重新加载）
const loadContractEquipments = async () => {
  const no = String(formData.contract_no || '').trim()
  if (!no) {
    ElMessage.warning(t('请先输入合同编号'))
    return
  }
  contractLoading.value = true
  try {
    if (equipmentCache.value.length === 0) {
      const api = await import('../api')
      const res: any = await api.equipmentApi.getList()
      equipmentCache.value = res.data || []
    }
    const matched = (equipmentCache.value as any[]).filter((eq: any) => eq.purchase_contract_no === no)
    if (matched.length === 0) {
      ElMessage.warning(t('未找到采购合同编号为 {no} 的设备', { no }))
      paymentEquipments.value = []
      loadedContractNo.value = ''
      return
    }
    paymentEquipments.value = matched.map((eq: any) => ({
      id: eq.id,
      equipment_id: eq.equipment_id,
      model: eq.model || '-',
      brand: eq.brand || '-',
      amount: 0
    }))
    loadedContractNo.value = no
    // 默认平均分配（尾差修正，合计精确等于总金额）
    distributeByWeights(matched.map(() => 1))
  } catch (e) {
    console.error('加载合同设备失败', e)
    ElMessage.error(t('加载合同设备失败'))
  } finally {
    contractLoading.value = false
  }
}

// 获取状态样式
const getStatusType = (status: string) => {
  const map: any = { pending: 'warning', approved: 'success', rejected: 'danger', withdrawn: 'info' }
  return map[status] || 'info'
}
const getStatusText = (status: string) => {
  const map: any = { pending: t('审批中'), approved: t('已通过'), rejected: t('已驳回'), withdrawn: t('已撤回') }
  return map[status] || status
}

// 流程整体进度文案（状态列副文案）
const flowProgressText = (row: any) => {
  const total = Number(row.total_levels) || 0
  const cur = Number(row.current_level) || 0
  if (!total) return ''
  if (row.status === 'approved') return t('全部 {n} 级通过', { n: total })
  if (row.status === 'rejected') return t('第 {cur}/{total} 级驳回', { cur, total })
  if (row.status === 'withdrawn') return t('第 {cur}/{total} 级撤回', { cur, total })
  return t('进行到第 {cur}/{total} 级', { cur, total })
}

// ===== 审批历史表格（节点/审批人/结果/意见/时间） =====
const pad2 = (n: number) => String(n).padStart(2, '0')

const formatShortTime = (ts: any) => {
  if (!ts) return ''
  const d = new Date(ts)
  if (isNaN(d.getTime())) return String(ts)
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

const formatRelativeTime = (ts: any) => {
  if (!ts) return ''
  const d = new Date(ts)
  if (isNaN(d.getTime())) return ''
  const diff = Date.now() - d.getTime()
  if (diff < 0) return formatShortTime(ts)
  const min = Math.floor(diff / 60000)
  if (min < 1) return t('刚刚')
  if (min < 60) return t('{n}分钟前', { n: min })
  const hr = Math.floor(min / 60)
  if (hr < 24) return t('{n}小时前', { n: hr })
  const day = Math.floor(hr / 24)
  if (day === 1) return t('昨天')
  if (day < 30) return t('{n}天前', { n: day })
  return formatShortTime(ts)
}

const AVATAR_COLORS = ['#5b8ff9', '#61c39a', '#f6a93e', '#e8684a', '#7262fd', '#3aa7d8']
const avatarColor = (name: string) => {
  if (!name) return '#c0c4cc'
  let sum = 0
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i)
  return AVATAR_COLORS[sum % AVATAR_COLORS.length]
}

// 将申请单 + 审批记录转换为表格行：发起 → 各级审批 → 结束/当前状态
const buildHistoryRows = (data: any, records: any[]) => {
  if (!data) return []
  const rows: any[] = []
  // 发起节点
  rows.push({
    node: t('发起'),
    name: data.applicant_name || '-',
    sub: data.applicant_dept || '',
    result: t('已提交'),
    resultType: 'plain',
    comment: '',
    time: data.created_at
  })
  // 审批记录
  for (const r of records || []) {
    rows.push({
      node: t('{n}级审批', { n: r.approval_level }),
      name: r.approver_name || '-',
      sub: r.approval_role || '',
      result: r.action === 'approve' ? t('审批通过') : r.action === 'reject' ? t('已驳回') : r.action === 'sync' ? t('更新数据') : t('备注'),
      resultType: r.action === 'approve' ? 'success' : r.action === 'reject' ? 'danger' : r.action === 'sync' ? 'primary' : 'plain',
      comment: r.comment || '',
      time: r.created_at
    })
  }
  // 当前审批人节点（仅待审批状态展示）
  if (data.status === 'pending') {
    const approvers = Array.isArray(data.current_approvers) ? data.current_approvers.filter(Boolean) : []
    rows.push({
      node: t('{n}级审批', { n: data.current_level || 1 }),
      name: approvers.length > 0 ? approvers.join('、') : t('未配置'),
      sub: t('当前审批人'),
      result: t('待审批'),
      resultType: 'warning',
      comment: '',
      time: ''
    })
  }
  // 结束节点
  if (data.status === 'approved') {
    rows.push({ node: t('结束'), name: t('流程完成'), sub: '', result: t('已通过'), resultType: 'success', comment: '', time: data.approved_at })
  } else if (data.status === 'rejected') {
    rows.push({ node: t('结束'), name: t('流程终止'), sub: '', result: t('已驳回'), resultType: 'danger', comment: '', time: data.rejected_at })
  }
  return rows
}

// 获取申请摘要
const getSummary = (row: any) => {
  if (row.title) return row.title
  const fd = row.form_data
  if (typeof fd === 'string') {
    try {
      const parsed = JSON.parse(fd)
      const amount = parsed.find((f: any) => f.field === 'amount')
      if (amount) return `Rp ${amount.value}`
      const name = parsed.find((f: any) => f.field === 'title' || f.field === 'reason' || f.field === 'purpose')
      if (name) return name.value
    } catch (e) { /* ignore */ }
  }
  return '-'
}

const isUploadValue = (val: any) => {
  if (!val.value) return false
  try {
    const v = typeof val.value === 'string' ? JSON.parse(val.value) : val.value
    return Array.isArray(v) && v.length > 0 && v[0].url
  } catch {
    return false
  }
}

const getUploadFiles = (val: any) => {
  try {
    const v = typeof val.value === 'string' ? JSON.parse(val.value) : val.value
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

// ========================================
// 数据加载
// ========================================

// ===== 批量请假（仅管理员） =====
const parseBatchItems = (val: any): any[] => {
  try {
    const v = typeof val?.value === 'string' ? JSON.parse(val.value) : val?.value
    return Array.isArray(v) ? v : []
  } catch { return [] }
}

// 设备还款明细（JSON 字符串）解析 + 合计
const parseEquipmentPayments = (val: any): any[] => {
  try {
    const v = typeof val?.value === 'string' ? JSON.parse(val.value) : val?.value
    return Array.isArray(v) ? v : []
  } catch { return [] }
}
const paymentRowsTotal = (val: any): number =>
  parseEquipmentPayments(val).reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0)

const showBatchLeaveDialog = ref(false)
const batchLeaveItems = ref<any[]>([])
const batchLeaveRemark = ref('')
const batchBalanceMap = reactive<Record<number, any>>({})
const activePersonnelOptions = ref<any[]>([])
const userStore = useUserStore()
// 费用报销：加载在职人员供报销人员选择
const loadExpensePersonnelOptions = async () => {
  try {
    const pres: any = await personnelApi.getActive()
    activePersonnelOptions.value = pres.data || []
  } catch (e) { activePersonnelOptions.value = [] }
}
const batchLeaveFlow = ref<any>(null)
const batchPersonFilter = ref('')

// 人员模糊匹配：支持姓名/工号/拼音全拼/拼音首字母
const personnelSearchIndex = computed(() => activePersonnelOptions.value.map((p: any) => {
  const name = String(p.name || '')
  let full = ''
  let initials = ''
  try {
    full = (pinyin(name, { toneType: 'none', type: 'array' }) || []).join('').toLowerCase()
    initials = (pinyin(name, { pattern: 'first', toneType: 'none', type: 'array' }) || []).join('').toLowerCase()
  } catch { /* 非中文字符降级为原文 */ }
  return { id: p.id, label: `${name}（${p.employee_id}）`, keywords: [name.toLowerCase(), String(p.employee_id || '').toLowerCase(), full, initials].filter(Boolean) }
}))

const filteredBatchPersonnelOptions = computed(() => {
  const q = String(batchPersonFilter.value || '').trim().toLowerCase()
  if (!q) return activePersonnelOptions.value
  return personnelSearchIndex.value
    .filter(it => it.keywords.some(k => k.includes(q)))
    .map(it => activePersonnelOptions.value.find((p: any) => p.id === it.id))
    .filter(Boolean)
})

// 发起申请卡片：批量请假仅管理员可见
const visibleFlows = computed(() => {
  if (isAdmin.value) return flowList.value
  return flowList.value.filter(f => f.flow_type !== 'batch_leave')
})

const newBatchRow = () => ({ personnel_id: null, name: '', leave_type: '福利假', start_date: '', end_date: '', days: 1, salary_deduct_percent: 0 })
const addBatchLeaveRow = (row?: any) => { batchLeaveItems.value.push(row ? { ...row } : newBatchRow()) }

// 拉取批量余额（福利假 已用/共）
const loadBatchBalances = async () => {
  const ids = [...new Set(batchLeaveItems.value.map(r => r.personnel_id).filter(Boolean))] as number[]
  if (ids.length === 0) return
  try {
    const res: any = await leaveApi.getBalanceBatch(ids)
    for (const it of res.data || []) {
      if (it.welfare) batchBalanceMap[it.personnel_id] = it.welfare
    }
  } catch (e) { /* ignore */ }
}

const handleBatchPersonChange = async (row: any, val: any) => {
  // 下拉选择：val 是 personnel_id；手动输入（allow-create）：val 是输入的字符串，需自动解析
  if (typeof val === 'string' && val.trim() !== '') {
    const q = val.trim().toLowerCase()
    const matched = personnelSearchIndex.value.filter(it => it.keywords.some(k => k === q))
    let pid: number | null = null
    if (matched.length === 1) {
      pid = matched[0].id
    } else if (matched.length === 0) {
      // 没有精确匹配时，退而求其次用包含匹配；唯一命中则自动选中
      const fuzzy = personnelSearchIndex.value.filter(it => it.keywords.some(k => k.includes(q)))
      if (fuzzy.length === 1) pid = fuzzy[0].id
    }
    if (pid) {
      row.personnel_id = pid
    } else {
      ElMessage.warning(t('未匹配到人员「{name}」{hint}', { name: val.trim(), hint: matched.length > 1 ? t('（存在多个同名，请从下拉选择）') : t('，请从下拉选择或核对姓名/工号') }))
      row.personnel_id = null
      row.name = ''
      return
    }
  }
  const p = activePersonnelOptions.value.find((x: any) => x.id === row.personnel_id)
  row.name = p?.name || ''
  if (row.personnel_id && !batchBalanceMap[row.personnel_id]) await loadBatchBalances()
}

const handleBatchTypeChange = (row: any) => {
  if (row.leave_type === '福利假') row.salary_deduct_percent = 0
  else if (!row.salary_deduct_percent) row.salary_deduct_percent = 0
}

const calcBatchDays = (row: any) => {
  if (!row.start_date || !row.end_date) return
  const s = new Date(String(row.start_date).slice(0, 10)).getTime()
  const e = new Date(String(row.end_date).slice(0, 10)).getTime()
  if (isFinite(s) && isFinite(e) && e >= s) row.days = Math.round((e - s) / 86400000) + 1
}

const openBatchLeave = async () => {
  resubmitFrom.value = null
  batchLeaveItems.value = [newBatchRow(), newBatchRow(), newBatchRow()]
  batchLeaveRemark.value = ''
  Object.keys(batchBalanceMap).forEach(k => delete batchBalanceMap[k])
  // 加载在职人员 + 批量请假流程
  try {
    const pres: any = await personnelApi.getActive()
    activePersonnelOptions.value = pres.data || []
  } catch (e) { activePersonnelOptions.value = [] }
  if (!batchLeaveFlow.value) {
    const bf = flowList.value.find(f => f.flow_type === 'batch_leave')
    if (bf) { try { const r: any = await approvalApi.getFlowById(bf.id); batchLeaveFlow.value = r.data } catch (e) { batchLeaveFlow.value = bf } }
  }
  showBatchLeaveDialog.value = true
  await loadBatchBalances()
}

// 重新发起（驳回/撤回后编辑批量请假）
const openBatchLeaveResubmit = async (req: any, records: any[] = []) => {
  const fd = Array.isArray(req.form_data) ? req.form_data : []
  const itemsField = fd.find((f: any) => f.field === 'batch_items')
  let items: any[] = []
  try { items = typeof itemsField?.value === 'string' ? JSON.parse(itemsField.value) : (itemsField?.value || []) } catch { items = [] }
  batchLeaveItems.value = (Array.isArray(items) && items.length)
    ? items.map((it: any) => ({ ...newBatchRow(), ...it, salary_deduct_percent: it.leave_type === '福利假' ? 0 : (Number(it.salary_deduct_percent) || 0) }))
    : [newBatchRow()]
  batchLeaveRemark.value = fd.find((f: any) => f.field === 'reason')?.value || req.remark || ''
  Object.keys(batchBalanceMap).forEach(k => delete batchBalanceMap[k])
  try { const pres: any = await personnelApi.getActive(); activePersonnelOptions.value = pres.data || [] } catch (e) { activePersonnelOptions.value = [] }
  if (!batchLeaveFlow.value) {
    const bf = flowList.value.find(f => f.flow_type === 'batch_leave')
    if (bf) { try { const r: any = await approvalApi.getFlowById(bf.id); batchLeaveFlow.value = r.data } catch (e) { batchLeaveFlow.value = bf } }
  }
  const lastReject = [...records].reverse().find((r: any) => r.action === 'reject')
  resubmitFrom.value = { id: req.id, request_no: req.request_no, status: req.status, reject_comment: lastReject?.comment || '' }
  showBatchLeaveDialog.value = true
  await loadBatchBalances()
}

const submitBatchLeave = async () => {
  if (!batchLeaveFlow.value) { ElMessage.error(t('批量请假流程未加载')); return }
  // 前端校验
  const rows = batchLeaveItems.value
  if (rows.length === 0) { ElMessage.warning(t('请至少录入一条请假明细')); return }
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (!r.personnel_id) { ElMessage.warning(t('第{n}行：请选择人员', { n: i + 1 })); return }
    // 日期非必填：要么都填要么都不填
    const sd = r.start_date ? String(r.start_date).slice(0, 10) : ''
    const ed = r.end_date ? String(r.end_date).slice(0, 10) : ''
    if ((sd && !ed) || (!sd && ed)) { ElMessage.warning(t('第{n}行：开始/结束日期需同时填写或同时留空', { n: i + 1 })); return }
    if (sd && ed && sd > ed) { ElMessage.warning(t('第{n}行：请假日期无效', { n: i + 1 })); return }
    if (!r.days || r.days <= 0) { ElMessage.warning(t('第{n}行：天数必须大于0', { n: i + 1 })); return }
    if (r.leave_type !== '福利假') {
      const pct = Number(r.salary_deduct_percent)
      if (!isFinite(pct) || pct < 0 || pct > 100) { ElMessage.warning(t('第{n}行：事假/病假扣除比例需在0-100', { n: i + 1 })); return }
    }
  }
  // 福利假余额本地预校（后端也会再校）
  const welfareUsed: Record<number, number> = {}
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (r.leave_type === '福利假') {
      const b = batchBalanceMap[r.personnel_id]
      const base = welfareUsed[r.personnel_id] || 0
      welfareUsed[r.personnel_id] = base + Number(r.days)
      if (b) {
        const remain = (Number(b.quota) || 0) - (Number(b.used) || 0) - base
        if (Number(r.days) > remain + 1e-9) {
          ElMessage.error(t('{name} 福利假不足：已用 {used} / 共 {quota}，本批累计超剩余 {remain} 天；超出请改用事假或病假', { name: r.name, used: b.used, quota: b.quota, remain }))
          return
        }
      }
    }
  }
  const batchItems = rows.map(r => {
    const p = activePersonnelOptions.value.find(x => x.id === r.personnel_id)
    return {
      personnel_id: r.personnel_id, name: p?.name || r.name,
      leave_type: r.leave_type,
      start_date: r.start_date ? String(r.start_date).slice(0, 10) : '',
      end_date: r.end_date ? String(r.end_date).slice(0, 10) : '',
      days: Number(r.days),
      salary_deduct_percent: r.leave_type === '福利假' ? 0 : Math.round(Number(r.salary_deduct_percent) || 0)
    }
  })
  const form_data = [
    { field: 'batch_items', label: t('请假明细'), value: JSON.stringify(batchItems) },
    { field: 'reason', label: t('批量说明'), value: batchLeaveRemark.value }
  ]
  submitting.value = true
  try {
    await approvalApi.createRequest({
      flow_id: batchLeaveFlow.value.id, flow_type: 'batch_leave', flow_name: batchLeaveFlow.value.flow_name,
      form_data, title: t('批量请假（{n}条）', { n: batchItems.length }), remark: batchLeaveRemark.value
    })
    ElMessage.success(t('批量请假已提交审批'))
    showBatchLeaveDialog.value = false
    loadMyRequests()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('提交失败'))
  } finally {
    submitting.value = false
  }
}

const loadFlows = async () => {
  try {
    const res: any = await approvalApi.getFlows()
    flowList.value = res.data || []
  } catch (e: any) {
    console.error('加载流程列表失败:', e)
    const msg = e.response?.data?.error || e.message || '加载失败'
    ElMessage.error(t('加载流程列表失败:') + msg)
  }
}

// ================= 批量报销（表格化一行一条） =================
const showBatchExpenseDialog = ref(false)
const batchExpenseItems = ref<any[]>([])
const batchExpenseRemark = ref('')
const batchExpenseAttachments = ref<any[]>([])
const batchExpenseFlow = ref<any>(null)
const bePad2 = (n: number) => String(n).padStart(2, '0')
const beToday = () => { const d = new Date(); return `${d.getFullYear()}-${bePad2(d.getMonth() + 1)}-${bePad2(d.getDate())}` }
const newBatchExpenseRow = () => ({ expense_date: beToday(), expense_category: null, expense_type: null, project_id: null, amount: null, personnel_id: null, description: '', travel_items: [] as TravelItem[] })
const travelDialog = ref(false)
const travelDraft = ref<TravelItem[]>([])
const travelRemark = ref('')
const editingRow = ref<any>(null)
function editTravel(row: any) {
  editingRow.value = row
  travelDraft.value = row.travel_items.length ? readTravelItems(row.travel_items) : [{ ...newTravelItem(), amount: row.amount }]
  travelRemark.value = row.description || ''
  travelDialog.value = true
}
function saveTravel() {
  const error = travelError(travelDraft.value, t)
  if (error) { ElMessage.error(error); return }
  const row = editingRow.value
  row.travel_items = travelDraft.value
  row.description = travelRemark.value.trim()
  row.amount = travelTotal(row.travel_items)
  travelDialog.value = false
}
function onBatchExpenseTypeChange(row: any) {
  if (row.expense_type === travelExpense) {
    if (!row.expense_category) row.expense_category = expenseTypeOpts.value.find(o => o.value === travelExpense)?.parent_value
    editTravel(row)
  } else if (row.travel_items.length) {
    row.travel_items = []
    row.amount = null
  }
}
const addBatchExpenseRow = (row?: any) => { batchExpenseItems.value.push(row ? { ...row } : newBatchExpenseRow()) }
const batchExpenseTotal = computed(() => batchExpenseItems.value.reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0))
const batchExpenseItemsTotal = (val: any) => parseBatchItems(val).reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0)
const batchExpenseProjectName = (id: any) => (projectOptions.value as any[]).find((p: any) => Number(p.id) === Number(id))?.project_name || (id ? `#${id}` : '-')
// 类别→类型联动：与单条报销同口径（字典 parent_value），历史值保留避免显示丢失
const batchExpenseTypeOpts = (row: any) => {
  const list = row.expense_category ? expenseTypeOpts.value.filter((o: any) => o.parent_value === row.expense_category) : expenseTypeOpts.value
  if (row.expense_type && !list.some((o: any) => o.value === row.expense_type)) {
    const cur = expenseTypeOpts.value.find((o: any) => o.value === row.expense_type)
    if (cur) return [cur, ...list]
  }
  return list
}
const onBatchExpenseCategoryChange = (row: any) => {
  const hit = expenseTypeOpts.value.find((o: any) => o.value === row.expense_type)
  if (row.expense_type && hit?.parent_value !== row.expense_category) {
    row.expense_type = null
    onBatchExpenseTypeChange(row)
  }
}
const loadBatchExpenseOptions = async () => {
  await Promise.all([loadExpenseDictOptions(), loadExpensePersonnelOptions(), loadProjects()])
  if (!batchExpenseFlow.value) {
    const bf = flowList.value.find(f => f.flow_type === 'batch_expense')
    if (bf) { try { const r: any = await approvalApi.getFlowById(bf.id); batchExpenseFlow.value = r.data } catch (e) { batchExpenseFlow.value = bf } }
  }
}
const openBatchExpense = async () => {
  resubmitFrom.value = null
  batchExpenseItems.value = [newBatchExpenseRow(), newBatchExpenseRow()]
  batchExpenseRemark.value = ''
  batchExpenseAttachments.value = []
  await loadBatchExpenseOptions()
  showBatchExpenseDialog.value = true
}
// 重新发起（驳回/撤回后编辑批量报销）
const openBatchExpenseResubmit = async (req: any, records: any[] = []) => {
  const fd = Array.isArray(req.form_data) ? req.form_data : []
  const itemsField = fd.find((f: any) => f.field === 'batch_items')
  let items: any[] = []
  try { items = typeof itemsField?.value === 'string' ? JSON.parse(itemsField.value) : (itemsField?.value || []) } catch { items = [] }
  batchExpenseItems.value = (Array.isArray(items) && items.length)
    ? items.map((it: any) => ({ ...newBatchExpenseRow(), ...it, travel_items: readTravelItems(it.travel_items) }))
    : [newBatchExpenseRow()]
  batchExpenseRemark.value = fd.find((f: any) => f.field === 'reason')?.value || req.remark || ''
  const attField = fd.find((f: any) => f.field === 'attachments')
  try { batchExpenseAttachments.value = attField ? (typeof attField.value === 'string' ? JSON.parse(attField.value) : (attField.value || [])) : [] } catch { batchExpenseAttachments.value = [] }
  await loadBatchExpenseOptions()
  const lastReject = [...records].reverse().find((r: any) => r.action === 'reject')
  resubmitFrom.value = { id: req.id, request_no: req.request_no, status: req.status, reject_comment: lastReject?.comment || '' }
  showBatchExpenseDialog.value = true
}
const submitBatchExpense = async () => {
  if (!batchExpenseFlow.value) { ElMessage.error(t('批量报销流程未加载')); return }
  const rows = batchExpenseItems.value
  if (rows.length === 0) { ElMessage.warning(t('请至少录入一条报销明细')); return }
  if (rows.length > 500) { ElMessage.warning(t('单次批量报销不能超过500条')); return }
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (!r.expense_date) { ElMessage.error(t('第{n}行：请填写费用日期', { n: i + 1 })); return }
    if (!r.expense_category) { ElMessage.error(t('第{n}行：请选择支出类别', { n: i + 1 })); return }
    if (!r.expense_type) { ElMessage.error(t('第{n}行：请选择费用类型', { n: i + 1 })); return }
    if (r.expense_type === travelExpense) {
      const error = checkTravel(r)
      if (error) { ElMessage.error(t('报销第{n}行：{error}', { n: i + 1, error })); return }
      r.amount = travelTotal(r.travel_items)
    }
    if (!(Number(r.amount) > 0)) { ElMessage.error(t('第{n}行：报销金额必须大于0', { n: i + 1 })); return }
    if (!r.project_id) { ElMessage.error(t('第{n}行：请选择所属项目', { n: i + 1 })); return }
  }
  const items = rows.map((r: any) => ({
    expense_date: String(r.expense_date).slice(0, 10),
    expense_category: r.expense_category,
    expense_type: r.expense_type,
    ...(r.expense_type === travelExpense ? { travel_items: r.travel_items } : {}),
    project_id: r.project_id || null,
    amount: Math.round(Number(r.amount) * 100) / 100,
    personnel_id: r.personnel_id || null,
    personnel_name: r.personnel_id ? ((activePersonnelOptions.value as any[]).find((p: any) => p.id === Number(r.personnel_id))?.name || null) : null,
    description: String(r.description || '').trim() || null
  }))
  const form_data = [
    { field: 'batch_items', label: t('报销明细'), value: JSON.stringify(items) },
    { field: 'reason', label: t('批量说明'), value: batchExpenseRemark.value },
    { field: 'attachments', label: t('附件凭证'), value: JSON.stringify(batchExpenseAttachments.value || []) }
  ]
  submitting.value = true
  try {
    await approvalApi.createRequest({
      flow_id: batchExpenseFlow.value.id, flow_type: 'batch_expense', flow_name: batchExpenseFlow.value.flow_name,
      form_data, title: t('批量报销（{n}条）', { n: items.length }), remark: batchExpenseRemark.value
    })
    ElMessage.success(t('批量报销已提交审批'))
    showBatchExpenseDialog.value = false
    loadMyRequests()
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.error || e?.message || t('提交失败'))
  } finally {
    submitting.value = false
  }
}

const openFlowForm = async (flow: any) => {
  if (flow.flow_type === 'batch_leave') { await openBatchLeave(); return }
  if (flow.flow_type === 'batch_expense') { await openBatchExpense(); return }
  resubmitFrom.value = null
  currentFlow.value = null
  try {
    const res: any = await approvalApi.getFlowById(flow.id)
    currentFlow.value = res.data
  } catch (e) {
    ElMessage.error(t('获取流程详情失败'))
    return
  }

  Object.keys(formData).forEach(k => delete formData[k])
  paymentEquipments.value = []
  loadedContractNo.value = ''
  if (currentFlow.value?.form_schema) {
    for (const field of currentFlow.value.form_schema) {
      if (field.type === 'upload') {
        formData[field.field] = []
      } else if (field.type === 'travel_items') {
        formData[field.field] = []
      } else {
        formData[field.field] = field.default || ''
      }
    }
  }
  formRemark.value = ''
  formSession.value++

  await Promise.all([loadProjects(), loadContracts()])

  // 费用报销：费用日期默认当天，加载支出类别/费用类型字典选项
  if (flow.flow_type === 'expense_reimburse') {
    if (!formData.expense_date) {
      const d = new Date()
      formData.expense_date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
    }
    await loadExpenseDictOptions()
    await loadExpensePersonnelOptions()
    // 报销人员默认当前登录账号关联的人员档案
    if (!formData.personnel_id) formData.personnel_id = userStore.userInfo?.personnel_id || null
  }

  // 请假申请：加载假期余额
  if (flow.flow_type === 'leave') {
    await loadLeaveBalances()
  }

  // 如果是设备采购申请，申请日期默认当天，加载设备类型
  if (flow.flow_type === 'equipment_purchase') {
    if (!formData.apply_date) {
      const d = new Date()
      formData.apply_date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
    }
    try {
      const api = await import('../api')
      const res: any = await api.equipmentApi.getTypes()
      equipmentTypeOptions.value = res.data || []
    } catch (e) {
      console.error('加载设备类型失败', e)
      equipmentTypeOptions.value = []
    }
  }

  // 设备付款申请：付款日期默认当天，加载各设备欠款/逾期/当月应还信息
  if (flow.flow_type === 'payment') {
    if (!formData.payment_date) {
      const d = new Date()
      formData.payment_date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
    }
    await loadRepaymentInfo()
  }

  showFormDialog.value = true
}

// 加载当前用户假期余额
const loadLeaveBalances = async () => {
  try {
    const res: any = await leaveApi.getMyBalance()
    leaveBalances.value = res.data?.balances || []
  } catch (e) {
    leaveBalances.value = []
  }
}

// 限额假期（福利假）天数不足提示：选中类型且天数超剩余时展示，并阻断提交
const leaveInsufficientTip = computed(() => {
  if (currentFlow.value?.flow_type !== 'leave') return ''
  const type = formData.leave_type
  if (!type) return ''
  const b = leaveBalances.value.find(x => x.leave_type === type)
  if (!b || b.unlimited) return ''
  const days = Number(formData.duration_days) || 0
  if (days <= 0 || days <= (b.balance ?? 0) + 1e-9) return ''
  return t('{type}天数不足：已用 {used} / 共 {quota} 天，剩余 {balance} 天，无法申请 {days} 天；请改请事假或病假（按工资扣除比例扣薪，不限天数）', { type, used: b.used, quota: b.quota, balance: b.balance, days })
})

// 请假表单：开始/结束日期变化时自动计算请假天数
watch(
  () => [formData.start_date, formData.end_date],
  ([start, end]) => {
    if (currentFlow.value?.flow_type !== 'leave') return
    if (!start || !end) return
    const s = new Date(String(start).slice(0, 10)).getTime()
    const e = new Date(String(end).slice(0, 10)).getTime()
    if (!isFinite(s) || !isFinite(e) || e < s) return
    formData.duration_days = Math.round((e - s) / 86400000) + 1
  }
)

// 重新发起（驳回/撤回后编辑再提交）
const openResubmitForm = async (row: any) => {
  let detail: any = null
  try {
    const res: any = await approvalApi.getRequestDetail(row.id)
    detail = res
  } catch (e) {
    ElMessage.error(t('获取原单据详情失败'))
    return
  }
  const req = detail.data
  if (!req) return

  if (req.flow_type === 'batch_leave') {
    await openBatchLeaveResubmit(req, detail.records || [])
    return
  }
  if (req.flow_type === 'batch_expense') {
    await openBatchExpenseResubmit(req, detail.records || [])
    return
  }

  try {
    const res: any = await approvalApi.getFlowById(req.flow_id)
    currentFlow.value = res.data
  } catch (e) {
    ElMessage.error(t('获取流程定义失败'))
    return
  }

  // 重置表单
  Object.keys(formData).forEach(k => delete formData[k])
  paymentEquipments.value = []
  restoringForm.value = true

  // 回填原单数据
  const formArr: any[] = Array.isArray(req.form_data) ? req.form_data : []
  const byField = new Map(formArr.map((f: any) => [f.field, f.value]))

  if (currentFlow.value?.form_schema) {
    for (const field of currentFlow.value.form_schema) {
      const val = byField.get(field.field)
      if (field.type === 'upload') {
        formData[field.field] = getUploadFiles({ value: val }).map((f: any) => ({ ...f }))
      } else if (field.field === 'equipment_payments') {
        try {
          const arr = typeof val === 'string' ? JSON.parse(val) : val
          paymentEquipments.value = Array.isArray(arr) ? arr : []
        } catch { paymentEquipments.value = [] }
        formData[field.field] = val ?? ''
      } else if (field.field === 'travel_items') {
        formData[field.field] = readTravelItems(val)
        if (formData.expense_type === travelExpense && !formData[field.field].length) {
          formData[field.field] = [{
            ...newTravelItem(), kind: byField.get('travel_kind') || '', amount: Number(byField.get('amount')) || null,
            start_date: byField.get('hotel_start_date') || '', end_date: byField.get('hotel_end_date') || '',
            departure: byField.get('departure_place') || '', arrival: byField.get('arrival_place') || ''
          }]
        }
      } else if (field.field === 'production_year') {
        // 生产年份归一为 YYYY（历史单据可能存 YYYY-MM-DD）
        formData[field.field] = val ? String(val).slice(0, 4) : ''
      } else {
        formData[field.field] = val ?? (field.default || '')
      }
    }
  }
  loadedContractNo.value = formData.contract_no || ''
  formRemark.value = req.remark || ''
  formSession.value++

  // 记录驳回意见（用于提示）
  const records: any[] = detail.records || []
  const lastReject = [...records].reverse().find((r: any) => r.action === 'reject')
  resubmitFrom.value = {
    id: req.id,
    request_no: req.request_no,
    status: req.status,
    reject_comment: lastReject?.comment || ''
  }

  await Promise.all([loadProjects(), loadContracts()])
  restoringForm.value = false
  // 费用报销：重新发起时也加载字典选项
  if (currentFlow.value.flow_type === 'expense_reimburse') {
    await loadExpenseDictOptions()
    await loadExpensePersonnelOptions()
  }
  if (currentFlow.value.flow_type === 'equipment_purchase') {
    try {
      const api = await import('../api')
      const res: any = await api.equipmentApi.getTypes()
      equipmentTypeOptions.value = res.data || []
    } catch (e) {
      equipmentTypeOptions.value = []
    }
  }
  // 请假申请：重新发起时也加载假期余额
  if (currentFlow.value.flow_type === 'leave') {
    await loadLeaveBalances()
  }
  // 设备付款申请：重新发起时加载还款信息
  if (currentFlow.value.flow_type === 'payment') {
    await loadRepaymentInfo()
  }

  showFormDialog.value = true
}

const loadProjects = async () => {
  try {
    const res: any = await projectApi.getList({ status: 1 })
    projectOptions.value = res.data || []
  } catch (e) { /* ignore */ }
}

// 开票申请：选取归属项目后自动加载项目档案里的客户名称（非必填，仍可手工修改）
const onProjectFieldChange = (field: any, val: any) => {
  if (currentFlow.value?.flow_type !== 'invoice_request' || field.field !== 'project_id') return
  const proj: any = (projectOptions.value as any[]).find((p: any) => Number(p.id) === Number(val))
  formData.buyer_name = proj?.customer_name || ''
}

const loadContracts = async () => {
  try {
    const api = await import('../api')
    // 从设备列表汇总唯一采购合同编号及设备台数，供模糊匹配候选展示
    const res: any = await api.equipmentApi.getList()
    equipmentCache.value = res.data || []
    const countMap = new Map<string, number>()
    for (const eq of equipmentCache.value as any[]) {
      if (eq.purchase_contract_no) countMap.set(eq.purchase_contract_no, (countMap.get(eq.purchase_contract_no) || 0) + 1)
    }
    contractOptions.value = [...countMap.entries()].map(([no, count]) => ({ id: no, contract_no: no, count }))
  } catch (e) { /* ignore */ }
}

// 字段显隐：审批人专用字段不对申请人展示；show_when 条件组（AND）全部满足才展示（如差旅住宿/机票分支）
const shouldShowField = (field: any) => {
  if (field.approver_only) return false
  if (Array.isArray(field.show_when)) {
    return field.show_when.every((c: any) => String(formData[c.field] ?? '') === String(c.value))
  }
  return true
}

// 跨月结算（开票申请）：区间校验状态 + 按天数比例拆分预览（与后端 syncInvoiceIncome 同口径）
const crossMonthState = computed<any>(() => {
  if (currentFlow.value?.flow_type !== 'invoice_request' || String(formData.invoice_month || '') !== '跨月') return null
  const start = String(formData.settle_start_date || '').slice(0, 10)
  const end = String(formData.settle_end_date || '').slice(0, 10)
  const re = /^\d{4}-\d{2}-\d{2}$/
  if (!re.test(start) || !re.test(end)) return { status: 'incomplete' }
  if (end < start) return { status: 'invalid', message: t('结算结束日期不能早于开始日期') }
  const [sy, sm, sd] = start.split('-').map(Number)
  const [ey, em, ed] = end.split('-').map(Number)
  if ((ey * 12 + em) - (sy * 12 + sm) !== 1) return { status: 'invalid', message: t('跨月结算区间须恰好跨越两个自然月') }
  const d1 = new Date(sy, sm, 0).getDate() - sd + 1
  const d2 = ed
  const total = d1 + d2
  const amount = Number(formData.amount) || 0
  const a1 = Math.round((amount * d1) / total * 100) / 100
  const a2 = Math.round((amount - a1) * 100) / 100
  return { status: 'ok', m1: start.slice(0, 7), d1, a1, m2: end.slice(0, 7), d2, a2 }
})

// 字段占列：紧凑字段半行（2 个一行），上传/文本域/特殊大字段占整行
const fieldSpan = (field: any): number => {
  const fullTypes = ['upload', 'textarea']
  const fullFields = ['equipment_payments', 'contract_no', 'travel_items']
  if (fullTypes.includes(field.type) || fullFields.includes(field.field)) return 24
  return 12
}

// 费用报销：金额+所属项目第二行，附件上传独占整行大横排
const renderSchema = computed(() => {
  const schema = currentFlow.value?.form_schema || []
  if (currentFlow.value?.flow_type !== 'expense_reimburse') return schema
  const order = ['personnel_id', 'expense_date', 'amount', 'project_id', 'expense_category', 'expense_type', 'travel_items', 'attachments', 'description']
  return [...schema].sort((a: any, b: any) => {
    const ia = order.indexOf(a.field), ib = order.indexOf(b.field)
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  })
})

// 提交申请
const submitRequest = async () => {
  if (!formRef.value) return

  // 请假：限额假期天数不足时阻断提交
  if (leaveInsufficientTip.value) {
    ElMessage.error(leaveInsufficientTip.value)
    return
  }

  // 设备付款单校验
  if (currentFlow.value?.flow_type === 'payment' && paymentEquipments.value.length > 0) {
    const total = totalPaymentAmount.value
    const required = Number(formData.total_amount) || 0
    if (Math.abs(total - required) > 0.01) {
      ElMessage.error(t('设备金额合计 Rp {a} 与还款总金额 Rp {b} 不匹配', { a: total.toFixed(2), b: required.toFixed(2) }))
      return
    }
    if (paymentEquipments.value.some((eq: any) => !eq.amount || eq.amount <= 0)) {
      ElMessage.error(t('部分设备金额未填写或为0'))
      return
    }
  }

  if (isTravelExpense.value) {
    const error = checkTravel(formData)
    if (error) { ElMessage.error(error); return }
    formData.amount = travelItemsTotal.value
  }

  // 开票申请：跨月结算区间校验（起止必填且恰好跨越两个自然月）
  if (crossMonthState.value && crossMonthState.value.status !== 'ok') {
    ElMessage.error(crossMonthState.value.status === 'incomplete' ? t('请填写结算起止日期') : crossMonthState.value.message)
    return
  }

  await formRef.value.validate(async (valid: boolean) => {
    if (!valid) return
    submitting.value = true
    try {
      const form_data: any[] = []
      if (currentFlow.value?.form_schema) {
        for (const field of currentFlow.value.form_schema) {
          // 条件字段未满足展示条件时不随单提交（如选了机票就不带住宿日期）
          if (field.show_when && !shouldShowField(field)) continue
          let value = formData[field.field]
          // 附件字段序列化为 JSON 字符串
          if (field.type === 'upload' && Array.isArray(value)) {
            value = JSON.stringify(value)
          }
          // 设备还款明细字段
          if (field.field === 'equipment_payments') {
            value = JSON.stringify(paymentEquipments.value)
          }
          // 差旅事由多行：序列化随单提交，归档时逐行写入支出明细
          if (field.field === 'travel_items') {
            value = JSON.stringify(travelItems.value)
          }
          const entry: any = {
            field: field.field,
            label: field.label,
            value: value
          }
          // 报销人员：详情展示姓名工号而非 ID
          if (field.field === 'personnel_id' && value) {
            const p = activePersonnelOptions.value.find((x: any) => x.id === Number(value))
            if (p) entry.display_value = `${p.name} (${p.employee_id})`
          }
          form_data.push(entry)
        }
      }

      let title = currentFlow.value.flow_name
      if (currentFlow.value.flow_type === 'general' && formData.title) {
        title = formData.title
      }

      await approvalApi.createRequest({
        flow_id: currentFlow.value.id,
        flow_type: currentFlow.value.flow_type,
        flow_name: currentFlow.value.flow_name,
        form_data: form_data,
        title: title,
        remark: formRemark.value
      })

      ElMessage.success(t('申请已提交'))
      showFormDialog.value = false
      loadMyRequests()
      loadBadges()
    } catch (e: any) {
      ElMessage.error(e.response?.data?.error || t('提交失败'))
    } finally {
      submitting.value = false
    }
  })
}

const loadMyRequests = async () => {
  myLoading.value = true
  try {
    const params: any = { page: myPage.value, page_size: myPageSize.value }
    if (myFilter.flow_type) params.flow_type = myFilter.flow_type
    if (myFilter.status) params.status = myFilter.status
    if (myFilter.keyword.trim()) params.keyword = myFilter.keyword.trim()
    const res: any = await approvalApi.getMyRequests(params)
    myRequests.value = res.data || []
    myTotal.value = Number(res.total) || 0
    if (res.stats) myStats.value = { ...myStats.value, ...res.stats }
    // 页码越界回退（撤回/审批后当前页可能为空）
    const maxPage = Math.max(1, Math.ceil(myTotal.value / myPageSize.value))
    if (myPage.value > maxPage) {
      myPage.value = maxPage
      return loadMyRequests()
    }
  } catch (e: any) {
    console.error('加载我的申请失败:', e)
    const msg = e.response?.data?.error || e.message || '加载失败'
    ElMessage.error(t('加载我的申请失败:') + msg)
  } finally {
    myLoading.value = false
  }
}

const resetMyFilter = () => {
  Object.assign(myFilter, { flow_type: '', status: '', keyword: '' })
  searchMy()
}

const loadPendingRequests = async () => {
  pendingLoading.value = true
  try {
    const params: any = { page: pendingPage.value, page_size: pendingPageSize.value }
    if (pendingFilter.flow_type) params.flow_type = pendingFilter.flow_type
    if (pendingFilter.keyword.trim()) params.keyword = pendingFilter.keyword.trim()
    const res: any = await approvalApi.getPendingRequests(params)
    pendingRequests.value = res.data || []
    pendingTotal.value = Number(res.total) || 0
    if (res.stats) {
      pendingStats.value = { ...pendingStats.value, ...res.stats }
      pendingBadge.value = pendingStats.value.total
    }
    const maxPage = Math.max(1, Math.ceil(pendingTotal.value / pendingPageSize.value))
    if (pendingPage.value > maxPage) {
      pendingPage.value = maxPage
      return loadPendingRequests()
    }
  } catch (e: any) {
    console.error('加载待审批列表失败:', e)
    const msg = e.response?.data?.error || e.message || '加载失败'
    ElMessage.error(t('加载待审批列表失败:') + msg)
  } finally {
    pendingLoading.value = false
  }
}

const resetPendingFilter = () => {
  Object.assign(pendingFilter, { flow_type: '', keyword: '' })
  searchPending()
}

const loadCcRequests = async () => {
  ccLoading.value = true
  try {
    const params: any = { page: ccPage.value, page_size: ccPageSize.value }
    if (ccFilter.flow_type) params.flow_type = ccFilter.flow_type
    if (ccFilter.status) params.status = ccFilter.status
    if (ccFilter.keyword.trim()) params.keyword = ccFilter.keyword.trim()
    if (ccFilter.unread) params.unread = 'true'
    const res: any = await approvalApi.getCcRequests(params)
    ccRequests.value = res.data || []
    ccTotal.value = Number(res.total) || 0
    if (res.stats) {
      ccStats.value = { ...ccStats.value, ...res.stats }
      ccUnreadCount.value = ccStats.value.unread
    }
    const maxPage = Math.max(1, Math.ceil(ccTotal.value / ccPageSize.value))
    if (ccPage.value > maxPage) {
      ccPage.value = maxPage
      return loadCcRequests()
    }
  } catch (e: any) {
    console.error('加载抄送列表失败:', e)
    const msg = e.response?.data?.error || e.message || '加载失败'
    ElMessage.error(t('加载抄送列表失败:') + msg)
  } finally {
    ccLoading.value = false
  }
}

const resetCcFilter = () => {
  Object.assign(ccFilter, { flow_type: '', status: '', keyword: '', unread: false })
  searchCc()
}

// 加载 Tab 角标数据
const loadBadges = async () => {
  try {
    const [pendingRes, ccRes]: any = await Promise.all([
      approvalApi.getPendingCount(),
      approvalApi.getCcUnreadCount()
    ])
    pendingBadge.value = pendingRes.data?.count || 0
    ccUnreadCount.value = ccRes.data?.count || 0
  } catch (e) {
    console.error('加载角标数据失败:', e)
  }
}

// 查看抄送详情（标记为已读，同步刷新未读角标与列表红点）
const viewCcDetail = async (row: any) => {
  try {
    // 标记为已读
    await approvalApi.markCcRead(row.id)
    // 更新角标与列表已读状态
    await Promise.all([loadBadges(), loadCcRequests()])
    // 打开详情
    await viewDetail(row)
  } catch (e) {
    console.error('标记已读失败:', e)
    // 即使标记失败也打开详情
    await viewDetail(row)
  }
}

const openApproval = async (row: any) => {
  try {
    const res: any = await approvalApi.getRequestDetail(row.id)
    approvalData.value = { ...res.data, current_approvers: res.current_approvers || [] }
    approvalRecords.value = res.records || []
    approvalComment.value = ''
    canApprove.value = !!res.can_approve
    approveHint.value = res.approve_hint || ''
    incomeSynced.value = !!res.income_synced
    isFinalLevel.value = !!res.is_final_level
    applicantLeaveBalances.value = res.applicant_leave_balance || []
    // 请假单：预填工资扣除比例（若已填写过）
    if (res.data?.flow_type === 'leave') {
      const lfd = Array.isArray(res.data?.form_data) ? res.data.form_data : []
      const dp = lfd.find((f: any) => f.field === 'salary_deduct_percent')
      const dpVal = dp ? Number(dp.value) : NaN
      leaveDeductInput.value = dp && isFinite(dpVal) && String(dp.value ?? '') !== '' && dp.value !== '-' ? dpVal : null
    } else {
      leaveDeductInput.value = null
    }
    // 回款金额输入框预填当前单据已记录的值
    const fd = Array.isArray(res.data?.form_data) ? res.data.form_data : []
    const pf = fd.find((f: any) => f.field === 'payment_amount')
    const pfVal = pf ? Number(pf.value) : NaN
    paymentAmountInput.value = pf && isFinite(pfVal) && String(pf.value ?? '') !== '' && pf.value !== '-' ? pfVal : null
    showApprovalDialog.value = true
  } catch (e) {
    ElMessage.error(t('获取详情失败'))
  }
}

// 开票申请：最后一级审批人点击「更新数据」——记录回款金额并提交收入明细
const handleSyncIncome = async () => {
  if (!approvalData.value) return
  if (paymentAmountInput.value === null || paymentAmountInput.value === undefined || isNaN(Number(paymentAmountInput.value))) {
    ElMessage.warning(t('请先输入回款金额'))
    return
  }
  const fd = Array.isArray(approvalData.value.form_data) ? approvalData.value.form_data : []
  const invoiceAmount = Number(fd.find((f: any) => f.field === 'amount')?.value) || 0
  const paymentAmount = Number(paymentAmountInput.value) || 0
  const matched = Math.abs(invoiceAmount - paymentAmount) <= 0.005
  const tip = matched
    ? t('将记录回款金额 Rp {amt} 并提交收入明细（与开票金额一致，提交后审批可通过结束流程）。是否继续？', { amt: paymentAmount.toFixed(2) })
    : t('回款金额 Rp {amt} 与开票金额 Rp {inv} 不一致，提交收入明细后仍无法通过审批结束流程，需金额一致后才可提交。是否继续？', { amt: paymentAmount.toFixed(2), inv: invoiceAmount.toFixed(2) })
  try {
    await ElMessageBox.confirm(tip, t('更新数据'), { type: matched ? 'success' : 'warning' })
  } catch {
    return
  }
  syncingData.value = true
  try {
    const res: any = await approvalApi.syncRequestIncome(approvalData.value.id, { payment_amount: paymentAmount })
    ElMessage.success(res.message || t('数据已更新并提交收入明细'))
    // 刷新单据详情与待审批列表
    const detail: any = await approvalApi.getRequestDetail(approvalData.value.id)
    approvalData.value = { ...detail.data, current_approvers: detail.current_approvers || [] }
    approvalRecords.value = detail.records || []
    incomeSynced.value = !!detail.income_synced
    loadPendingRequests()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('更新数据失败'))
  } finally {
    syncingData.value = false
  }
}

const doApprove = async (action: string) => {
  // 请假申请最后一级：必须填写工资扣除比例
  if (
    action === 'approve' &&
    approvalData.value?.flow_type === 'leave' &&
    Number(approvalData.value?.current_level) >= Number(approvalData.value?.total_levels)
  ) {
    if (leaveDeductInput.value === null || leaveDeductInput.value === undefined || !isFinite(Number(leaveDeductInput.value))) {
      ElMessage.warning(t('最后一级审批必须填写工资扣除比例（0-100，0=不扣除，100=全额扣除）'))
      return
    }
  }
  // 开票申请最后一级：回款金额与开票金额一致才能提交结束流程
  if (
    action === 'approve' &&
    approvalData.value?.flow_type === 'invoice_request' &&
    isFinalLevel.value &&
    Number(approvalData.value?.current_level) >= Number(approvalData.value?.total_levels)
  ) {
    const fd = Array.isArray(approvalData.value.form_data) ? approvalData.value.form_data : []
    const invoiceAmount = Number(fd.find((f: any) => f.field === 'amount')?.value) || 0
    const rawPayment = fd.find((f: any) => f.field === 'payment_amount')?.value
    const paymentAmount = (rawPayment === '' || rawPayment === '-' || rawPayment == null) ? NaN : Number(rawPayment)
    if (!isFinite(paymentAmount) || Math.abs(invoiceAmount - paymentAmount) > 0.005) {
      ElMessage.warning(t('回款金额与开票金额（Rp {amt}）不一致，请先通过「更新数据」提交收入明细并核对回款金额', { amt: invoiceAmount.toFixed(2) }))
      return
    }
  }
  const actionText = action === 'approve' ? t('同意') : t('驳回')
  try {
    await ElMessageBox.confirm(t('确定要{action}此申请吗？', { action: actionText }), t('确认'), {
      type: action === 'approve' ? 'success' : 'warning'
    })
  } catch {
    return
  }

  try {
    await approvalApi.approveRequest(approvalData.value.id, {
      action,
      comment: approvalComment.value,
      salary_deduct_percent: approvalData.value?.flow_type === 'leave' ? leaveDeductInput.value : undefined
    })
    ElMessage.success(action === 'approve' ? t('已同意') : t('已驳回'))
    showApprovalDialog.value = false
    loadPendingRequests()
    loadBadges()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('操作失败'))
  }
}

const viewDetail = async (row: any) => {
  try {
    const res: any = await approvalApi.getRequestDetail(row.id)
    detailData.value = { ...res.data, current_approvers: res.current_approvers || [] }
    detailRecords.value = res.records || []
    showDetailDialog.value = true
  } catch (e) {
    ElMessage.error(t('获取详情失败'))
  }
}

const handleWithdraw = async (row: any) => {
  await ElMessageBox.confirm(t('确定要撤回此申请吗？'), t('确认'), { type: 'warning' })
  try {
    await approvalApi.withdrawRequest(row.id)
    ElMessage.success(t('已撤回'))
    loadMyRequests()
    loadBadges()
  } catch (e: any) {
    ElMessage.error(e.response?.data?.error || t('撤回失败'))
  }
}

// 获取流程审批人数量
const getFlowApproverCount = (flowId: number) => {
  return flowApproverCountMap.value[flowId] || 0
}

// 获取流程抄送人数量
const getFlowCcCount = (flowId: number) => {
  return flowCcCountMap.value[flowId] || 0
}

// 加载所有流程的审批人配置
const loadAllApproversConfig = async () => {
  if (!isAdmin.value) return
  settingsLoading.value = true
  try {
    const res: any = await approvalApi.getAllApprovers()
    const data = res.data || {}
    // 统计每个流程的审批级别数
    const countMap: Record<number, number> = {}
    Object.values(data).forEach((flowData: any) => {
      if (flowData.approvers && flowData.approvers.length > 0) {
        const maxLevel = Math.max(...flowData.approvers.map((a: any) => a.approval_level))
        countMap[flowData.id] = maxLevel
      } else {
        countMap[flowData.id] = 0
      }
    })
    flowApproverCountMap.value = countMap
  } catch (e) {
    console.error('加载审批人配置失败:', e)
  } finally {
    settingsLoading.value = false
  }
}

// 加载所有流程的抄送人配置
const loadAllCcConfig = async () => {
  if (!isAdmin.value) return
  try {
    const res: any = await approvalApi.getAllCc()
    const data = res.data || {}
    const countMap: Record<number, number> = {}
    Object.values(data).forEach((flowData: any) => {
      countMap[flowData.id] = flowData.cc_users ? flowData.cc_users.length : 0
    })
    flowCcCountMap.value = countMap
  } catch (e) {
    console.error('加载抄送人配置失败:', e)
  }
}

// 打开抄送人设置对话框
const openCcSettings = async (flow: any) => {
  currentFlowForCc.value = flow
  await loadAvailableApprovers()
  
  try {
    const res: any = await approvalApi.getFlowCc(flow.id)
    const ccList = res.data || []
    ccUsersList.value = ccList.map((c: any) => ({
      cc_id: c.cc_id,
      cc_name: c.cc_name
    }))
    if (ccUsersList.value.length === 0) {
      ccUsersList.value.push({ cc_id: null, cc_name: '' })
    }
  } catch (e) {
    console.error('加载抄送人配置失败:', e)
    ccUsersList.value = [{ cc_id: null, cc_name: '' }]
  }
  
  showCcDialog.value = true
}

// 添加抄送人
const addCcUser = () => {
  ccUsersList.value.push({ cc_id: null, cc_name: '' })
}

// 删除抄送人
const removeCcUser = (index: number) => {
  ccUsersList.value.splice(index, 1)
}

// 抄送人选择变化
const handleCcChange = (index: number, ccId: number) => {
  const person = availableApprovers.value.find(p => p.id === ccId)
  if (person) {
    ccUsersList.value[index].cc_name = person.name
  }
}

// 保存抄送人设置
const saveCcSettings = async () => {
  if (!currentFlowForCc.value) return
  
  // 验证所有抄送人都已选择
  for (const cc of ccUsersList.value) {
    if (!cc.cc_id) {
      ElMessage.error(t('请选择所有抄送人'))
      return
    }
  }
  
  savingCc.value = true
  try {
    const ccList = ccUsersList.value.map(cc => ({
      cc_type: 'personnel',
      cc_id: cc.cc_id,
      cc_name: cc.cc_name
    }))
    
    await approvalApi.saveFlowCc(currentFlowForCc.value.id, ccList)
    ElMessage.success(t('抄送人设置已保存'))
    showCcDialog.value = false
    loadAllCcConfig()
  } catch (e: any) {
    console.error('保存抄送人设置失败:', e)
    ElMessage.error(e.response?.data?.error || t('保存失败'))
  } finally {
    savingCc.value = false
  }
}

// 加载可用审批人列表
const loadAvailableApprovers = async () => {
  try {
    const res: any = await approvalApi.getAvailableApprovers()
    availableApprovers.value = res.data?.personnel || []
  } catch (e) {
    console.error('加载可用审批人失败:', e)
    availableApprovers.value = []
  }
}

// 打开审批人设置对话框
const openApproverSettings = async (flow: any) => {
  currentFlowForSettings.value = flow
  await loadAvailableApprovers()
  
  // 加载当前流程的审批人配置
  try {
    const res: any = await approvalApi.getFlowApprovers(flow.id)
    const approvers = res.data || []
    
    // 按审批级别分组
    const levelMap: Record<number, any[]> = {}
    approvers.forEach((a: any) => {
      if (!levelMap[a.approval_level]) {
        levelMap[a.approval_level] = []
      }
      levelMap[a.approval_level].push({
        approver_id: a.approver_id,
        approver_name: a.approver_name
      })
    })
    
    // 转换为数组格式
    const levels = Object.keys(levelMap)
      .sort((a, b) => Number(a) - Number(b))
      .map(level => ({
        approval_level: Number(level),
        approvers: levelMap[Number(level)]
      }))
    
    // 如果没有配置，默认添加一级
    if (levels.length === 0) {
      levels.push({
        approval_level: 1,
        approvers: [{ approver_id: null, approver_name: '' }]
      })
    }
    
    approverLevels.value = levels
  } catch (e) {
    console.error('加载审批人配置失败:', e)
    approverLevels.value = [{
      approval_level: 1,
      approvers: [{ approver_id: null, approver_name: '' }]
    }]
  }
  
  showApproverDialog.value = true
}

// 添加审批级别
const addApproverLevel = () => {
  const newLevel = approverLevels.value.length + 1
  approverLevels.value.push({
    approval_level: newLevel,
    approvers: [{ approver_id: null, approver_name: '' }]
  })
}

// 删除审批级别
const removeApproverLevel = (index: number) => {
  approverLevels.value.splice(index, 1)
  // 重新编号
  approverLevels.value.forEach((level, idx) => {
    level.approval_level = idx + 1
  })
}

// 添加审批人
const addApprover = (level: any) => {
  level.approvers.push({ approver_id: null, approver_name: '' })
}

// 删除审批人
const removeApprover = (level: any, index: number) => {
  if (level.approvers.length > 1) {
    level.approvers.splice(index, 1)
  }
}

// 审批人选择变化
const handleApproverChange = (level: any, index: number, approverId: number) => {
  const person = availableApprovers.value.find(p => p.id === approverId)
  if (person) {
    level.approvers[index].approver_name = person.name
  }
}

// 保存审批人设置
const saveApproverSettings = async () => {
  if (!currentFlowForSettings.value) return
  
  // 验证所有审批人都已选择
  for (const level of approverLevels.value) {
    for (const approver of level.approvers) {
      if (!approver.approver_id) {
        ElMessage.error(t('请选择所有审批人'))
        return
      }
    }
  }
  
  savingApprovers.value = true
  try {
    // 扁平化审批人列表
    const approversList = approverLevels.value.flatMap(level =>
      level.approvers.map(approver => ({
        approval_level: level.approval_level,
        approver_type: 'personnel',
        approver_id: approver.approver_id,
        approver_name: approver.approver_name
      }))
    )
    
    await approvalApi.saveFlowApprovers(currentFlowForSettings.value.id, approversList)
    ElMessage.success(t('审批人设置已保存'))
    showApproverDialog.value = false
    loadAllApproversConfig()
  } catch (e: any) {
    console.error('保存审批人设置失败:', e)
    ElMessage.error(e.response?.data?.error || t('保存失败'))
  } finally {
    savingApprovers.value = false
  }
}

onMounted(() => {
  loadFlows()
  loadMyRequests()
  loadPendingRequests()
  loadCcRequests()
  loadBadges()
  if (isAdmin.value) {
    loadAllApproversConfig()
    loadAllCcConfig()
  }
})

// 切换页签时刷新对应列表，保证跨页签操作（审批/撤回/提交）后数据与统计实时一致
watch(activeTab, (tab) => {
  if (tab === 'my') loadMyRequests()
  else if (tab === 'pending') loadPendingRequests()
  else if (tab === 'cc') loadCcRequests()
})
</script>

<style scoped>
.approval { padding: 0; }
.approval-tabs { min-height: 600px; }

/* 流程卡片网格 */
.flow-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 16px;
  padding: 16px 0;
}
.flow-card {
  cursor: pointer;
  text-align: center;
  transition: transform 0.2s, box-shadow 0.2s;
}
.flow-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}
.flow-icon {
  width: 64px;
  height: 64px;
  margin: 0 auto 12px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: #fff;
}
.flow-card:nth-child(2) .flow-icon { background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%); }
.flow-card:nth-child(3) .flow-icon { background: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%); }
.flow-card:nth-child(4) .flow-icon { background: linear-gradient(135deg, #43e97b 0%, #38f9d7 100%); }
.flow-card:nth-child(5) .flow-icon { background: linear-gradient(135deg, #fa709a 0%, #fee140 100%); }
.flow-card:nth-child(6) .flow-icon { background: linear-gradient(135deg, #a18cd1 0%, #fbc2eb 100%); }
.flow-name { font-size: 16px; font-weight: 600; margin-bottom: 6px; }
.flow-desc { font-size: 13px; color: #909399; }

/* 工具栏 */
.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
  flex-wrap: wrap;
  gap: 10px;
}
.pending-count { font-size: 14px; color: #e6a23c; font-weight: 600; }

/* ===================== 列表页统计卡（与项目档案同款设计语言） ===================== */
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
  transition: box-shadow 0.2s, transform 0.2s, border-color 0.2s;
  border: 1px solid var(--color-border);
}
.stat-card:hover {
  box-shadow: 0 6px 24px rgba(10, 22, 40, 0.12);
  transform: translateY(-1px);
}
.stat-clickable { cursor: pointer; }
.stat-active {
  border-color: var(--card-color);
  box-shadow: 0 4px 16px rgba(10, 22, 40, 0.1);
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

/* 列表筛选工具栏 */
.ap-toolbar {
  margin-bottom: 4px;
}
.ap-toolbar :deep(.el-form-item) { margin-bottom: 12px; }

/* 类型列：流程主题色图标 chip + 名称 */
.type-cell { display: flex; justify-content: center; align-items: center; gap: 6px; min-width: 0; }
.type-icon {
  width: 20px;
  height: 20px;
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  flex-shrink: 0;
}
.type-name {
  font-size: 13px;
  color: #303133;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 申请人列：头像 + 姓名/部门双行 */
.applicant-cell { display: flex; justify-content: center; align-items: center; gap: 8px; min-width: 0; }
.applicant-avatar {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

/* 申请时间列：绝对时间 + 相对时间副文案 */
.time-cell { display: flex; flex-direction: column; line-height: 1.3; }
.time-rel { font-size: 12px; color: #909399; }

/* 单号链接与抄送未读红点 */
.req-no { font-weight: 600; }
.cc-no-wrap { display: inline-flex; align-items: center; gap: 6px; }
.cc-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #d92d20;
  flex-shrink: 0;
  box-shadow: 0 0 0 2px rgba(217, 45, 32, 0.15);
}

.pagination-container {
  margin-top: 12px;
  display: flex;
  justify-content: flex-end;
}

/* 审批详情 */
.approval-detail { padding: 0 4px; }

/* 合并基本信息头部 */
.detail-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
  padding-bottom: 12px;
  border-bottom: 1px solid #ebeef5;
}

.detail-no {
  font-size: 16px;
  font-weight: 600;
  color: #303133;
}

.detail-progress {
  font-size: 13px;
  color: #909399;
  margin-left: auto;
}

.detail-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #606266;
  margin-bottom: 16px;
}

.meta-sep {
  color: #dcdfe6;
}

/* 申请内容紧凑列表 */
.detail-content {
  margin-bottom: 16px;
}

.detail-row {
  display: flex;
  align-items: flex-start;
  padding: 8px 0;
  border-bottom: 1px solid #f2f6fc;
}

.detail-row:last-child {
  border-bottom: none;
}

.detail-label {
  flex-shrink: 0;
  width: 120px;
  font-size: 13px;
  color: #909399;
  padding-top: 2px;
}

.detail-value {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  color: #303133;
  word-break: break-word;
}

.travel-detail {
  white-space: normal;
  overflow-wrap: anywhere;
  padding: 4px 0;
}
.travel-detail + .travel-detail { border-top: 1px dashed #d4e0ef; }
.travel-detail b { color: #2c598d; }

.payment-summary {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  font-size: 13px;
  color: #606266;
}

.payment-summary strong {
  color: #409eff;
  font-variant-numeric: tabular-nums;
}

.overdue-text {
  color: #f56c6c;
  font-weight: 700;
}

/* ===== 设备付款/采购申请单：分区式重设计（与识别面板同源的深蓝科技风） ===== */
.payment-form .pf-section,
.purchase-form .pf-section {
  border: 1px solid #d6e4ff;
  border-radius: 10px;
  background: linear-gradient(135deg, #f7faff 0%, #fdfefe 60%, #f6fbff 100%);
  padding: 12px 14px 4px;
  margin-bottom: 12px;
}
.payment-form .pf-head,
.purchase-form .pf-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.payment-form .pf-step,
.purchase-form .pf-step {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  background: linear-gradient(135deg, #1677ff, #69b1ff);
}
.payment-form .pf-title,
.purchase-form .pf-title {
  font-size: 14px;
  font-weight: 600;
  color: #1f2d3d;
}
.payment-form .pf-head-right,
.purchase-form .pf-head-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
}
.payment-form .pf-section :deep(.el-form-item),
.purchase-form .pf-section :deep(.el-form-item) {
  margin-bottom: 12px;
}
.contract-sug {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
}
.contract-sug-no {
  font-weight: 600;
  color: #303133;
}
.contract-sug-count {
  font-size: 12px;
  color: #909399;
}
.pf-stats {
  display: flex;
  align-items: stretch;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.pf-stat {
  flex: 1;
  min-width: 150px;
  background: #fff;
  border: 1px solid #e4eaf4;
  border-radius: 8px;
  padding: 6px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pf-stat-label {
  font-size: 12px;
  color: #909399;
}
.pf-stat strong {
  font-size: 14px;
  color: #303133;
  font-variant-numeric: tabular-nums;
}
.pf-stat.ok {
  border-color: rgba(103, 194, 58, 0.45);
  background: rgba(103, 194, 58, 0.06);
}
.pf-stat.ok strong {
  color: #67c23a;
}
.pf-stat.bad {
  border-color: rgba(245, 108, 108, 0.45);
  background: rgba(245, 108, 108, 0.05);
}
.pf-stat.bad strong {
  color: #f56c6c;
}
.pf-stat em {
  font-style: normal;
  font-size: 11px;
  color: #f56c6c;
}
.pf-stats .el-tag {
  align-self: center;
}
.pf-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}
.pf-toolbar-label {
  font-size: 12.5px;
  color: #606266;
}
.pf-table {
  margin-bottom: 10px;
}
/* 明细默认 6 行高度（表头 32 + 6×33 = 230），超出后表头固定、表体内部滚动 */
.pf-table :deep(th.el-table__cell) {
  height: 32px;
  padding: 0;
}
.pf-table :deep(td.el-table__cell) {
  height: 33px;
  padding: 0;
}
/* 表体滚动条与全局主题同色 */
.pf-table :deep(.el-scrollbar__thumb) {
  background-color: #C5D4E8;
  border-radius: 3px;
}
.pf-table :deep(.el-scrollbar__thumb:hover) {
  background-color: #8BA3C7;
}

/* 金额单元格不换行 */
.amount-nowrap {
  white-space: nowrap;
}

/* 审批意见区域 */
.approval-comment-section {
  margin-bottom: 16px;
}

.section-label {
  font-size: 13px;
  font-weight: 600;
  color: #303133;
  margin-bottom: 8px;
}

/* 审批历史（表格式） */
.approval-history {
  margin-top: 16px;
}

.ah-table {
  border: 1px solid var(--table-grid-color);
  border-radius: 6px;
  overflow: hidden;
}

.ah-head {
  display: flex;
  background: #f5f7fa;
  border-bottom: 1px solid var(--table-grid-color);
}

.ah-head .ah-cell {
  font-size: 13px;
  font-weight: 600;
  color: #303133;
}

.ah-row {
  display: flex;
  border-bottom: 1px solid var(--table-grid-color);
}

.ah-row:last-child {
  border-bottom: none;
}

.ah-row:hover {
  background: #fafbfc;
}

.ah-cell {
  padding: 4px 8px;
  line-height: 20px;
  text-align: center;
  justify-content: center;
  font-size: 13px;
  color: #303133;
  display: flex;
  align-items: center;
  word-break: break-all;
}

.ah-cell + .ah-cell { border-left: 1px solid var(--table-grid-color); }
.ah-row:nth-child(odd):not(:hover) { background: #fafafa; }

.ah-node { flex: 0 0 120px; }
.ah-approver { flex: 0 0 160px; }
.ah-result { flex: 0 0 100px; }
.ah-comment { flex: 1; min-width: 0; }
.ah-time { flex: 0 0 120px; flex-direction: column; align-items: center; gap: 2px; }

.ah-avatar {
  flex-shrink: 0;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-right: 8px;
}

.ah-person {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.ah-name {
  font-size: 13px;
  font-weight: 600;
  color: #303133;
  line-height: 1.3;
}

.ah-sub {
  font-size: 12px;
  color: #909399;
  line-height: 1.3;
}

.ah-badge {
  display: inline-block;
  font-size: 12px;
  font-weight: 600;
  padding: 2px 10px;
  border-radius: 10px;
  white-space: nowrap;
}

.ah-badge-success {
  color: #0d8a5a;
  background: #e8f8ef;
  border: 1px solid #b7e8cf;
}

.ah-badge-danger {
  color: #d9453d;
  background: #fdeceb;
  border: 1px solid #f5c1bd;
}

.ah-badge-warning {
  color: #b88230;
  background: #fdf6ec;
  border: 1px solid #f5dab1;
}

.ah-badge-primary {
  color: #2f6bd8;
  background: #ecf3fd;
  border: 1px solid #bcd4f5;
}

.sync-income-section {
  border: 1px solid #d9ecff;
  background: #f4f9ff;
  border-radius: 8px;
  padding: 14px 16px;
}

.sync-income-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
  flex-wrap: wrap;
}

.sync-income-label {
  font-size: 14px;
  color: #303133;
  font-weight: 600;
  white-space: nowrap;
}

.sync-income-tip {
  margin-top: 8px;
  font-size: 12px;
  color: #909399;
  line-height: 1.5;
}

.leave-balance-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 16px;
  padding: 10px 14px;
  background: #f4f9ff;
  border: 1px solid #d9ecff;
  border-radius: 8px;
}

.leave-balance-title {
  font-size: 13px;
  font-weight: 600;
  color: #303133;
  white-space: nowrap;
}

.leave-balance-tag {
  font-weight: normal;
}

.leave-balance-empty {
  font-size: 12px;
  color: #e6a23c;
}

.ah-plain {
  font-size: 13px;
  color: #909399;
}

.ah-rel {
  font-size: 13px;
  color: #303133;
  line-height: 1.3;
}

.ah-abs {
  font-size: 12px;
  color: #909399;
  line-height: 1.3;
}

.status-cell { display: flex; flex-direction: column; align-items: center; gap: 2px; }
.status-progress { font-size: 12px; color: #909399; line-height: 1.2; }
.ended-text { color: #909399; }

.mb-16 { margin-bottom: 16px; }
.mt-16 { margin-top: 16px; }
.record-header { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.record-approver { font-weight: 600; }
.record-level { color: #909399; font-size: 12px; }
.record-comment { color: #606266; background: #f5f7fa; padding: 8px 12px; border-radius: 4px; margin-top: 4px; }
.approval-actions { display: flex; gap: 16px; justify-content: center; }

/* 费用报销弹窗紧凑布局：压缩表单行距与文本域高度，识别按钮与提交按钮一屏可达 */
.expense-compact :deep(.el-form-item) { margin-bottom: 10px; }
.expense-compact :deep(.el-form-item__label) { font-size: 13px; }
.expense-compact :deep(.el-textarea__inner) { font-size: 13px; }
/* 审批设置 */
.settings-container {
  padding: 0;
}
.flow-info {
  display: flex;
  justify-content: center;
  align-items: center;
}

/* 审批人设置对话框 */
.approver-settings {
  padding: 0 4px;
}
.approver-levels {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.approver-level-card {
  border: 1px solid #e4e7ed;
  border-radius: 8px;
  padding: 16px;
  background: #fafafa;
}
.level-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}
.level-title {
  display: flex;
  align-items: center;
  gap: 12px;
}
.level-approvers {
  padding-left: 8px;
}
.approver-item {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
/* 表单标签旁问号说明（schema help）：与结算页问号同款琥珀色 */
.form-label {
  display: inline-flex;
  align-items: center;
}
.label-help {
  margin-left: 2px;
  font-size: 14px;
  color: #c9a063;
  cursor: help;
  transition: color 0.15s;
}
.label-help:hover {
  color: #b88230;
}
</style>
