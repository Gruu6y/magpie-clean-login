export function pollFailureState(current, failures, message) {
  if (current.phase === "running" && failures < 3) {
    return { ...current, error: message }
  }
  return { ...current, phase: "error", error: message }
}

export function shouldAutoStart(state) {
  return state?.phase === "idle" ||
    (state?.phase === "error" && state?.recoverable === true)
}
