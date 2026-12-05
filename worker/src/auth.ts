export interface TelegramUser {
  id: string;
  username: string;
  firstName: string;
}

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacSha256(keyBytes: ArrayBuffer | Uint8Array<ArrayBuffer>, data: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
}

/**
 * Verifies Telegram WebApp initData according to official Telegram docs:
 * secret_key = HMAC_SHA256("WebAppData", bot_token)
 * hash = HMAC_SHA256(secret_key, data_check_string)
 */
export async function verifyTelegramInitData(
  initData: string,
  botToken: string | undefined,
  devMode: boolean
): Promise<TelegramUser | null> {
  if (!initData) {
    return devMode ? { id: 'dev_user', username: 'dev_pilot', firstName: 'Dev Pilot' } : null;
  }

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  const userRaw = params.get('user');

  if (!userRaw) {
    return devMode ? { id: 'dev_user', username: 'dev_pilot', firstName: 'Dev Pilot' } : null;
  }

  if (!devMode) {
    if (!botToken || !hash) return null;

    const pairs: string[] = [];
    params.forEach((value, key) => {
      if (key !== 'hash') {
        pairs.push(`${key}=${value}`);
      }
    });
    pairs.sort();
    const dataCheckString = pairs.join('\n');

    const secretKeyBuffer = await hmacSha256(
      new TextEncoder().encode('WebAppData') as Uint8Array<ArrayBuffer>,
      botToken
    );
    const calculatedHashBuffer = await hmacSha256(secretKeyBuffer, dataCheckString);
    const calculatedHash = toHex(calculatedHashBuffer);

    if (calculatedHash !== hash) {
      return null;
    }
  }

  try {
    const parsed = JSON.parse(userRaw) as { id?: number | string; username?: string; first_name?: string };
    if (!parsed.id) return null;
    return {
      id: String(parsed.id),
      username: parsed.username ?? '',
      firstName: parsed.first_name ?? 'Pilot',
    };
  } catch {
    return null;
  }
}
