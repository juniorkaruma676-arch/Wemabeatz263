export const money = cents => cents == null ? 'Quote on request' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
export const compact = value => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(value || 0));
export const date = value => value ? new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(value)) : '—';
export const time = seconds => {
  const s = Math.max(0, Math.floor(Number(seconds || 0)));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
export const slugify = value => String(value || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
export const safeUrl = (value, protocols = ['https:', 'http:', 'mailto:', 'tel:']) => {
  try { const url = new URL(value); return protocols.includes(url.protocol) ? url.href : null; } catch { return null; }
};
