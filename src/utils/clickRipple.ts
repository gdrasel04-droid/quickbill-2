/**
 * Global lightweight mouse/pointer click ripple & micro-halo feedback.
 * Works across all interactive controls without React re-renders or logic side effects.
 */

const INTERACTIVE_SELECTOR = [
  'button:not(:disabled):not([aria-disabled="true"]):not(.no-ripple)',
  'a[href]:not(.no-ripple)',
  '[role="button"]:not([aria-disabled="true"]):not(.no-ripple)',
  '[role="tab"]:not([aria-disabled="true"]):not(.no-ripple)',
  '[data-clickable]:not(.no-ripple)',
].join(',');

function parseRgbChannels(color: string): [number, number, number, number] | null {
  const match = color.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/i);
  if (!match) return null;
  return [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    match[4] !== undefined ? Number(match[4]) : 1,
  ];
}

function getEffectiveBackgroundColor(el: HTMLElement): [number, number, number] {
  let curr: HTMLElement | null = el;
  while (curr && curr !== document.documentElement) {
    const bg = window.getComputedStyle(curr).backgroundColor;
    const parsed = parseRgbChannels(bg);
    if (parsed && parsed[3] > 0.15) {
      return [parsed[0], parsed[1], parsed[2]];
    }
    curr = curr.parentElement;
  }
  return [255, 255, 255];
}

function isDarkSurface(el: HTMLElement): boolean {
  const [r, g, b] = getEffectiveBackgroundColor(el);
  // Relative luminance heuristic
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.54;
}

export function installGlobalClickRipple(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let activeLayer: HTMLDivElement | null = null;

  const ensureLayer = (): HTMLDivElement => {
    if (activeLayer && activeLayer.isConnected) return activeLayer;
    const layer = document.createElement('div');
    layer.className = 'qb-click-ripple-layer no-print';
    layer.setAttribute('aria-hidden', 'true');
    layer.setAttribute('data-html2canvas-ignore', 'true');
    document.body.appendChild(layer);
    activeLayer = layer;
    return layer;
  };

  const handlePointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    if (
      document.body.classList.contains('printing-thermal-receipt') ||
      document.body.classList.contains('printing-thermal-stickers') ||
      document.body.classList.contains('printing-stickers')
    ) {
      return;
    }

    const rawTarget = e.target;
    if (!(rawTarget instanceof Element)) return;

    // Never interfere with inputs, selects, or explicitly opted-out regions
    if (
      rawTarget.closest('input, textarea, select, option, [contenteditable="true"], .no-ripple')
    ) {
      return;
    }

    const interactive = rawTarget.closest(INTERACTIVE_SELECTOR);
    if (!(interactive instanceof HTMLElement)) return;

    const rect = interactive.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return;

    const style = window.getComputedStyle(interactive);
    if (style.visibility === 'hidden' || style.display === 'none') return;

    const dark = isDarkSurface(interactive);
    const localX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const localY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

    // Distance to farthest corner ensures wave fills the button cleanly
    const distX = Math.max(localX, rect.width - localX);
    const distY = Math.max(localY, rect.height - localY);
    const radius = Math.min(420, Math.hypot(distX, distY) * 1.15);

    const layer = ensureLayer();

    const clipHost = document.createElement('div');
    clipHost.className = 'qb-click-ripple-clip';
    clipHost.style.left = `${rect.left}px`;
    clipHost.style.top = `${rect.top}px`;
    clipHost.style.width = `${rect.width}px`;
    clipHost.style.height = `${rect.height}px`;
    clipHost.style.borderRadius = style.borderRadius || '0px';

    const wave = document.createElement('span');
    wave.className = dark ? 'qb-click-ripple-wave qb-click-ripple-wave-light' : 'qb-click-ripple-wave qb-click-ripple-wave-dark';
    const diameter = radius * 2;
    wave.style.width = `${diameter}px`;
    wave.style.height = `${diameter}px`;
    wave.style.left = `${localX - radius}px`;
    wave.style.top = `${localY - radius}px`;

    const pulseRing = document.createElement('span');
    pulseRing.className = dark ? 'qb-click-ring qb-click-ring-light' : 'qb-click-ring qb-click-ring-dark';
    pulseRing.style.left = `${localX}px`;
    pulseRing.style.top = `${localY}px`;

    clipHost.appendChild(wave);
    clipHost.appendChild(pulseRing);
    layer.appendChild(clipHost);

    // Trigger compositor press feel cleanly without mutating Tailwind layout classes
    window.setTimeout(() => {
      clipHost.remove();
    }, 460);
  };

  document.addEventListener('pointerdown', handlePointerDown, { passive: true, capture: true });

  return () => {
    document.removeEventListener('pointerdown', handlePointerDown, { capture: true });
    if (activeLayer && activeLayer.isConnected) {
      activeLayer.remove();
      activeLayer = null;
    }
  };
}
