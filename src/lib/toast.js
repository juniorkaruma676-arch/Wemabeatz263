const active = new Map();
export function toast(message, type = 'info', duration = 4200) {
  const host = document.getElementById('toast-region');
  if (!host) return;
  const key = `${type}:${message}`;
  if (active.has(key)) {
    const existing = active.get(key);
    existing.classList.remove('toast-pulse');
    void existing.offsetWidth;
    existing.classList.add('toast-pulse');
    return;
  }
  while (host.children.length >= 3) {
    const oldest = host.firstElementChild;
    if (oldest) { const oldKey = oldest.dataset.key; clearTimeout(oldest._timer); active.delete(oldKey); oldest.remove(); }
  }
  const item = document.createElement('div');
  const safeType = ['success','error','warning','info'].includes(type) ? type : 'info';
  item.setAttribute('role', safeType === 'error' ? 'alert' : 'status');
  item.setAttribute('aria-live', safeType === 'error' ? 'assertive' : 'polite');
  item.className = `toast ${safeType}`;
  item.dataset.key = key;
  const mark = type === 'success' ? '✓' : type === 'error' ? '!' : '•';
  item.innerHTML = `<span class="toast-mark" aria-hidden="true">${mark}</span><span></span><button type="button" aria-label="Dismiss notification">×</button>`;
  item.querySelector('span:nth-child(2)').textContent = message;
  const close = () => { clearTimeout(item._timer); active.delete(key); item.remove(); };
  item.querySelector('button').addEventListener('click', close);
  host.append(item);
  active.set(key, item);
  item._timer = setTimeout(close, Math.max(1800, duration));
}


export function clearToasts() {
  const host = document.getElementById('toast-region');
  for (const item of active.values()) {
    clearTimeout(item._timer);
    item.remove();
  }
  active.clear();
  if (host) host.replaceChildren();
}
