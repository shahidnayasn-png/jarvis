import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

const KEYS = {
  PROXY_AUTH_TOKEN: 'jarvis_proxy_auth_token',
  DIRECT_GEMINI_KEY: 'jarvis_direct_gemini_key',
  PICOVOICE_ACCESS_KEY: 'jarvis_picovoice_access_key',
  ELEVENLABS_KEY: 'jarvis_elevenlabs_api_key',
  VAULT_KEY: 'jarvis_local_vault_key_v1',
} as const;

const SENSITIVE_KEYWORDS = [
  'passport',
  'aadhaar',
  'pan card',
  'ssn',
  'social security',
  'bank account',
  'credit card',
  'debit card',
  'cvv',
  'pin ',
  'password',
  'secret',
  'api key',
  'license number',
  'insurance policy',
  'medical record',
];

export function detectSensitiveContent(text: string): boolean {
  const lower = text.toLowerCase();
  return SENSITIVE_KEYWORDS.some((kw) => lower.includes(kw));
}

export async function getOrCreateVaultKey(): Promise<string> {
  try {
    const existing = await SecureStore.getItemAsync(KEYS.VAULT_KEY, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    if (existing) return existing;

    const bytes = await Crypto.getRandomBytesAsync(32);
    const hex = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    await SecureStore.setItemAsync(KEYS.VAULT_KEY, hex, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    return hex;
  } catch {
    return 'fallback_session_key';
  }
}

export async function sha256Hex(value: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value);
}

/**
 * Lightweight deterministic stream obfuscation keyed by Android Keystore secret
 * for marking sensitive text at rest in SQLite without breaking offline access.
 */
export async function protectSensitiveText(plainText: string): Promise<string> {
  if (!plainText || plainText.startsWith('JRV1:')) return plainText;
  const key = await getOrCreateVaultKey();
  const keyHash = await sha256Hex(key);
  const utf8 = encodeURIComponent(plainText);
  let out = '';
  for (let i = 0; i < utf8.length; i++) {
    const code = utf8.charCodeAt(i) ^ keyHash.charCodeAt(i % keyHash.length);
    out += code.toString(16).padStart(2, '0');
  }
  return `JRV1:${out}`;
}

export async function unprotectSensitiveText(stored: string): Promise<string> {
  if (!stored || !stored.startsWith('JRV1:')) return stored;
  try {
    const hex = stored.slice(5);
    const key = await getOrCreateVaultKey();
    const keyHash = await sha256Hex(key);
    let utf8 = '';
    for (let i = 0; i < hex.length; i += 2) {
      const byteVal = parseInt(hex.slice(i, i + 2), 16);
      const charCode = byteVal ^ keyHash.charCodeAt((i / 2) % keyHash.length);
      utf8 += String.fromCharCode(charCode);
    }
    return decodeURIComponent(utf8);
  } catch {
    return stored;
  }
}

export async function setSecureValue(
  slot: keyof typeof KEYS,
  value: string
): Promise<void> {
  const key = KEYS[slot];
  if (!value.trim()) {
    await SecureStore.deleteItemAsync(key);
    return;
  }
  await SecureStore.setItemAsync(key, value.trim(), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function getSecureValue(slot: keyof typeof KEYS): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(KEYS[slot]);
  } catch {
    return null;
  }
}

export async function clearAllSecureSecrets(): Promise<void> {
  await Promise.all(
    Object.values(KEYS).map((k) => SecureStore.deleteItemAsync(k).catch(() => undefined))
  );
}

export async function isBiometricAvailable(): Promise<boolean> {
  try {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const isEnrolled = await LocalAuthentication.isEnrolledAsync();
    return hasHardware && isEnrolled;
  } catch {
    return false;
  }
}

export async function authenticateWithBiometrics(
  promptMessage = 'Verify your identity to unlock JARVIS, Sir.'
): Promise<{ success: boolean; error?: string }> {
  try {
    const available = await isBiometricAvailable();
    if (!available) {
      return { success: true };
    }
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel: 'Cancel',
      fallbackLabel: 'Use Device Passcode',
      disableDeviceFallback: false,
    });
    return {
      success: result.success,
      error: result.success ? undefined : result.error || 'Authentication cancelled',
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Biometric authentication failed',
    };
  }
}
