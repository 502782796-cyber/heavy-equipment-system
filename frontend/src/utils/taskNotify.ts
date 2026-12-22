/**
 * 全局新任务提醒：轮询任务收件箱（/task-flows/inbox），收到新的指派/转派时
 * 在屏幕右下角弹出消息通知（Element Plus Notification，深色指挥台风格）。
 * - 按账号在 localStorage 记录已读水位（最大流转步骤 id），刷新/重登不重复弹旧任务；
 * - 首次进入只初始化水位不弹窗，避免历史任务刷屏；
 * - 单条弹详情卡（编号/标题/发起人/截止/备注 + 立即查看），多于 3 条合并为汇总卡；
 * - 页面隐藏时暂停轮询，回到前台立即补一次；轮询失败静默等下轮。
 */
import { h } from 'vue'
import type { Router } from 'vue-router'
import { ElNotification } from 'element-plus'
import { taskFlowApi } from '../api'

type Translate = (key: string, named?: Record<string, any>) => string

const POLL_MS = 15000

// 水位按账号隔离：同一浏览器切换账号互不影响
const sinceKey = () => {
  try {
    const u = JSON.parse(localStorage.getItem('userInfo') || '{}')
    return `task_inbox_since:${u.user_type || 'admin'}:${u.personnel_id || u.id || 0}`
  } catch {
    return 'task_inbox_since:anon'
  }
}

export function startTaskNotify(router: Router, t: Translate): () => void {
  let stopped = false
  let busy = false

  const prioLabel = (p: number) => (p === 3 ? t('高') : p === 1 ? t('低') : t('中'))
  const goto = (inst: { close: () => void }, path: string) => {
    inst.close()
    router.push(path)
  }

  // 单条：任务详情卡，点击「立即查看」跳任务派发页并自动打开详情抽屉
  const notifyOne = (r: any) => {
    const p = Number(r.priority) || 2
    const inst = ElNotification({
      title: r.action === 'transfer' ? t('收到转派任务') : t('收到新任务'),
      message: h('div', { class: `tn-body prio-${p}` }, [
        h('div', { class: 'tn-top' }, [
          h('span', { class: 'tn-no' }, r.task_no),
          h('span', { class: `tn-prio p${p}` }, prioLabel(p))
        ]),
        h('p', { class: 'tn-title' }, r.title),
        h('p', { class: 'tn-meta' }, [
          h('span', `${t('来自')} ${r.from_name || '—'}`),
          r.due_date ? h('span', { class: 'tn-due' }, `${t('截止')} ${r.due_date}`) : null
        ]),
        r.remark ? h('p', { class: 'tn-remark' }, r.remark) : null,
        h('button', {
          class: 'tn-view',
          onClick: () => goto(inst, `/task-flows?focus=${r.task_id}`)
        }, t('立即查看'))
      ]),
      customClass: 'task-notify',
      position: 'bottom-right',
      duration: 10000,
      showClose: true
    })
  }

  // 多条（>3）：合并为汇总卡，跳「待我处理」页签统一处理
  const notifyBatch = (rows: any[]) => {
    const inst = ElNotification({
      title: t('您有 {n} 条新任务', { n: rows.length }),
      message: h('div', { class: 'tn-body prio-2' }, [
        ...rows.slice(0, 3).map((r: any) =>
          h('p', { class: 'tn-item' }, [
            h('span', { class: 'tn-no' }, r.task_no),
            h('span', { class: 'tn-item-title' }, r.title)
          ])
        ),
        rows.length > 3 ? h('p', { class: 'tn-more' }, t('另有 {n} 条任务', { n: rows.length - 3 })) : null,
        h('button', {
          class: 'tn-view',
          onClick: () => goto(inst, '/task-flows?scope=pending')
        }, t('前往处理'))
      ]),
      customClass: 'task-notify',
      position: 'bottom-right',
      duration: 12000,
      showClose: true
    })
  }

  const poll = async () => {
    if (stopped || busy || document.hidden || !localStorage.getItem('token')) return
    busy = true
    try {
      const key = sinceKey()
      const raw = localStorage.getItem(key)
      const initialized = raw !== null
      const res: any = await taskFlowApi.getInbox(initialized ? { since: Number(raw) || 0 } : undefined)
      if (stopped) return
      const maxStep = Number(res.max_step) || 0
      localStorage.setItem(key, String(Math.max(maxStep, Number(raw) || 0)))
      const rows = res.data || []
      if (!initialized || !rows.length) return
      if (rows.length > 3) notifyBatch(rows)
      else rows.forEach(notifyOne)
    } catch {
      // 轮询失败不打断业务，下一轮自动重试
    } finally {
      busy = false
    }
  }

  poll()
  const timer = window.setInterval(poll, POLL_MS)
  const onVisible = () => { if (!document.hidden) poll() }
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    stopped = true
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisible)
  }
}