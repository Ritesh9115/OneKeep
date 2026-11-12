// =========================================================================
// WYNKIE — Relative Timestamp Formatter
// Formats ISO timestamps into concise human-readable relative labels.
// =========================================================================

export function formatRelativeTime(value, fallback = '') {
  if (!value) return fallback;
  const date = value instanceof Date ? value : new Date(value);
  const timeMs = date.getTime();
  if (Number.isNaN(timeMs)) return fallback;

  const diffSec = Math.floor((Date.now() - timeMs) / 1000);
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;

  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;

  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;

  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}

export default formatRelativeTime;
