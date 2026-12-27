import RFB from "./core/rfb.js"
import { pollFailureState, shouldAutoStart } from "./poll-state.js"

const token = document.querySelector('meta[name="cloak-token"]').content
const status = document.getElementById("status")
const statusText = document.getElementById("status-text")
const countdown = document.getElementById("countdown")
const overlay = document.getElementById("overlay")
const overlayTitle = document.getElementById("overlay-title")
const overlayCopy = document.getElementById("overlay-copy")
const spinner = document.getElementById("spinner")
const reset = document.getElementById("reset")
const restart = document.getElementById("restart")
const closeButton = document.getElementById("close")
const announcer = document.getElementById("announcer")
const screen = document.getElementById("screen")

let current = {
  phase: "idle",
  remainingMs: 0,
  vncReady: false,
  closeReason: "",
  error: "",
}
let deadline = 0
let rfb
let autoStarting = false
let autoStartAttempted = false
let connected = false
let polling = false
let pollFailures = 0
let readiedStartedAt = 0
let clipboardTimer
let clipboardReading = false
let clipboardWriting = false
let clipboardFlushing = false
let localClipboard = ""
let remoteClipboard = ""
let pendingRemoteClipboard = null
let pendingLocalClipboard = ""

function applyTheme() {
  const url = new URL(location.href)
  const requested = url.searchParams.get("theme")
  document.documentElement.dataset.theme = requested === "light" ? "light" : "dark"
}

function announce(value) {
  announcer.textContent = value
}

function statusLabel() {
  if (current.phase === "error") return "操作失败"
  if (current.phase === "starting") return "正在启动"
  if (current.phase === "closing") return "正在关闭"
  if (current.phase === "closed") return "已关闭"
  if (current.warning) return connected ? "已连接 · 自动打开失败" : "自动打开失败"
  if (connected) return "已连接"
  if (current.phase === "running") return "连接桌面"
  return "准备中"
}

function render() {
  status.dataset.phase = current.phase
  status.title = current.warning || ""
  statusText.textContent = statusLabel()
  reset.disabled = current.phase !== "running"
  restart.hidden = !(
    current.phase === "running" ||
    current.phase === "closed" ||
    current.phase === "error"
  )
  closeButton.hidden = current.phase !== "running" && current.phase !== "starting"

  if (current.phase === "running" && connected) {
    overlay.hidden = true
    return
  }

  overlay.hidden = false
  spinner.hidden = current.phase === "error" || current.phase === "closed"
  if (current.phase === "starting") {
    overlayTitle.textContent = "正在启动 CloakBrowser"
    overlayCopy.textContent = "正在准备本地 CloakBrowser、Xvfb 和 VNC 桌面。"
  } else if (current.phase === "closing") {
    overlayTitle.textContent = "正在关闭 CloakBrowser"
    overlayCopy.textContent = "正在确认远程浏览器和虚拟桌面已经停止。"
  } else if (current.phase === "error") {
    overlayTitle.textContent = "CloakBrowser 操作失败"
    overlayCopy.textContent =
      current.error || "请检查本地 CloakBrowser 运行文件、系统依赖和显示服务。"
  } else if (current.phase === "closed") {
    overlayTitle.textContent =
      current.closeReason === "timeout" ? "浏览器已按倒计时自动关闭" : "浏览器已关闭"
    overlayCopy.textContent = "登录资料仍保存在插件配置目录中，可以重新启动继续使用。"
  } else if (current.phase === "running") {
    overlayTitle.textContent = "正在连接远程桌面"
    overlayCopy.textContent = "浏览器已经启动，正在建立 noVNC 通道。"
  }
}

function applyState(next) {
  current = { ...current, ...next }
  if (current.phase === "running") {
    deadline = Date.now() + Math.max(0, Number(current.remainingMs) || 0)
  }
  if (current.phase !== "running") {
    deadline = 0
    disconnect()
    stopClipboardSync()
  } else {
    connect()
    startClipboardSync()
  }
  tick()
  render()
}

function fallbackCopy(text) {
  const area = document.createElement("textarea")
  area.value = text
  area.setAttribute("readonly", "")
  area.style.position = "fixed"
  area.style.opacity = "0"
  document.body.append(area)
  area.select()
  let copied = false
  try {
    copied = document.execCommand("copy")
  } catch {
    // Clipboard permissions can block programmatic copying.
  } finally {
    area.remove()
  }
  if (!copied) throw new Error("clipboard copy was blocked")
}

async function writeLocalClipboard(text) {
  if (typeof text !== "string" || text === localClipboard) return
  pendingRemoteClipboard = text
  if (clipboardWriting) return
  clipboardWriting = true
  let failedText = null
  try {
    while (pendingRemoteClipboard !== null) {
      const next = pendingRemoteClipboard
      pendingRemoteClipboard = null
      failedText = next
      try {
        await navigator.clipboard.writeText(next)
      } catch {
        fallbackCopy(next)
      }
      localClipboard = next
      failedText = null
    }
  } catch {
    if (pendingRemoteClipboard === null && failedText !== null) {
      pendingRemoteClipboard = failedText
    }
    // Keep the newest pending value so a later gesture can retry.
  } finally {
    clipboardWriting = false
  }
}

function copyPendingRemoteClipboard() {
  const text = pendingRemoteClipboard
  if (text === null) return
  try {
    fallbackCopy(text)
    localClipboard = text
    pendingRemoteClipboard = null
  } catch {
    // Keep the pending value for the next trusted click.
  }
}

async function pushLocalClipboard(text) {
  if (typeof text !== "string" || !text) return
  if (text === remoteClipboard && !pendingLocalClipboard) return
  pendingLocalClipboard = text
  await flushLocalClipboard()
}

async function flushLocalClipboard() {
  if (clipboardFlushing) return
  clipboardFlushing = true
  try {
    while (pendingLocalClipboard) {
      const next = pendingLocalClipboard
      pendingLocalClipboard = ""
      try {
        await request("api/clipboard", "POST", { text: next })
        localClipboard = next
        remoteClipboard = next
      } catch {
        if (!pendingLocalClipboard) pendingLocalClipboard = next
        break
      }
    }
  } catch {
    // Clipboard sync is opportunistic; the VNC session remains usable.
  } finally {
    clipboardFlushing = false
  }
}

async function readLocalClipboard() {
  if (clipboardReading || !navigator.clipboard?.readText) return
  clipboardReading = true
  try {
    const text = await navigator.clipboard.readText()
    await pushLocalClipboard(text)
  } catch {
    // Reading the host clipboard requires browser permission and a user gesture.
  } finally {
    clipboardReading = false
  }
}

async function pollClipboard() {
  if (current.phase !== "running") return
  try {
    const value = await request("api/clipboard")
    if (typeof value.text === "string" && value.text !== remoteClipboard) {
      remoteClipboard = value.text
      void writeLocalClipboard(value.text)
    }
  } catch {
    // The next poll retries after a host swap or manager reconnect.
  }
}

function startClipboardSync() {
  if (clipboardTimer) return
  clipboardTimer = setInterval(() => {
    if (pendingLocalClipboard) void pushLocalClipboard(pendingLocalClipboard)
    else void pollClipboard()
    if (navigator.permissions) {
      navigator.permissions
        .query({ name: "clipboard-read" })
        .then((permission) => {
          if (permission.state === "granted") void readLocalClipboard()
        })
        .catch(() => {})
    }
  }, 1_000)
  void pollClipboard()
}

function stopClipboardSync() {
  clearInterval(clipboardTimer)
  clipboardTimer = undefined
}

document.addEventListener("paste", (event) => {
  const text = event.clipboardData?.getData("text")
  if (text) void pushLocalClipboard(text)
})

document.addEventListener("pointerdown", () => {
  copyPendingRemoteClipboard()
  void readLocalClipboard()
})

window.addEventListener("focus", () => {
  if (pendingRemoteClipboard !== null) void writeLocalClipboard(pendingRemoteClipboard)
})

function tick() {
  if (current.phase !== "running" || !deadline) {
    countdown.textContent = "--:--"
    return
  }
  const left = Math.max(0, deadline - Date.now())
  const seconds = Math.ceil(left / 1_000)
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  countdown.textContent = `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`
  if (left === 0 && overlayTitle.textContent !== "正在自动关闭") {
    overlay.hidden = false
    spinner.hidden = false
    overlayTitle.textContent = "正在自动关闭"
    overlayCopy.textContent = "倒计时已结束，正在保存登录资料并关闭浏览器。"
    void poll()
  }
}

function websocketURL() {
  const endpoint = new URL("websockify", location.href)
  endpoint.protocol = location.protocol === "https:" ? "wss:" : "ws:"
  endpoint.searchParams.set("token", token)
  return endpoint.href
}

function connect() {
  if (rfb || current.phase !== "running" || !current.vncReady) return
  rfb = new RFB(screen, websocketURL(), { shared: true, wsProtocols: ["binary"] })
  rfb.scaleViewport = true
  rfb.resizeSession = false
  rfb.focusOnClick = true
  rfb.viewOnly = false
  rfb.addEventListener("connect", () => {
    connected = true
    render()
    announce("CloakBrowser 桌面已连接")
    if (current.startedAt !== readiedStartedAt) {
      readiedStartedAt = current.startedAt
      request("api/touch", "POST")
        .then(applyState)
        .catch(() => {})
    }
  })
  rfb.addEventListener("disconnect", (event) => {
    const clean = event.detail?.clean !== false
    rfb = undefined
    connected = false
    if (!clean && current.phase === "running") {
      overlayCopy.textContent = "noVNC 连接已断开，正在重试。"
    }
    render()
    if (current.phase === "running") setTimeout(() => void poll(), 500)
  })
  rfb.addEventListener("securityfailure", (event) => {
    current.error = event.detail?.reason || "VNC 安全握手失败"
  })
  rfb.addEventListener("credentialsrequired", () => {
    disconnect()
    current.error = "VNC 意外要求密码；当前插件不保存或转发 VNC 密码。"
    render()
  })
}

function disconnect() {
  if (!rfb) return
  const old = rfb
  rfb = undefined
  connected = false
  try {
    old.disconnect()
  } catch {
    // The transport may already be gone.
  }
}

async function request(path, method = "GET", body, timeoutMs = 60_000) {
  const response = await fetch(path, {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "x-cloak-token": token,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (response.status === 403) {
    location.reload()
    throw new Error("浏览器服务已重启，正在重新加载")
  }
  const value = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(value.error || `请求失败 (${response.status})`)
  return value
}

async function autoStartIfNeeded(state) {
  if (
    autoStartAttempted ||
    autoStarting ||
    !shouldAutoStart(state)
  ) {
    return false
  }
  autoStarting = true
  autoStartAttempted = true
  try {
    applyState(await request("api/start", "POST"))
    return true
  } finally {
    autoStarting = false
  }
}

async function poll() {
  if (polling) return
  polling = true
  try {
    const state = await request("api/state")
    applyState(state)
    await autoStartIfNeeded(state)
    pollFailures = 0
  } catch (error) {
    if (!location.href.includes("__reloading")) {
      pollFailures++
      current = pollFailureState(
        current,
        pollFailures,
        error instanceof Error ? error.message : String(error),
      )
      render()
    }
  } finally {
    polling = false
  }
}

async function command(button, path, successMessage) {
  button.disabled = true
  try {
    applyState(await request(path, "POST", undefined, 20_000))
    announce(successMessage)
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      announce("操作已提交，正在刷新状态")
      await poll()
      return
    }
    current.phase = "error"
    current.error = error instanceof Error ? error.message : String(error)
    render()
  } finally {
    button.disabled = false
    void poll()
  }
}

reset.addEventListener("click", () =>
  void command(reset, "api/touch", "倒计时已重置为 10 分钟"),
)
restart.addEventListener("click", () =>
  void command(restart, "api/restart", "浏览器已重新启动"),
)
closeButton.addEventListener("click", () =>
  void command(closeButton, "api/close", "浏览器已关闭"),
)
window.addEventListener("beforeunload", disconnect)

applyTheme()
render()
setInterval(tick, 250)
setInterval(() => {
  if (current.phase === "running" && !connected && !rfb) connect()
  if (!document.hidden) void poll()
}, 2_000)

void (async () => {
  try {
    const state = await request("api/state")
    applyState(state)
    await autoStartIfNeeded(state)
  } catch (error) {
    current.phase = "error"
    current.error = error instanceof Error ? error.message : String(error)
    render()
  }
})()
