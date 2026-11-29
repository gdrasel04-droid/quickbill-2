export interface WhatsAppBannerEvent {
  id: number;
  ok: boolean;
  title: string;
  detail?: string;
}

type BannerListener = (event: WhatsAppBannerEvent) => void;

const listeners = new Set<BannerListener>();
let nextId = 1;

export function subscribeWhatsAppBanner(listener: BannerListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitWhatsAppBanner(params: {
  ok: boolean;
  detail?: string;
}): void {
  const event: WhatsAppBannerEvent = {
    id: nextId++,
    ok: params.ok,
    title: params.ok ? 'WhatsApp sent successfully' : 'WhatsApp sent failed',
    detail: params.detail?.trim() || undefined,
  };
  listeners.forEach((fn) => {
    try {
      fn(event);
    } catch {
      // ignore listener error
    }
  });
}
