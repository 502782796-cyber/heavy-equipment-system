// 后端返回消息的前端翻译层:
// - 静态消息: 精确命中词典 key 直接翻译
// - 动态消息(含插值): 用命名捕获组正则匹配 → 提取参数 → 按词典 key 翻译
// - zh-CN 模式或未命中: 原样返回(中文)
import { i18n } from './index'

type Params = Record<string, string>

const DYNAMIC_PATTERNS: { re: RegExp; key: string }[] = [
  { re: /^第(?<n>\d+)行：请选择人员$/, key: '第{n}行：请选择人员' },
  { re: /^第(?<n>\d+)行（(?<name>[^）]*)）：无效的假期类型「(?<type>[^」]*)」$/, key: '第{n}行（{name}）：无效的假期类型「{type}」' },
  { re: /^第(?<n>\d+)行（(?<name>[^）]*)）：开始\/结束日期需同时填写或同时留空$/, key: '第{n}行（{name}）：开始/结束日期需同时填写或同时留空' },
  { re: /^第(?<n>\d+)行（(?<name>[^）]*)）：请假日期无效$/, key: '第{n}行（{name}）：请假日期无效' },
  { re: /^第(?<n>\d+)行（(?<name>[^）]*)）：请假天数必须大于0$/, key: '第{n}行（{name}）：请假天数必须大于0' },
  { re: /^第(?<n>\d+)行（(?<name>[^）]*)）：扣除比例必须在0-100之间$/, key: '第{n}行（{name}）：扣除比例必须在0-100之间' },
  { re: /^第(?<n>\d+)行（(?<name>[^）]*)）：事假\/病假必须设置工资扣除比例（0-100）$/, key: '第{n}行（{name}）：事假/病假必须设置工资扣除比例（0-100）' },
  { re: /^第(?<n>\d+)行：人员不存在（id=(?<pid>\d+)）$/, key: '第{n}行：人员不存在（id={pid}）' },
  { re: /^(?<name>\S+) 福利假天数不足：已用 ([\d.]+) \/ 共 ([\d.]+) 天，本批合计申请 ([\d.]+) 天；超出部分请改用事假或病假（扣工资）$/, key: '' }, // 特殊处理,见 translate
  { re: /^申请单状态为(?<status>\w+)，无法(?<action>审批|撤回|更新数据)$/, key: '' },
  { re: /^您不是第(?<level>\d+)级审批人（当前级别审批人：(?<names>.*?)），无权(?<action>审批|更新数据)$/, key: '' },
  { re: /^该流程第(?<level>\d+)级未配置审批人，且您不是申请人的直接上级，无权(?<action>审批|更新数据)$/, key: '' },
  { re: /^回款金额（Rp (?<amt>[\d.,]+)）与开票金额（Rp (?<inv>[\d.,]+)）不一致，请先点击「更新数据」提交收入明细并核对回款金额后再提交审批$/, key: '回款金额（Rp {amt}）与开票金额（Rp {inv}）不一致，请先点击「更新数据」提交收入明细并核对回款金额后再提交审批' },
  { re: /^仅第(?<total>\d+)级（最后一级）审批人可更新数据，当前审批进行到第(?<cur>\d+)级$/, key: '仅第{total}级（最后一级）审批人可更新数据，当前审批进行到第{cur}级' },
  { re: /^以下设备不是空闲状态，无法添加：(?<names>.*)$/, key: '以下设备不是空闲状态，无法添加：{names}' },
  { re: /^设备 (?<code>\S+) 请填写工作小时数（或设为维修状态）$/, key: '设备 {code} 请填写工作小时数（或设为维修状态）' },
  { re: /^设备 (?<code>\S+) 请填写工作量（或设为维修状态）$/, key: '设备 {code} 请填写工作量（或设为维修状态）' },
  { re: /^设备 (?<code>.+?) 每天工作小时数不能超过24小时$/, key: '设备 {code} 每天工作小时数不能超过24小时' },
  { re: /^设备 (?<code>\S+) 不能设置为闲置状态$/, key: '设备 {code} 不能设置为闲置状态' },
]

const WELFARE_RE = /^(?<name>\S+) 福利假天数不足：已用 (?<used>[\d.]+) \/ 共 (?<quota>[\d.]+) 天，本批合计申请 (?<total>[\d.]+) 天；超出部分请改用事假或病假（扣工资）$/
const STATUS_RE = /^申请单状态为(?<status>\w+)，无法(?<action>审批|撤回|更新数据)$/
const NOT_APPROVER_RE = /^您不是第(?<level>\d+)级审批人（当前级别审批人：(?<names>.*?)），无权(?<action>审批|更新数据)$/
const NO_APPROVER_RE = /^该流程第(?<level>\d+)级未配置审批人，且您不是申请人的直接上级，无权(?<action>审批|更新数据)$/

export function translateBackendMsg(msg: any): any {
  if (typeof msg !== 'string' || !msg) return msg
  const locale = (i18n.global.locale as any).value
  if (locale === 'zh-CN') return msg
  const t: any = i18n.global.t
  const te: any = i18n.global.te

  // 1. 静态精确命中
  if (te(msg, locale)) return t(msg)

  // 2. 特殊动态模式
  let m: RegExpMatchArray | null
  if ((m = msg.match(WELFARE_RE))) {
    return t('{name} 福利假天数不足：已用 {used} / 共 {quota} 天，本批合计申请 {total} 天；超出部分请改用事假或病假（扣工资）', m.groups)
  }
  if ((m = msg.match(STATUS_RE))) {
    return t('申请单状态为{status}，无法{action}', { status: m.groups!.status, action: t(m.groups!.action) })
  }
  if ((m = msg.match(NOT_APPROVER_RE))) {
    return t('您不是第{level}级审批人（当前级别审批人：{names}），无权{action}', { level: m.groups!.level, names: m.groups!.names, action: t(m.groups!.action) })
  }
  if ((m = msg.match(NO_APPROVER_RE))) {
    return t('该流程第{level}级未配置审批人，且您不是申请人的直接上级，无权{action}', { level: m.groups!.level, action: t(m.groups!.action) })
  }

  // 3. 通用动态模式(命名捕获组直接作为参数)
  for (const p of DYNAMIC_PATTERNS) {
    if (!p.key) continue
    const mm = msg.match(p.re)
    if (mm && te(p.key, locale)) return t(p.key, mm.groups || {})
  }
  return msg
}
