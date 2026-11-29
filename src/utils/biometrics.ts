/**
 * Apple Face ID / Touch ID & WebAuthn Biometric Authentication Utility
 * Compatible with iPhone Safari, iPad, Mac Touch ID, Android Biometrics, and Windows Hello.
 */

export interface BiometricStatus {
  isAvailable: boolean;
  isRegistered: boolean;
  hasSavedPassword: boolean;
}

const STORAGE_KEYS = {
  FACE_ID_ENABLED: 'bulbul_face_id_enabled',
  SAVED_DEVICE_AUTH: 'bulbul_saved_device_auth',
  CREDENTIAL_ID: 'bulbul_webauthn_credential_id',
};

// Check if hardware biometric platform authenticator (Face ID / Touch ID) is supported
export const checkBiometricsAvailability = async (): Promise<boolean> => {
  try {
    if (
      typeof window === 'undefined' ||
      !window.PublicKeyCredential ||
      typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function'
    ) {
      return false;
    }
    const available = await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    return !!available;
  } catch (e) {
    console.warn('[Biometrics Check Warning]', e);
    return false;
  }
};

// Check current registered status
export const getBiometricStatus = async (): Promise<BiometricStatus> => {
  const isAvailable = await checkBiometricsAvailability();
  const isRegistered = localStorage.getItem(STORAGE_KEYS.FACE_ID_ENABLED) === 'true';
  const hasSavedPassword = localStorage.getItem(STORAGE_KEYS.SAVED_DEVICE_AUTH) === 'true';

  return {
    isAvailable,
    isRegistered,
    hasSavedPassword,
  };
};

// Generate random challenge buffer
const generateRandomBuffer = (length = 32): Uint8Array => {
  const arr = new Uint8Array(length);
  if (typeof window !== 'undefined' && window.crypto) {
    window.crypto.getRandomValues(arr);
  }
  return arr;
};

// Base64url conversions
const bufferToBase64 = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const base64ToBuffer = (base64url: string): ArrayBuffer => {
  let base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
};

/**
 * Register Face ID / Touch ID on iPhone or mobile device
 */
export const registerBiometrics = async (userName = 'Quick BILL-2'): Promise<boolean> => {
  try {
    if (!window.PublicKeyCredential) {
      throw new Error('WebAuthn / Face ID is not supported on this browser.');
    }

    const challenge = generateRandomBuffer(32);
    const userId = generateRandomBuffer(16);

    const publicKeyCredentialCreationOptions: PublicKeyCredentialCreationOptions = {
      challenge,
      rp: {
        name: 'Quick BILL-2',
        id: window.location.hostname,
      },
      user: {
        id: userId,
        name: userName || 'Quick BILL-2',
        displayName: 'Quick BILL-2',
      },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' }, // ES256
        { alg: -257, type: 'public-key' }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform', // Enforce on-device Face ID / Touch ID
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60000,
      attestation: 'none',
    };

    const credential = (await navigator.credentials.create({
      publicKey: publicKeyCredentialCreationOptions,
    })) as PublicKeyCredential | null;

    if (credential) {
      const storedId = credential.rawId ? bufferToBase64(credential.rawId) : credential.id;
      localStorage.setItem(STORAGE_KEYS.FACE_ID_ENABLED, 'true');
      localStorage.setItem(STORAGE_KEYS.CREDENTIAL_ID, storedId);
      return true;
    }

    return false;
  } catch (err: any) {
    console.error('[Biometrics Register Error]', err);
    if (err?.name === 'NotAllowedError') {
      throw new Error('Face ID setup was cancelled by user.');
    }
    if (err?.name === 'NotSupportedError' || err?.name === 'SecurityError') {
      throw new Error(
        'Face ID requires HTTPS or a supported iOS Safari / iPhone environment. Please use device passcode.'
      );
    }
    throw err;
  }
};

/**
 * Authenticate with REAL Apple Face ID / Touch ID hardware
 */
export const authenticateBiometrics = async (): Promise<boolean> => {
  if (
    typeof window === 'undefined' ||
    !window.PublicKeyCredential ||
    !navigator.credentials ||
    typeof navigator.credentials.get !== 'function'
  ) {
    throw new Error('Biometric hardware (Face ID) is not supported on this device/browser.');
  }

  const credentialId = localStorage.getItem(STORAGE_KEYS.CREDENTIAL_ID);

  // If no credential registered on this device yet, invoke real Face ID registration first
  if (!credentialId) {
    const registered = await registerBiometrics('Quick BILL-2');
    return registered;
  }

  const challenge = generateRandomBuffer(32);
  const allowCredentials: PublicKeyCredentialDescriptor[] = [];

  if (credentialId) {
    try {
      allowCredentials.push({
        type: 'public-key',
        id: base64ToBuffer(credentialId),
        transports: ['internal'],
      });
    } catch {
      // Continue if base64 conversion fails
    }
  }

  const publicKeyCredentialRequestOptions: PublicKeyCredentialRequestOptions = {
    challenge,
    rpId: window.location.hostname,
    allowCredentials: allowCredentials.length > 0 ? allowCredentials : undefined,
    userVerification: 'required', // REQUIRED: Forces real Face ID / Touch ID sensor scan
    timeout: 60000,
  };

  try {
    const assertion = await navigator.credentials.get({
      publicKey: publicKeyCredentialRequestOptions,
    });

    if (assertion) {
      localStorage.setItem(STORAGE_KEYS.FACE_ID_ENABLED, 'true');
      return true;
    }
    return false;
  } catch (err: any) {
    console.error('[Real Face ID Authenticate Error]', err);
    // If credential was invalid or user needs to re-register
    if (err?.name === 'InvalidStateError' || err?.name === 'NotFoundError') {
      const registered = await registerBiometrics('Quick BILL-2');
      return registered;
    }
    if (err?.name === 'NotAllowedError') {
      throw new Error('Face ID scan was cancelled or not recognized. Please try again.');
    }
    throw err;
  }
};

/**
 * Saved Device Password Helpers
 */
export const saveDevicePasswordAuth = (enabled: boolean) => {
  if (enabled) {
    localStorage.setItem(STORAGE_KEYS.SAVED_DEVICE_AUTH, 'true');
  } else {
    localStorage.removeItem(STORAGE_KEYS.SAVED_DEVICE_AUTH);
  }
};

export const hasSavedDevicePassword = (): boolean => {
  return localStorage.getItem(STORAGE_KEYS.SAVED_DEVICE_AUTH) === 'true';
};

export const isFaceIdEnabled = (): boolean => {
  const stored = localStorage.getItem(STORAGE_KEYS.FACE_ID_ENABLED);
  if (stored === null) return true; // Default to true so Face ID is immediately available
  return stored === 'true';
};

export const disableFaceId = () => {
  localStorage.removeItem(STORAGE_KEYS.FACE_ID_ENABLED);
  localStorage.removeItem(STORAGE_KEYS.CREDENTIAL_ID);
};

export const clearAllDeviceSecurity = () => {
  localStorage.removeItem(STORAGE_KEYS.FACE_ID_ENABLED);
  localStorage.removeItem(STORAGE_KEYS.SAVED_DEVICE_AUTH);
  localStorage.removeItem(STORAGE_KEYS.CREDENTIAL_ID);
};
