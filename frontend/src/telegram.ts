interface TgWebApp {
  initData: string;
  initDataUnsafe?: {
    start_param?: string;
    user?: {
      id: number;
      first_name: string;
      username?: string;
    };
  };
  ready: () => void;
  expand: () => void;
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy') => void;
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
  };
  openTelegramLink?: (url: string) => void;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TgWebApp;
    };
  }
}

export function initTelegram(): TgWebApp | null {
  const tg = window.Telegram?.WebApp ?? null;
  if (tg) {
    tg.ready();
    tg.expand();
  }
  return tg;
}

export function getInitData(): string {
  return window.Telegram?.WebApp?.initData ?? '';
}

export function getChallengeRunId(): string | null {
  const urlParam = new URLSearchParams(window.location.search).get('challenge');
  if (urlParam) return urlParam;
  const startParam = window.Telegram?.WebApp?.initDataUnsafe?.start_param;
  if (startParam && startParam.startsWith('challenge_')) {
    return startParam.replace('challenge_', '');
  }
  return null;
}

export function hapticImpact(style: 'light' | 'medium' | 'heavy' = 'light'): void {
  window.Telegram?.WebApp?.HapticFeedback?.impactOccurred(style);
}

export function hapticNotify(type: 'error' | 'success' | 'warning'): void {
  window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred(type);
}

export function shareChallenge(runId: string, wins: number): void {
  const shareUrl = `${window.location.origin}${window.location.pathname}?challenge=${encodeURIComponent(runId)}`;
  const text = `⚡ Cyber Clash: я прошёл ${wins} раундов! Попробуй победить мой отряд:`;
  const tgShare = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(text)}`;

  if (window.Telegram?.WebApp?.openTelegramLink) {
    window.Telegram.WebApp.openTelegramLink(tgShare);
  } else if (navigator.clipboard) {
    navigator.clipboard.writeText(`${text} ${shareUrl}`).catch(() => {});
    alert('Ссылка на дуэль скопирована в буфер обмена!');
  }
}
