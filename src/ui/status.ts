// src/ui/status.ts — status text setter.
//
// Writes Chinese status strings into the #status element (per project rules:
// user-facing UI stays in Chinese; identifiers/comments stay English).
// Used strings:
//   就绪       — idle on load
//   采集中...  — capturing (D-01)
//   已停止     — stopped
//   麦克风权限被拒绝 — getUserMedia NotAllowedError
//   未找到麦克风       — getUserMedia NotFoundError
// Deep recovery UI (NotAllowedError device-specific guidance, iOS hardening)
// is deferred to Phase 6 (CONTEXT.md).

const STATUS_IDLE = '就绪';
const STATUS_CAPTURING = '采集中...';
const STATUS_STOPPED = '已停止';
const STATUS_PERMISSION_DENIED = '麦克风权限被拒绝';
const STATUS_NO_MIC = '未找到麦克风';
const STATUS_GENERIC_ERROR = '采集失败';

export function setStatus(element: HTMLElement, text: string): void {
  element.textContent = text;
}

export const StatusText = {
  IDLE: STATUS_IDLE,
  CAPTURING: STATUS_CAPTURING,
  STOPPED: STATUS_STOPPED,
  PERMISSION_DENIED: STATUS_PERMISSION_DENIED,
  NO_MIC: STATUS_NO_MIC,
  GENERIC_ERROR: STATUS_GENERIC_ERROR,
} as const;

/**
 * Map a getUserMedia rejection to a Chinese status string.
 * Returns null for unknown errors so callers can fall back to a generic message.
 */
export function errorToStatusText(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
      return STATUS_PERMISSION_DENIED;
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return STATUS_NO_MIC;
    }
  }
  return STATUS_GENERIC_ERROR;
}
