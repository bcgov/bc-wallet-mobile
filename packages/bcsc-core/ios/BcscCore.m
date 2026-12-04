#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE (BcscCore, NSObject)

RCT_EXTERN_METHOD(getAllKeys : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getAllKeysWithPublicInfo : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(setActiveKeyAlias : (NSString *)alias resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(deleteKey : (NSString *)alias resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(createNewKeyPair : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getKeyPair : (NSString *)label resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getToken : (nonnull NSNumber *)tokenTypeNumber resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(setToken : (nonnull NSNumber *)tokenTypeNumber tokenString : (NSString *)tokenString expiry : (
    nonnull NSNumber *)expiry resolve : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(deleteToken : (nonnull NSNumber *)tokenTypeNumber resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(setIssuer : (NSString *)issuer resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getIssuer : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getNativeFilesScan : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getAccountReadStatus : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(setAccount : (NSDictionary *)account resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(
    setRegistration : (NSString *)clientID issuer : (NSString *)issuer registrationAccessToken : (NSString *_Nullable)
        registrationAccessToken resolve : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(clearRegistration : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getAccount : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getDeviceId : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(removeAccount : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(clearAllKeychainData : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getRefreshTokenRequestBody : (NSString *)issuer clientID : (NSString *)clientID refreshToken : (
    NSString *)refreshToken resolve : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(signPairingCode : (NSString *)code issuer : (NSString *)issuer clientID : (NSString *)
                      clientID fcmDeviceToken : (NSString *)fcmDeviceToken deviceToken : (NSString *_Nullable)
                          deviceToken challengeSource : (NSString *)challengeSource resolve : (RCTPromiseResolveBlock)
                              resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getDynamicClientRegistrationBody : (NSString *)fcmDeviceToken deviceToken : (NSString *_Nullable)
                      deviceToken attestation : (NSString *_Nullable)attestation nickname : (NSString *_Nullable)
                          nickname resolve : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getDeviceCodeRequestBody : (NSString *)deviceCode clientID : (NSString *)clientID issuer : (
    NSString *)issuer confirmationCode : (NSString *)confirmationCode resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(decodePayload : (NSString *)jweString key : (NSDictionary *_Nullable)
                      key resolve : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(decodeLoginChallenge : (NSString *)jwt key : (NSDictionary *_Nullable)
                      key resolve : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(createPreVerificationJWT : (NSString *)deviceCode clientID : (NSString *)
                      clientID resolve : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(hashBase64 : (NSString *)base64 resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(remuxVideoToMp4 : (NSString *)path resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(activateAudioSessionForRecording : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)
                      reject)

RCT_EXTERN_METHOD(beginBackgroundTask : (NSString *)name resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(endBackgroundTask : (nonnull NSNumber *)taskId resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(createQuickLoginJWT : (NSString *)accessToken clientId : (NSString *)clientId issuer : (
    NSString *)issuer clientRefId : (NSString *)clientRefId key : (NSDictionary *)key fcmDeviceToken : (NSString *)
                      fcmDeviceToken deviceToken : (NSString *_Nullable)deviceToken resolve : (RCTPromiseResolveBlock)
                          resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(createSignedJWT : (NSDictionary *)claims resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getDeviceInfo : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getRegistrationKey : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(signJWT : (NSString *)payload resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(encryptJWE : (NSString *)payload key : (NSDictionary *)key resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

// PIN Authentication Methods
RCT_EXTERN_METHOD(setPIN : (NSString *)pin resolve : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)
                      reject)

RCT_EXTERN_METHOD(verifyPIN : (NSString *)pin resolve : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)
                      reject)

RCT_EXTERN_METHOD(deletePIN : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(hasPINSet : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

// Device Authentication Methods
RCT_EXTERN_METHOD(performDeviceAuthentication : (NSString *_Nullable)reason resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(canPerformDeviceAuthentication : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)
                      reject)

RCT_EXTERN_METHOD(getAvailableBiometricType : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(canPerformBiometricAuthentication : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)
                      reject)

// Account Security Methods
RCT_EXTERN_METHOD(setAccountSecurityMethod : (NSString *)securityMethod resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getAccountSecurityMethod : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

// Device Security Methods
RCT_EXTERN_METHOD(setupDeviceSecurity : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(unlockWithDeviceSecurity : (NSString *_Nullable)reason resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(isPINAutoGenerated : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

// Authorization Request Storage Methods
RCT_EXTERN_METHOD(getAuthorizationRequest : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(setAuthorizationRequest : (NSDictionary *)data resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(deleteAuthorizationRequest : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

// Android Global Flags Storage Methods (no-op stubs on iOS; platform branching in TypeScript)
RCT_EXTERN_METHOD(getAndroidGlobalFlags : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(setAndroidGlobalFlags : (NSDictionary *)flags resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

// Account Flags Storage Methods
RCT_EXTERN_METHOD(getAccountFlags : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(setAccountFlags : (NSDictionary *)flags resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(deleteAccountFlags : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

// Evidence Storage Methods
RCT_EXTERN_METHOD(getEvidence : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(setEvidence : (NSArray *)evidence resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(deleteEvidence : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(saveEvidencePhoto : (NSString *)base64Data filename : (NSString *)
                      filename resolve : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

// Credential Storage Methods
RCT_EXTERN_METHOD(getCredential : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(setCredential : (NSDictionary *)credentialData resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(deleteCredential : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(hasCredential : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getSavedServices : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(setSavedServices : (NSArray *)services resolve : (RCTPromiseResolveBlock)
                      resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(deleteSavedServices : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(isThirdPartyKeyboardActive : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(openKeyboardSelector : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(moveAppToBackground : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(isBluetoothAudioConnected : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)
@end
