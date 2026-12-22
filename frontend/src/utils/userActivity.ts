/** 页面可见时每分钟发送一次心跳，关闭页面/断网后由后端5分钟超时判定离线。 */
export function startActivityHeartbeat(): () => void {
  let controller: AbortController | null = null
  let stopped = false
  const heartbeat = async () => {
    const token = localStorage.getItem('token')
    if (stopped || document.hidden || !token || controller) return
    const current = new AbortController()
    controller = current
    const timeout = window.setTimeout(() => current.abort(), 10000)
    try {
      await fetch('/api/auth/heartbeat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        signal: current.signal
      })
    } catch {
      // 心跳失败不打断业务，恢复网络后的下次心跳会重新更新在线状态
    } finally {
      clearTimeout(timeout)
      controller = null
    }
  }
  heartbeat()
  const timer = window.setInterval(heartbeat, 60000)
  document.addEventListener('visibilitychange', heartbeat)
  return () => {
    stopped = true
    clearInterval(timer)
    document.removeEventListener('visibilitychange', heartbeat)
    controller?.abort()
  }
}
