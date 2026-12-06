import { NativeModules, Platform } from 'react-native';
import NativeBcscCoreSpec, {
  type DecodePayloadResult,
  type JWK,
  type JWTClaims,
  type LoginChallengeResult,
  type NativeAccount,
  type NativeAccountReadStatus,
  type NativeAccountWithoutId,
  type NativeAuthorizationRequest,
  type NativeDeviceInfo,
  type NativeFilesScan,
  type NativeSavedService,
} from './NativeBcscCore';
export { AccountSecurityMethod, BCSCCardProcess } from './NativeBcscCore';
export type {
  DecodePayloadResult,
  JWK,
  LoginChallenge,
  LoginChallengeResult,
  NativeAccount,
  NativeAccountReadStatus,
  NativeAccountWithoutId,
  NativeAddress,
  NativeAuthorizationRequest,
  NativeDeviceInfo,
  NativeFilesScan,
  NativeSavedService,
} from './NativeBcscCore';

/**
 * Standard error codes used by native modules when rejecting promises.
 * These codes are consistent across iOS and Android platforms.
 * Access via `error.code` on caught native module errors.
 */
export const BcscNativeErrorCodes = {
  /** toJSON method failed while serializing dynamic client registration body (error 120-1) */
  TOJSON_METHOD_FAILURE: 'E_120_TOJSON_METHOD_FAILURE',
  /** toJSONString method failed while serializing device info JWT (error 120-2) */
  TOJSONSTRING_METHOD_FAILURE: 'E_120_TOJSONSTRING_METHOD_FAILURE',
  /** Keychain key already exists during key pair generation (error 120-3) */
  KEYCHAIN_KEY_EXISTS: 'E_120_KEYCHAIN_KEY_EXISTS_ERROR',
  /** Keychain key does not exist when retrieving key pair (error 120-4) */
  KEYCHAIN_KEY_DOESNT_EXIST: 'E_120_KEYCHAIN_KEY_DOESNT_EXIST_ERROR',
  /** Keychain key generation error during key pair generation (error 120-5) */
  KEYCHAIN_KEY_GENERATION_ERROR: 'E_120_KEYCHAIN_KEY_GENERATION_ERROR',
  /** Error creating device info JWT during client registration (error 120-6) */
  JWT_DEVICE_INFO_ERROR: 'E_120_JWT_DEVICE_INFO_ERROR',
  /**
   * Keychain/secure storage temporarily unreadable (device locked, auth failure) during
   * client registration — transient and retryable, the signing key may well exist (iOS-only)
   */
  KEYCHAIN_UNAVAILABLE: 'E_120_KEYCHAIN_UNAVAILABLE_ERROR',

  // --- Native error codes (see per-entry docs for platform availability) ---

  // Account / Token
  /** Account not found in native storage */
  ACCOUNT_NOT_FOUND: 'E_ACCOUNT_NOT_FOUND',
  /** Invalid token type passed to native module */
  INVALID_TOKEN_TYPE: 'E_INVALID_TOKEN_TYPE',
  /** Error deleting a token from native storage */
  TOKEN_DELETE_ERROR: 'E_TOKEN_DELETE_ERROR',

  // Key operations
  /** Key pair not found for the given label */
  KEY_NOT_FOUND: 'E_KEY_NOT_FOUND',
  /** Failed to export or retrieve key material */
  KEY_EXPORT_FAILED: 'E_KEY_EXPORT_FAILED',
  /** Unexpected error during key operations */
  KEY_ERROR: 'E_KEY_ERROR',
  /** Android KeyStore is not available on this device (Android-only) */
  KEYSTORE_UNAVAILABLE: 'E_KEYSTORE_UNAVAILABLE',
  /** Error accessing the platform keystore */
  KEYSTORE_ERROR: 'E_KEYSTORE_ERROR',

  // JWT / Signing
  /** Device UUID not available (iOS-only) */
  UUID_NOT_FOUND: 'E_UUID_NOT_FOUND',
  /** No signing keys available */
  NO_KEYS_FOUND: 'E_NO_KEYS_FOUND',
  /** Key pair exists but could not be loaded */
  KEYPAIR_RETRIEVAL_FAILED: 'E_KEYPAIR_RETRIEVAL_FAILED',
  /** JWT signing or serialization failed */
  JWT_SIGN_FAILED: 'E_JWT_SIGN_FAILED',

  // PIN
  /** Invalid parameters passed to a PIN operation */
  INVALID_PARAMETERS: 'E_INVALID_PARAMETERS',
  /** Failed to set PIN */
  SET_PIN_FAILED: 'E_SET_PIN_FAILED',
  /** Failed to delete PIN */
  DELETE_PIN_FAILED: 'E_DELETE_PIN_FAILED',

  // Device authentication
  /** Non-cancel failure to authenticate during unlock, including the prompt failing to show */
  DEVICE_AUTH_FAILED: 'E_DEVICE_AUTH_FAILED',
  /** No device passcode/biometrics are set up at unlock time (e.g. removed since the last check) */
  DEVICE_AUTH_UNAVAILABLE: 'E_DEVICE_AUTH_UNAVAILABLE',

  // Parsing
  /** JSON serialization failed in the native module */
  JSON_SERIALIZATION_FAILED: 'E_JSON_SERIALIZATION_FAILED',
  /** JWS token could not be parsed (malformed or invalid format) */
  FAILED_TO_PARSE_JWS: 'E_FAILED_TO_PARSE_JWS',
} as const;

/**
 * Shape of errors thrown by React Native native module promise rejections.
 * The `code` property corresponds to the first argument passed to `reject()` / `promise.reject()`.
 */
export interface BcscNativeError extends Error {
  code: string;
  /**
   * Diagnostics attached by the native layer (iOS: the rejected NSError's userInfo).
   * Keychain failures include the failure site, underlying error, and key inventory.
   * Bridge-serializable values only; absent on Android rejections.
   */
  userInfo?: Record<string, unknown>;
}

/**
 * Type guard to check if an unknown error is a native module error with a `code` property.
 */
export const isBcscNativeError = (error: unknown): error is BcscNativeError => {
  return error instanceof Error && 'code' in error;
};

export interface TokenInfo {
  id: string;
  type: TokenType;
  token: string;
  created: number; // Unix timestamp in seconds
  expiry?: number | null; // Unix timestamp in seconds or null
}

export interface PrivateKeyInfo {
  id: string; // 'id' for platform neutrality
  keyType?: string;
  keySize?: number;
  created?: number; // Timestamp — SECONDS since epoch on iOS, MILLISECONDS on Android (see KeyPublicInfo.created)
}

/**
 * Public RSA key material for a single local key, used by the key-recovery flow (#4166) to
 * match local keys against the server's jwks by modulus bytes.
 *
 * `n`/`e` are platform-native encodings, NOT normalized: iOS emits standard base64 with the
 * DER leading 0x00 sign byte retained, Android emits canonical unpadded base64url. Consumers
 * MUST decode-tolerantly normalize before comparing — see
 * app/src/bcsc-theme/utils/jwk-modulus.ts. Never raw-string-compare `n`.
 */
export interface KeyPublicInfo {
  id: string;
  n: string;
  e: string;
  /**
   * Creation timestamp — platform units differ, same as {@link PrivateKeyInfo.created} /
   * `getAllKeys()`: iOS reports SECONDS since epoch (`Date.timeIntervalSince1970`), Android
   * reports MILLISECONDS since epoch (`System.currentTimeMillis()`-based). Never compare this
   * value across platforms. Key-recovery's newest-wins ordering is safe regardless, because it
   * only ever compares `created` values gathered from a single device's platform at runtime.
   */
  created?: number;
}

// This enum must match the native equivalent. See Token.swift for iOS
// and Token.kt for Android.
export enum TokenType {
  Access = 0,
  Refresh = 1,
  Registration = 2,
}

/**
 * BCSC Card Type enum matching native app enums.
 * iOS: CredentialType in GlobalEnums.swift
 * Android: BcscCardType in BcscCardType.java
 */
export enum BCSCCardType {
  /** Photo BC Services Card */
  PhotoCard = 'BC Services Card Photo',
  /** Non-Photo BC Services Card */
  NonPhotoCard = 'BC Services Card Non-Photo',
  /** Combined BC Driver's Licence and Services Card */
  ComboCard = 'BC Services Card Combo',
  /** Non-BCSC verification */
  NonBcsc = 'N/A',
}

/**
 * BCSC Account Type enum matching native app enums.
 * iOS: accountType string values in Credential.swift
 * Android: BcscAccountType in BcscAccountType.kt
 */
export enum BCSCAccountType {
  /** BC Services Card with photo */
  PhotoCard = 'BC Services Card with photo',
  /** BC Services Card without photo */
  NonPhotoCard = 'BC Services Card without photo',
  /** Other - no BC Services Card (non-BCSC verification) */
  NoBcscCard = 'Other - no BC Services Card',
}

export interface KeyPair {
  id: string; // 'id' for platform neutrality
  publicKey: string;
  privateKey?: string; // may not be available in secure hardware
  privateKeyAvailable: string; // Indicates if the private key exists,
  // even if not extractable
}
export interface ProviderInfo {
  // Assuming Provider can be represented like this
  issuer: string;
  // Add other relevant provider properties
}

export interface ClientRegistrationInfo {
  provider: ProviderInfo;
  clientID: string;
  redirectURI: string;
  registrationClientURI: string;
  created: number; // Timestamp
  updated: number; // Timestamp
  keyIDs: string[];
  accessTokenIDs: string[];
  // Add other fields from ClientRegistration as needed, e.g., for authorizationRequest, credential
}

// Credential interfaces matching v3 structure
export interface CredentialInfo {
  // Core identification
  issuer: string;
  subject: string;
  label: string;

  // Timestamps
  created: number; // Unix timestamp in seconds
  lastUsed?: number | null; // Unix timestamp in seconds
  updatedDate?: number | null; // Unix timestamp in seconds

  // BCSC specific fields
  bcscEvent: 'Authorization' | 'Renewal' | 'Replace' | 'Cancel' | 'Expire'; // Maps to BcscEvent enum
  bcscReason: string; // Maps to BcscReason enum
  bcscStatusDate?: number | null; // Unix timestamp in seconds
  bcscEventDate?: number | null; // Unix timestamp in seconds

  // Device and account info
  devicesCount?: number | null;
  maxDevices?: number | null;
  cardType?: BCSCCardType;
  accountType?: BCSCAccountType;

  // Security and authentication
  acr?: number | null; // Authentication Context Reference / LOA level

  // Card expiry
  cardExpiry?: string | null; // Card expiry date string
  cardExpiryDateString?: string | null; // iOS format
  cardExpiryWarningText?: string | null;

  // UI state flags
  hasShownExpiryAlert?: boolean;
  hasShownFeedbackAlert?: boolean;

  // Token references (iOS specific)
  accessTokenIDs?: string[];
  refreshTokenIDs?: string[];

  // Client registration reference
  clientID?: string | null;
}

// Simplified credential for basic operations
export interface BasicCredentialInfo {
  issuer: string;
  subject: string;
  label: string;
  created: number;
  cardType?: BCSCCardType;
  accountType?: BCSCAccountType;
}

const LINKING_ERROR =
  `The package 'react-native-attestation' doesn't seem to be linked. Make sure: \n\n` +
  Platform.select({ ios: "- You have run 'pod install'\n", default: '' }) +
  '- You rebuilt the app after installing the package\n' +
  '- You are not using Expo Go\n';

// @ts-expect-error global.__turboModuleProxy is a global variable injected by TurboModuleProxy
const isTurboModuleEnabled = global.__turboModuleProxy != null;

const BcscCoreModule = isTurboModuleEnabled ? NativeBcscCoreSpec : NativeModules.BcscCore;

const BcscCore =
  BcscCoreModule ??
  new Proxy(
    {},
    {
      get() {
        throw new Error(LINKING_ERROR);
      },
    }
  );

/**
 * Retrieves information for all available private keys.
 * @returns A promise that resolves to an array of PrivateKeyInfo objects.
 */
export const getAllKeys = (): Promise<PrivateKeyInfo[]> => {
  return BcscCore.getAllKeys();
};

/**
 * Retrieves every local private key together with its public RSA components (modulus/
 * exponent). Used by the key-recovery flow to match local keys against the server's jwks by
 * modulus bytes — see {@link KeyPublicInfo} for encoding caveats.
 */
export const getAllKeysWithPublicInfo = (): Promise<KeyPublicInfo[]> => {
  return BcscCore.getAllKeysWithPublicInfo();
};

/**
 * Marks a keystore alias as the active (newest) signing key. Used by the 401
 * key-recovery flow to point the wallet at the kid the server confirms it
 * accepts. Rejects with `E_KEY_NOT_FOUND` if the alias is not in the keystore.
 */
export const setActiveKeyAlias = (alias: string): Promise<void> => {
  return BcscCore.setActiveKeyAlias(alias);
};

/**
 * Permanently deletes a keystore alias and its metadata entry. Used by the
 * 401 key-recovery flow to prune local keys the server does not recognise.
 * Rejects with `E_KEY_DELETE_REFUSED_LAST` if deleting the alias would leave
 * the device with no private keys (defence-in-depth against bricking signing).
 */
export const deleteKey = (alias: string): Promise<void> => {
  return BcscCore.deleteKey(alias);
};

/**
 * Generates a new signing keypair. Generating implicitly makes it the active signing key on
 * both platforms — there is no separate "activate" step — so callers MUST register it with
 * the server or roll back via {@link deleteKey}; never leave it dangling as unregistered.
 */
export const createNewKeyPair = (): Promise<KeyPublicInfo> => {
  return BcscCore.createNewKeyPair();
};

/**
 * The device key a registration carries: the newest key, the one {@link signJWT} signs with. `n` and `e` are
 * encoded as each platform has always sent them (see {@link KeyPublicInfo}), because IAS stores them as sent.
 * Generates a key when there is none, and on iOS also when the newest can't be read, so the caller must register
 * the key it returns.
 * @returns The key's ID, sent as `kid`, and its public RSA components
 * @throws The E_120_* keychain codes, e.g. `E_120_KEYCHAIN_UNAVAILABLE_ERROR` while the keychain is locked (retryable)
 */
export const getRegistrationKey = (): Promise<KeyPublicInfo> => {
  return BcscCore.getRegistrationKey();
};

/**
 * Retrieves a key pair (public and optionally private) for a given label.
 * @param label - The identifier for the key pair.
 * @returns A promise that resolves to a KeyPair object.
 */
export const getKeyPair = (label: string): Promise<KeyPair> => {
  return BcscCore.getKeyPair(label);
};

/**
 * NativeTokenResponse with custom diagnostic field to surface OSStatus or other errors to JS
 */
interface NativeTokenResponse {
  id?: string;
  type?: number;
  token?: string;
  created?: number;
  expiry?: number | null;
  diagnostic?: string;
}

/**
 * Retrieves a token of a specified type.
 * @param tokenType - The type of token to retrieve (e.g., Access, Refresh, Registration).
 * @returns A promise that resolves to a TokenInfo object if found, otherwise null.
 */
export const getToken = async (tokenType: TokenType): Promise<TokenInfo | null> => {
  // Pass the raw numeric value of the enum to the native side
  const nativeToken = (await BcscCore.getToken(tokenType as number)) as NativeTokenResponse | null;
  if (!nativeToken?.id) {
    return null;
  }

  // The native side returns 'type' as a number (rawValue of TokenType).
  // We cast it back to the TokenType enum on the JS side.
  return {
    ...nativeToken,
    type: nativeToken.type as TokenType, // Ensure this aligns with what native returns
  } as TokenInfo;
};

/**
 * Wraps getToken() to return both token and optional diagnostic information
 *
 * @param tokenType - The type of token to retrieve (e.g., Access, Refresh, Registration).
 */
export const getTokenWithDiagnostics = async (
  tokenType: TokenType
): Promise<{ token: TokenInfo | null; diagnostic?: string }> => {
  const nativeToken = (await BcscCore.getToken(tokenType as number)) as NativeTokenResponse | null;
  if (!nativeToken?.id) {
    return { token: null, diagnostic: nativeToken?.diagnostic ?? undefined };
  }
  const { ...token } = nativeToken;

  return {
    token: {
      ...token,
      type: nativeToken.type as TokenType, // Ensure this aligns with what native returns
    } as TokenInfo,
  };
};

/**
 * Saves a token to secure native storage.
 *
 * Use it for the access and refresh tokens. The registration access token is saved with its client ID
 * by {@link setRegistration}, so the two cannot stop matching.
 * @param tokenType - The type of token (Access, Refresh)
 * @param token - The token string to store
 * @param expiry - Optional Unix timestamp in seconds when token expires
 * @returns A promise that resolves to true if saved successfully
 */
export const setToken = async (tokenType: TokenType, token: string, expiry?: number): Promise<boolean> => {
  return BcscCore.setToken(tokenType as number, token, expiry ?? -1);
};

/**
 * Deletes a token from secure native storage.
 *
 * Use it for the access and refresh tokens. The registration access token is removed with its client ID
 * by {@link clearRegistration}.
 * @param tokenType - The type of token to delete (Access, Refresh)
 * @returns A promise that resolves to true if deleted successfully
 */
export const deleteToken = async (tokenType: TokenType): Promise<boolean> => {
  return BcscCore.deleteToken(tokenType as number);
};

/**
 * Sets the issuer in the file system for later reference.
 * @param issuer - The issuer string to set.
 * @returns A promise that resolves to true if the issuer was set successfully.
 */
export const setIssuer = (issuer: string): Promise<boolean> => {
  return BcscCore.setIssuer(issuer);
};

/**
 * Gets the issuer from the file system.
 * @returns A promise that resolves to the issuer string if found, otherwise null.
 */
export const getIssuer = (): Promise<string | null> => {
  return BcscCore.getIssuer();
};

/**
 * Scans the native Application Support directory and returns all file paths.
 * Useful for diagnosing v3 vs v4 storage layouts.
 * Example code to place in App.tsx:
 *
 * ```ts
 * useEffect(() => {
 *   getNativeFilesScan()
 *     .then((scan) => {
 *       logger.info(`[Native File Scan] bundleID: ${scan.bundleID}`)
 *       logger.info(`[Native File Scan] bundleDirectory: ${scan.bundleDirectory}`)
 *       logger.info(`[Native File Scan] bundleDirectoryExists: ${scan.bundleDirectoryExists}`)
 *       logger.info(`[Native File Scan] fileCount: ${scan.fileCount}`)
 *       scan.files.forEach((file) => {
 *         logger.info(`[Native File Scan] ${file}`)
 *       })
 *     })
 *     .catch((error) => {
 *       const errorMsg = error instanceof Error ? error.message : String(error)
 *       logger.error(`[Native File Scan] Error: ${errorMsg}`)
 *     })
 * }, [logger])
 * ```
 */
export const getNativeFilesScan = (): Promise<NativeFilesScan> => {
  return BcscCore.getNativeFilesScan();
};

/**
 * Creates the account, or updates its issuer, security method and nickname.
 *
 * Never changes the client ID: a new account has none, and an existing account keeps the one it has.
 * The client ID belongs to the device registration, which only {@link setRegistration} and
 * {@link clearRegistration} change.
 * @param account - The account fields to save (without id, which is generated for a new account).
 * @returns A promise that resolves when the account has been successfully set.
 */
export const setAccount = (account: NativeAccountWithoutId): Promise<void> => {
  return BcscCore.setAccount(account);
};

/**
 * Saves the device registration: the client ID and issuer on the account record, and the registration
 * access token in secure storage, in one native call.
 *
 * The token is written first and the account second. If the account cannot be saved the token is put
 * back, so a failed save leaves the previous registration in place. Rejects with `E_ACCOUNT_NOT_FOUND`
 * when there is no account to register.
 *
 * The app calls this through its device registration owner only (`services/device-registration`).
 * @param clientID - The client ID the server issued. Never empty.
 * @param issuer - The issuer the device is registered with. Never empty.
 * @param registrationAccessToken - The token that manages this registration; null leaves the stored token as it is.
 */
export const setRegistration = (
  clientID: string,
  issuer: string,
  registrationAccessToken: string | null
): Promise<void> => {
  return BcscCore.setRegistration(clientID, issuer, registrationAccessToken);
};

/**
 * Removes the device registration: the account keeps its issuer, security method and nickname but has no
 * client ID, and the registration access token is deleted. Clearing a registration that is already
 * absent succeeds. Rejects with `E_GET_ACCOUNT_ERROR`, changing nothing, when an account is stored but
 * cannot be read.
 *
 * On iOS every token is stored under the client ID, so delete the access and refresh tokens first.
 *
 * The app calls this through its device registration owner only (`services/device-registration`).
 */
export const clearRegistration = (): Promise<void> => {
  return BcscCore.clearRegistration();
};

/**
 * Retrieves the current account information, including its security method.
 * @returns A promise that resolves to an Account object if an account exists, otherwise null.
 */
export const getAccount = async (): Promise<NativeAccount | null> => {
  return BcscCore.getAccount();
};

/**
 * Explains why {@link getAccount} resolved null, for attaching to error reports. Never rejects.
 * @returns A promise that resolves to the account read status.
 */
export const getAccountReadStatus = async (): Promise<NativeAccountReadStatus> => {
  return await BcscCore.getAccountReadStatus();
};

/** An account that has a device registration, and so a client ID. */
export type RegisteredNativeAccount = NativeAccount & { readonly clientID: string };

/**
 * Checks if an account is registered by verifying the presence of a client ID.
 * @param account - The Account object to check.
 * @returns True if an account is registered, false otherwise.
 */
export const isAccountRegistered = (account: NativeAccount | null): account is RegisteredNativeAccount => {
  return Boolean(account?.clientID);
};

/**
 * Gets the device ID using the platform-specific stable identifier.
 * On Android: Uses Settings.Secure.ANDROID_ID
 * On iOS: Uses UIDevice.current.identifierForVendor
 * Falls back to a generated UUID if platform-specific ID is not available.
 * @returns A promise that resolves to the device ID string.
 */
export const getDeviceId = async (): Promise<string> => {
  return BcscCore.getDeviceId();
};

/**
 * Constructs the body for a refresh token request.
 * This involves creating a JWT, signing it with the latest private key,
 * and then formatting it along with the provided refresh token and other
 * necessary OAuth parameters.
 * @deprecated The app builds this body in TypeScript (`createRefreshTokenRequestBody`), and native code only signs the
 * assertion with {@link signJWT}. Kept until both versions have been compared on a real device.
 * @param issuer - The issuer URL for the OAuth provider.
 * @param clientID - The client ID for the OAuth application.
 * @param refreshToken - The refresh token to include in the request.
 * @returns A promise that resolves to a string containing the full
 *          refresh token request body, or null if an error occurs.
 */
export const getRefreshTokenRequestBody = async (
  issuer: string,
  clientID: string,
  refreshToken: string
): Promise<string | null> => {
  // Validate all parameters are provided
  if (!issuer || !clientID || !refreshToken) {
    throw new Error('All parameters (issuer, clientID, refreshToken) are required');
  }

  return BcscCore.getRefreshTokenRequestBody(issuer, clientID, refreshToken);
};

/** IAS `challenge_source` claim values; stored with the login transaction for Support Tools reporting. */
export enum ChallengeSource {
  LocalAppSwitch = 'local_app_switch',
  PushNotification = 'push_notification',
  RemotePairingCode = 'remote_pairing_code',
  RemotePairingQrCode = 'remote_pairing_qr_code',
}

/**
 * Signs a given pairing code.
 * @deprecated The app builds this token in TypeScript and signs it with {@link signJWT}. Kept until both
 * versions have been compared on a real device.
 * @param code - The pairing code string to sign.
 * @param issuer - The issuer URL for the OAuth provider.
 * @param clientID - The client ID for the OAuth application.
 * @param fcmDeviceToken - The FCM device token for push notifications.
 * @param deviceToken - The APNS device token (iOS only).
 * @param challengeSource - How the login was initiated; sent as the assertion's `challenge_source` claim.
 * @returns A promise that resolves to the signed assertion JWT, or null if an error occurs.
 */
export const signPairingCode = async (
  code: string,
  issuer: string,
  clientID: string,
  fcmDeviceToken: string,
  deviceToken: string | null,
  challengeSource: ChallengeSource
): Promise<string | null> => {
  return BcscCore.signPairingCode(code, issuer, clientID, fcmDeviceToken, deviceToken, challengeSource);
};

/**
 * Creates the dynamic client registration body for OAuth client registration.
 * @deprecated The app builds this body in TypeScript around {@link getRegistrationKey}. Kept until both versions
 * have been compared on a real device.
 * @param fcmDeviceToken - The FCM device token for push notifications.
 * @param deviceToken - Optional device token (APNS token for iOS).
 * @param attestation - Optional attestation data (Play Integrity token for Android, App Store receipt for iOS).
 * @param nickname - Optional nickname to use for client_name. If not provided, falls back to device name.
 * @returns A promise that resolves to the registration body string or null if an error occurs.
 */
export const getDynamicClientRegistrationBody = async (
  fcmDeviceToken: string,
  deviceToken: string | null,
  attestation: string | null,
  nickname?: string | null
): Promise<string | null> => {
  return BcscCore.getDynamicClientRegistrationBody(fcmDeviceToken, deviceToken, attestation, nickname);
};

/**
 * Constructs the body for a device code request.
 * This involves creating a JWT, signing it with the latest private key,
 * and constructing the full OAuth device code request body.
 * @deprecated The app builds this body in TypeScript (`createDeviceCodeRequestBody`), and native code only signs the
 * assertion with {@link signJWT}. Kept until both versions have been compared on a real device.
 * @param deviceCode - The device code received from the authorization server.
 * @param clientId - The client ID for the OAuth application.
 * @param issuer - The issuer URL for the OAuth provider.
 * @param confirmationCode - The confirmation code to include in the request.
 * @returns A promise that resolves to a string containing the full
 *          device code request body, or null if an error occurs.
 */
export const getDeviceCodeRequestBody = async (
  deviceCode: string,
  clientId: string,
  issuer: string,
  confirmationCode: string
): Promise<string | null> => {
  // Validate all parameters are provided
  if (!deviceCode || !clientId || !issuer || !confirmationCode) {
    throw new Error('All parameters (deviceCode, clientId, issuer, confirmationCode) are required');
  }

  return BcscCore.getDeviceCodeRequestBody(deviceCode, clientId, issuer, confirmationCode);
};

export const decodePayload = async (jweString: string, key?: JWK | null): Promise<DecodePayloadResult> => {
  return BcscCore.decodePayload(jweString, key ?? null);
};

export const decodeLoginChallenge = async (jwt: string, key?: JWK): Promise<LoginChallengeResult> => {
  return BcscCore.decodeLoginChallenge(jwt, key ?? null);
};

/**
 * Creates a device signed JWT with the provided claims.
 *
 * @param claims - An object containing the JWT claims
 */
export const createDeviceSignedJWT = async (claims: JWTClaims): Promise<string> => {
  return BcscCore.createSignedJWT(claims);
};

export const createPreVerificationJWT = async (deviceCode: string, clientID: string): Promise<string> => {
  return BcscCore.createPreVerificationJWT(deviceCode, clientID);
};

/**
 * Reads the device and app values IAS receives as device claims, exactly as the platform reports them.
 * Never rejects.
 */
export const getDeviceInfo = async (): Promise<NativeDeviceInfo> => {
  return BcscCore.getDeviceInfo();
};

/**
 * Signs a JWT payload with the newest device key: RS512, with the key's ID as `kid`.
 * @param payload - The claims as JSON text, signed byte for byte, so the caller controls how they are serialized
 * @returns The compact JWS
 * @throws If there is no device key or signing fails
 */
export const signJWT = async (payload: string): Promise<string> => {
  return BcscCore.signJWT(payload);
};

/**
 * Encrypts a payload to a server key as a compact JWE, with each platform's existing algorithms:
 * iOS RSA1_5 + A128CBC-HS256, Android RSA-OAEP-256 + A256GCM.
 * @param payload - The text to encrypt, e.g. a signed JWT
 * @param key - The server's RSA public key
 * @returns The compact JWE
 * @throws If the key can't be used or encryption fails
 */
export const encryptJWE = async (payload: string, key: JWK): Promise<string> => {
  return BcscCore.encryptJWE(payload, key);
};

export const hashBase64 = async (base64: string): Promise<string> => {
  return BcscCore.hashBase64(base64);
};

/**
 * Copies a recorded video into a real MP4 container, without re-encoding, and deletes the original.
 *
 * iOS: VisionCamera v5 records QuickTime even when asked for MP4, which IAS rejects. Android: the
 * recording is already MP4, so the same path is returned unchanged.
 *
 * @param path - Path (or file:// URI) of the recorded video
 * @returns Path of the MP4 file, in the same form (path or file:// URI) as the input
 * @throws If the video can't be read or exported
 */
export const remuxVideoToMp4 = async (path: string): Promise<string> => {
  return BcscCore.remuxVideoToMp4(path);
};

/**
 * Sets the audio session up for video recording and activates it. Call before each recording.
 *
 * iOS: another component (e.g. a video player) can deactivate the shared audio session while the camera is
 * running, and VisionCamera v5 only configures audio when the camera starts, so later recordings are silent.
 * Keeps audio on the built-in route (no Bluetooth), avoiding the A/V offset buffered Bluetooth output adds.
 * Android: no-op.
 *
 * @throws If the audio session can't be configured or activated
 */
export const activateAudioSessionForRecording = async (): Promise<void> => {
  return BcscCore.activateAudioSessionForRecording();
};

/**
 * iOS: holds about 30s of background time (may be refused) until {@link endBackgroundTask}; expiry ends it silently.
 * Android: resolves `null`. `name` is a fixed label, never a URL. Resolves a task id, or `null` if none was granted.
 */
export const beginBackgroundTask = async (name: string): Promise<number | null> => {
  // iOS delivers a native nil as undefined, so normalise to the documented null
  return (await BcscCore.beginBackgroundTask(name)) ?? null;
};

/**
 * Releases background time taken by {@link beginBackgroundTask}. Safe to call for an id that already ended or
 * expired. Android: no-op.
 */
export const endBackgroundTask = async (taskId: number): Promise<void> => {
  return BcscCore.endBackgroundTask(taskId);
};

/**
 * Creates a quick login JWT assertion matching the format used in ias-ios app.
 * This creates a signed JWT with device info claims and access token nonce, following QuickLoginProtocol pattern.
 * @deprecated The app builds this token in TypeScript, then signs and encrypts it with {@link signJWT} and
 * {@link encryptJWE}. Kept until both versions have been compared on a real device.
 * @param accessToken - The access token to include in the nonce
 * @param clientId - The client ID (used for both iss claim)
 * @param issuer - The issuer/audience for the JWT
 * @param clientRefId - The client reference ID (used for client_ref_id claim)
 * @param key - The JWK public key object for encryption
 * @param fcmDeviceToken - The FCM device token for push notifications
 * @param deviceToken - The device token (APNS token on iOS, optional)
 * @returns A promise that resolves to the signed and encrypted JWT string
 */
export const createQuickLoginJWT = async (
  accessToken: string,
  clientId: string,
  issuer: string,
  clientRefId: string,
  key: JWK,
  fcmDeviceToken: string,
  deviceToken: string | null
): Promise<string> => {
  return BcscCore.createQuickLoginJWT(accessToken, clientId, issuer, clientRefId, key, fcmDeviceToken, deviceToken);
};

/**
 * Removes the current account from the accounts file
 * @returns A promise that resolves when the account has been successfully removed.
 */
export const removeAccount = async (): Promise<void> => {
  return BcscCore.removeAccount();
};

/**
 * Deletes all locally stored keychain data
 * @returns A promise that resolves when the work is done
 */
export const clearAllKeychainData = async (): Promise<void> => {
  return BcscCore.clearAllKeychainData();
};

// Export authentication types
export { BiometricType } from './NativeBcscCore';
export type { DeviceSecurityUnlockResult, PINSetupResult, PINVerificationResult } from './NativeBcscCore';

/**
 * Sets a user-created PIN for the current account.
 * @param pin - The PIN to set (should be validated before calling)
 * @returns A promise that resolves to setup result with success status and wallet key hash
 */
export const setPIN = async (pin: string): Promise<import('./NativeBcscCore').PINSetupResult> => {
  return BcscCore.setPIN(pin);
};

/**
 * Verifies a PIN for the current account. Only checks the PIN: wrong attempts are counted, and
 * lockouts enforced, by the caller.
 * @param pin - The PIN to verify
 * @returns A promise that resolves to verification result with success status and wallet key hash on success
 */
export const verifyPIN = async (pin: string): Promise<import('./NativeBcscCore').PINVerificationResult> => {
  return BcscCore.verifyPIN(pin);
};

/**
 * Deletes the PIN for the current account.
 * @returns A promise that resolves to true on success
 */
export const deletePIN = async (): Promise<boolean> => {
  return BcscCore.deletePIN();
};

/**
 * Checks if a PIN is set for the current account.
 * @returns A promise that resolves to true if PIN is set, false otherwise
 */
export const hasPINSet = async (): Promise<boolean> => {
  return BcscCore.hasPINSet();
};

/**
 * Performs device authentication (biometric or passcode).
 * @param reason - Optional reason string for the authentication prompt
 * @returns A promise that resolves to true on successful authentication
 */
export const performDeviceAuthentication = async (reason?: string): Promise<boolean> => {
  return BcscCore.performDeviceAuthentication(reason);
};

/**
 * Checks if device authentication is available.
 * @returns A promise that resolves to true if device authentication is available
 */
export const canPerformDeviceAuthentication = async (): Promise<boolean> => {
  return BcscCore.canPerformDeviceAuthentication();
};

/**
 * Gets the available biometric type.
 * @returns A promise that resolves to the biometric type: 'none', 'touchID', 'faceID', or 'opticID'
 */
export const getAvailableBiometricType = async (): Promise<import('./NativeBcscCore').BiometricType> => {
  return BcscCore.getAvailableBiometricType();
};

/**
 * Checks if biometric authentication (not including passcode) is available.
 * @returns A promise that resolves to true if biometric authentication is available
 */
export const canPerformBiometricAuthentication = async (): Promise<boolean> => {
  return BcscCore.canPerformBiometricAuthentication();
};

/**
 * Sets the security method for the current account.
 * @param securityMethod - The security method to set
 * @returns A promise that resolves to true on success
 */
export const setAccountSecurityMethod = async (
  securityMethod: import('./NativeBcscCore').AccountSecurityMethod
): Promise<boolean> => {
  return BcscCore.setAccountSecurityMethod(securityMethod);
};

/**
 * Gets the security method for the current account.
 * @returns A promise that resolves to the security method string
 * @throws E_ACCOUNT_NOT_FOUND when no account exists (both platforms); there is no default method
 */
export const getAccountSecurityMethod = async (): Promise<import('./NativeBcscCore').AccountSecurityMethod> => {
  return BcscCore.getAccountSecurityMethod();
};

/**
 * Gets the best available account security method based on device capabilities.
 * @returns A promise that resolves to the recommended security method
 */

/**
 * Sets up device security by generating a random PIN internally,
 * storing its hash behind biometric auth, and returning the wallet key.
 * Call this during onboarding when user chooses device security.
 *
 * This replaces the old flow of:
 * 1. Generate random PIN with generateRandomPIN()
 * 2. Store it with setDeviceSecurityPIN()
 *
 * @returns A promise that resolves to setup result containing:
 *   - success: Whether setup succeeded
 *   - walletKey: The PBKDF2-derived key (base64 encoded) for Askar wallet
 *   - isAutoGenerated: Always true for this method
 */
export const setupDeviceSecurity = async (): Promise<import('./NativeBcscCore').PINSetupResult> => {
  return BcscCore.setupDeviceSecurity();
};

/**
 * Unlocks using device security (biometric/passcode) and returns the wallet key.
 * Call this on app unlock when account uses device security method.
 *
 * This combines the old flow of:
 * 1. performDeviceAuthentication()
 * 2. getPINHash()
 *
 * @param reason - Optional reason string for the biometric prompt
 * @returns A promise that resolves to unlock result containing:
 *   - success: Whether unlock succeeded; false ONLY when the user deliberately cancelled the prompt
 *   - walletKey: The PBKDF2-derived key (base64 encoded), only present on success
 * @throws E_DEVICE_AUTH_FAILED for a non-cancel auth failure (lockout, system cancel, prompt not shown, ...)
 * @throws E_DEVICE_AUTH_UNAVAILABLE when the OS reports no passcode/biometrics at prompt time
 * @throws Other native codes (e.g. E_ACCOUNT_NOT_FOUND) for failures outside the prompt
 */
export const unlockWithDeviceSecurity = async (
  reason?: string
): Promise<import('./NativeBcscCore').DeviceSecurityUnlockResult> => {
  return BcscCore.unlockWithDeviceSecurity(reason);
};

/**
 * Checks if the stored PIN was auto-generated (for device security) or user-created.
 * This flag is useful for prompting users to create their own memorable PIN
 * in future app versions (Phase 2).
 *
 * @returns A promise that resolves to true if PIN was auto-generated, false if user-created
 */
export const isPINAutoGenerated = async (): Promise<boolean> => {
  return BcscCore.isPINAutoGenerated();
};

/**
 * Gets the stored authorization request data.
 *
 * This reads from the authorization_request file in Application Support (iOS)
 * or encrypted storage (Android). The storage location and format is compatible
 * with the v3 native app for migration purposes.
 *
 * The authorization request contains:
 * - Device flow codes (deviceCode, userCode)
 * - User identity info (birthdate, csn, verifiedEmail)
 * - User profile (firstName, lastName, middleNames, address)
 * - Request metadata (status, expiry, etc.)
 *
 * @returns A promise that resolves to the authorization request data, or null if not stored
 */
export const getAuthorizationRequest = async (): Promise<NativeAuthorizationRequest | null> => {
  return BcscCore.getAuthorizationRequest();
};

/**
 * Saves authorization request data to storage.
 *
 * This writes to the authorization_request file in Application Support (iOS)
 * or encrypted storage (Android). The storage location and format is compatible
 * with the v3 native app for migration purposes.
 *
 * @param data - The authorization request data to save
 * @returns A promise that resolves to true if saved successfully
 */
export const setAuthorizationRequest = async (data: NativeAuthorizationRequest): Promise<boolean> => {
  return BcscCore.setAuthorizationRequest(data);
};

/**
 * Deletes the stored authorization request data.
 *
 * @returns A promise that resolves to true if deleted successfully (or if it didn't exist)
 */
export const deleteAuthorizationRequest = async (): Promise<boolean> => {
  return BcscCore.deleteAuthorizationRequest();
};

/**
 * Address information for user metadata.
 */
export interface SecureStateAddress {
  streetAddress?: string;
  locality?: string;
  postalCode?: string;
  country?: string;
  region?: string;
}

/**
 * User metadata for non-BCSC verification flows.
 */
export interface SecureStateUserMetadata {
  firstName?: string;
  lastName?: string;
  middleNames?: string;
  address?: SecureStateAddress;
}

/**
 * Known account flag keys for type safety.
 * These correspond to v3 UserDefaultKeys (iOS) / SharedPreferences keys (Android).
 */
export interface AccountFlags {
  /** Whether user's email has been verified */
  isEmailVerified?: boolean;
  /** Whether user chose to skip email verification */
  userSkippedEmailVerification?: boolean;
  /** User's email address (if entered but not yet verified) */
  emailAddress?: string;
  /** Temporary email ID for pending verification */
  temporaryEmailId?: string;
  /** Whether user has submitted a verification video */
  userSubmittedVerificationVideo?: boolean;
  /** Whether user has dismissed the device auth confirmation screen ("Do not show me this again") */
  notShowDeviceAuthenticationPrepAgain?: boolean;
}

/**
 * Android-only global flags that are not tied to any account.
 * On Android these are stored in global SharedPreferences (v3 compatible).
 */
interface AndroidGlobalFlags {
  notShowDeviceAuthenticationPrepAgain?: boolean;
}

/**
 * Returns whether the user has dismissed the device auth preparation screen.
 *
 * Platform-aware: on iOS reads from account flags (account_flag file),
 * on Android reads from global SharedPreferences (no account required).
 */
export const getHideDeviceAuthPrepFlag = async (): Promise<boolean | undefined> => {
  if (Platform.OS === 'ios') {
    const { notShowDeviceAuthenticationPrepAgain } = (await BcscCore.getAccountFlags()) as AccountFlags;
    return notShowDeviceAuthenticationPrepAgain;
  } else {
    const { notShowDeviceAuthenticationPrepAgain } = (await BcscCore.getAndroidGlobalFlags()) as AndroidGlobalFlags;
    return notShowDeviceAuthenticationPrepAgain;
  }
};

/**
 * Sets the "do not show device auth prep screen again" flag.
 *
 * Platform-aware: on iOS writes to account flags (account_flag file),
 * on Android writes to global SharedPreferences (no account required).
 */
export const setHideDeviceAuthPrepFlag = async (value: boolean): Promise<boolean> => {
  if (Platform.OS === 'ios') {
    return BcscCore.setAccountFlags({ notShowDeviceAuthenticationPrepAgain: value });
  } else {
    return BcscCore.setAndroidGlobalFlags({ notShowDeviceAuthenticationPrepAgain: value });
  }
};

/**
 * Gets account flags from native storage.
 *
 * These flags are stored in v3-compatible locations:
 * - iOS: account_flag file in Application Support
 * - Android: Account-specific SharedPreferences
 *
 * This enables rollback to v3 while preserving user's email verification state.
 *
 * @returns A promise that resolves to the account flags
 */
export const getAccountFlags = async (): Promise<AccountFlags> => {
  return BcscCore.getAccountFlags() as Promise<AccountFlags>;
};

/**
 * Sets account flags in native storage.
 *
 * These flags are stored in v3-compatible locations:
 * - iOS: account_flag file in Application Support
 * - Android: Account-specific SharedPreferences
 *
 * This enables rollback to v3 while preserving user's email verification state.
 *
 * @param flags - The flags to set (will be merged with existing flags)
 * @returns A promise that resolves to true if saved successfully
 */
export const setAccountFlags = async (flags: AccountFlags): Promise<boolean> => {
  return BcscCore.setAccountFlags(flags);
};

/**
 * Deletes all account flags from native storage.
 *
 * @returns A promise that resolves to true if deleted successfully
 */
export const deleteAccountFlags = async (): Promise<boolean> => {
  return BcscCore.deleteAccountFlags();
};

/**
 * Evidence image side information.
 */
export interface EvidenceImageSide {
  image_side_name: 'FRONT_SIDE' | 'BACK_SIDE';
  image_side_label: string;
  image_side_tip: string;
}

/**
 * Photo metadata for evidence documents.
 */
export interface PhotoMetadata {
  label: string;
  content_type: string;
  content_length: number;
  date: number;
  sha256: string;
  filename?: string;
  file_path: string;
}

/**
 * Evidence type definition - matches the API response structure.
 */
export interface EvidenceType {
  evidence_type: string;
  has_photo: boolean;
  group: 'BRITISH COLUMBIA' | 'CANADA, OR OTHER LOCATION IN CANADA' | 'UNITED STATES' | 'OTHER COUNTRIES';
  group_sort_order: number;
  sort_order: number;
  collection_order: 'FIRST' | 'SECOND' | 'BOTH';
  document_reference_input_mask: string;
  document_reference_label: string;
  document_reference_sample: string;
  image_sides: EvidenceImageSide[];
  evidence_type_label: string;
}

/**
 * Matches additionalEvidenceData field in React Native store
 */
export interface EvidenceMetadata {
  /** Evidence type information - full EvidenceType object */
  evidenceType?: EvidenceType;
  /** Photo metadata array */
  metadata: PhotoMetadata[];
  /** Document number/reference */
  documentNumber?: string;
  /** Raw barcode data captured during evidence photo capture, sent to backend with document upload */
  barcodes?: BarcodePayload[];
}

/** Address block sent inside a PDF-417 barcode entry (matches v3 iOS structure). */
export interface BarcodeAddressPayload {
  street_address: string;
  locality: string;
  province: string;
  postal_code: string;
  country: string;
}

/** A single barcode entry in the evidence upload payload (matches iOS structure). */
export type BarcodePayload =
  | {
      type: 'PDF_417';
      content_type: 'AAMVA_3TRACK_PDF417';
      version?: string;
      jurisdiction_version?: string;
      iso_iin?: string;
      customer_id?: string;
      document_number?: string;
      expires?: string;
      family_name?: string;
      given_names?: string;
      birthdate?: string;
      address?: BarcodeAddressPayload;
    }
  | {
      type: 'CODE_128';
      value: string;
    };

/**
 * Gets evidence metadata from native storage.
 *
 * @returns A promise that resolves to the evidence metadata array
 */
export const getEvidence = async (): Promise<EvidenceMetadata[]> => {
  return BcscCore.getEvidence() as Promise<EvidenceMetadata[]>;
};

/**
 * Sets evidence metadata in native storage.
 *
 * @param evidence - The evidence metadata array to save
 * @returns A promise that resolves to true if saved successfully
 */
export const setEvidence = async (evidence: EvidenceMetadata[]): Promise<boolean> => {
  return BcscCore.setEvidence(evidence);
};

/**
 * Deletes all evidence data from native storage, including photo files.
 *
 * @returns A promise that resolves to true if deleted successfully
 */
export const deleteEvidence = async (): Promise<boolean> => {
  return BcscCore.deleteEvidence();
};

/**
 * Saves a photo to permanent storage.
 * Android: Writes JPEG to `{filesDir}/documents/{filename}`
 * iOS: Writes JPEG to Application Support/documents/`{filename}`
 *
 * @param base64Data - Base64-encoded photo data
 * @param filename - Target filename
 * @returns The absolute path to the saved file
 */
export const saveEvidencePhoto = async (base64Data: string, filename: string): Promise<string> => {
  return BcscCore.saveEvidencePhoto(base64Data, filename);
};

/**
 * Credential Management
 *
 * These methods manage the credential object that indicates verified account status.
 * Migrating from v3, the presence of a credential object means the account
 * is verified and can access the verified card screen.
 *
 * Storage locations:
 * - iOS: Stored within ClientRegistration in secure keychain
 * - Android: Stored within Provider → ClientRegistration in secure storage
 */

/**
 * Store credential information in secure native storage.
 * This is the primary indicator of account verification status.
 *
 * @param credential - The credential information to store
 */
export async function setCredential(credential: CredentialInfo): Promise<void> {
  return BcscCore.setCredential(credential);
}

/**
 * Retrieve stored credential information from secure native storage.
 *
 * @returns The stored credential or null if none exists
 */
export async function getCredential(): Promise<CredentialInfo | null> {
  return BcscCore.getCredential();
}

/**
 * Remove credential information from secure native storage.
 * This effectively marks the account as not verified.
 */
export async function deleteCredential(): Promise<void> {
  return BcscCore.deleteCredential();
}

/**
 * Check if a credential exists without retrieving it.
 * Useful for quick verification status checks.
 *
 * @returns True if credential exists, false otherwise
 */
export async function hasCredential(): Promise<boolean> {
  return BcscCore.hasCredential();
}
/**
 *  A native module function that checks if a 3rd party keyboard is currently active on an android device.
 *  iOS does not support this check and will always return false.
 *
 * @returns True if a 3rd party keyboard is active, false otherwise
 */
export const isThirdPartyKeyboardActive = async (): Promise<boolean> => {
  return BcscCore.isThirdPartyKeyboardActive();
};

/**
 * Opens the keyboard selector on Android to allow the user to switch their keyboards.
 * iOS does not support this and will always resolve immediately.
 *
 * @returns A promise that resolves when the selector is open
 */
export const openAndroidKeyboardSelector = async (): Promise<void> => {
  return BcscCore.openKeyboardSelector();
};

/**
 * Moves the app's task to the background on Android without finishing the Activity,
 * revealing the previous task. iOS does not support this and will always resolve immediately.
 *
 * @returns A promise that resolves once the task has moved. Rejects if it could not be moved (E_MOVE_TO_BACKGROUND_ERROR)
 */
export const moveAppToBackground = async (): Promise<void> => {
  await BcscCore.moveAppToBackground();
};

/**
 * Checks if a Bluetooth audio output device (headset, or A2DP speaker) is currently connected on Android.
 * Needs no Bluetooth permission, so it can run before deciding whether to ask for one.
 * iOS is not implemented yet and always resolves null.
 *
 * @returns True if a Bluetooth audio output is connected, false if not, or null if unknown (iOS)
 * @throws If detection fails, so callers can tell "no headset" from "detection failed"
 */
export const isBluetoothAudioConnected = async (): Promise<boolean | null> => {
  return BcscCore.isBluetoothAudioConnected();
};

/**
 * Gets saved services from native storage.
 *
 * These are stored in v3-compatible locations:
 * - iOS: client_metadata file in Application Support (NSKeyedArchiver)
 * - Android: Encrypted clientmetadata file
 *
 * On v3→v4 migration, this reads the bookmarked services the user had saved in v3.
 *
 * @returns A promise that resolves to the array of saved service metadata
 */
export const getSavedServices = async (): Promise<NativeSavedService[]> => {
  return BcscCore.getSavedServices();
};

/**
 * Saves services to native storage.
 *
 * These are stored in v3-compatible locations:
 * - iOS: client_metadata file in Application Support (NSKeyedArchiver)
 * - Android: Encrypted clientmetadata file
 *
 * @param services - The saved service metadata array to write
 * @returns A promise that resolves to true if saved successfully
 */
export const setSavedServices = async (services: NativeSavedService[]): Promise<boolean> => {
  return BcscCore.setSavedServices(services);
};

/**
 * Deletes all saved services from native storage.
 *
 * @returns A promise that resolves to true if deleted successfully
 */
export const deleteSavedServices = async (): Promise<boolean> => {
  return BcscCore.deleteSavedServices();
};
