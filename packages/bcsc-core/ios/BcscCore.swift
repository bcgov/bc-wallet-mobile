import AVFoundation
import CryptoKit
import Foundation
import LocalAuthentication
import React

enum DeviceInfoKeys {
  static let systemName = "system_name"
  static let deviceName = "device_name"
  static let deviceID = "device_id"
  static let deviceModel = "device_model"
  static let systemVersion = "system_version"
  static let deviceToken = "device_token"
  static let fcmDeviceToken = "fcm_device_token"
  static let appVersion = "mobile_id_version"
  static let appBuild = "mobile_id_build"
  static let appSetID = "app_set_id"
  static let appSecurityOption = "app_security_option"
  static let hasOtherAccounts = "has_other_accounts"
}

@objcMembers
@objc(BcscCore)
class BcscCore: NSObject {
  let logger = AppLogger(
    subsystem: Bundle.main.bundleIdentifier ?? "ca.bc.gov.id.servicescard", category: "BcscCore"
  )
  static let generalizedOsName = "iOS"
  static let provider = "https://idsit.gov.bc.ca/device/"
  static let clientName = "BC Services Wallet"
  /// JWS compact serialization: header.payload.signature
  static let jwsCompactSegmentCount = 3

  static func requiresMainQueueSetup() -> Bool {
    return false
  }

  // MARK: - Private Helper Methods

  /**
   * Gets the device ID synchronously for use in JWT claims.
   * Uses the same method as the async getDeviceId but returns directly.
   */
  private func getDeviceIdSync() -> String {
    let deviceId = UIDevice.current.identifierForVendor?.uuidString ?? ""
    if deviceId.isEmpty {
      return UUID().uuidString
    }
    return deviceId
  }

  /**
   * Returns the current account synchronously.
   * Eliminates repeated StorageService().readData(file: .accountMetadata, ...) boilerplate.
   */
  private func getAccountSync() -> Account? {
    let storage = StorageService()
    return storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )
  }

  /**
   * Reads a named file from the current account's directory using StorageService.
   * Analogous to Android's readFirstAccountEncryptedFile — reduces per-function boilerplate
   * for reading account-scoped NSCoding-archived data.
   *
   * @param file The AccountFiles case identifying which file to read
   * @returns The decoded object, or nil if no account is found or the read fails
   */
  private func readFirstAccountFile<T: NSObject & NSCoding & NSSecureCoding>(
    _ file: AccountFiles
  ) -> T? {
    let storage = StorageService()
    guard storage.currentAccountID != nil else {
      logger.log("readFirstAccountFile: no account found, cannot read \(file.rawValue)")
      return nil
    }
    return storage.readData(
      file: file,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )
  }

  /**
   * Creates a signed JWT client assertion for OAuth requests
   * @param audience The audience for the JWT (typically issuer or clientID)
   * @param issuer The issuer for the JWT iss claim
   * @param subject The subject for the JWT sub claim
   * @param additionalClaims Optional additional claims to include in the JWT
   * @param reject The reject callback for error handling
   * @returns The signed JWT string, or nil if an error occurred
   */
  private func createClientAssertionJWT(
    audience: String, issuer: String, subject: String, additionalClaims: [String: Any] = [:],
    reject: @escaping RCTPromiseRejectBlock
  ) -> String? {
    let clientAssertionJwtExpirationSeconds = 3600 // 1 hour

    // Make JWT Claim Set
    guard let uuid = UIDevice.current.identifierForVendor?.uuidString else {
      reject("E_UUID_NOT_FOUND", "UUID not found for the device.", nil)
      return nil
    }

    let builder = JWTClaimsSet.builder()
    let seconds = Int(Date().timeIntervalSince1970)
    let expireSeconds = Int(
      Date().addingTimeInterval(TimeInterval(clientAssertionJwtExpirationSeconds))
        .timeIntervalSince1970
    )

    // Add standard claims
    builder
      .claim(name: "aud", value: audience)
      .claim(name: "iss", value: issuer)
      .claim(name: "sub", value: subject)
      .claim(name: "iat", value: seconds)
      .claim(name: "jti", value: uuid)
      .claim(name: "exp", value: expireSeconds)

    // Add any additional claims
    for (key, value) in additionalClaims {
      builder.claim(name: key, value: value)
    }

    let payload = builder.build()

    guard let serializedJWT = signJWT(payload: payload, method: "createClientAssertionJWT", reject: reject) else {
      return nil // Error already handled by signJWT
    }

    return serializedJWT
  }

  /**
   * Builds an NSError whose userInfo carries keychain diagnostics across the RN bridge.
   * React Native serializes the NSError's userInfo onto the rejected JS error, so problem
   * reports can show which lookup failed and what the keychain contained at the time.
   *
   */
  private func keychainDiagnosticsError(
    site: String, underlying: Error, keys: [PrivateKeyInfo]
  ) -> NSError {
    var userInfo = SigningDiagnostics.errorDiagnostics(underlying)
    userInfo["site"] = site
    // domain:code only: localizedDescription can contain paths. This reaches remote logs and problem reports
    userInfo["detail"] = "\((underlying as NSError).domain):\((underlying as NSError).code)"
    userInfo["keyCount"] = keys.count
    userInfo["keyCreated"] = SigningDiagnostics.keyCreatedDates(keys)
    return NSError(domain: "BcscCore", code: 0, userInfo: userInfo)
  }

  /// Rejects with diagnostics in userInfo, which JS sees as `error.userInfo` and adds to problem reports.
  /// Use the same `site` as Android and a fixed `message`; see `DiagnosticRejection` for what is safe to send.
  private func rejectWithDiagnostics(_ reject: RCTPromiseRejectBlock, _ rejection: DiagnosticRejection) {
    logger.error("\(rejection.site): \(rejection.code) \(rejection.message)")
    reject(rejection.code, rejection.message, rejection.nsError)
  }

  /**
   * Compact key inventory for reject MESSAGE strings. Problem reports now also carry a rejection's
   * structured userInfo (AppError.summarizeCause), so new diagnostics belong in `rejectWithDiagnostics`
   * instead. Note this summary includes the newest key's tag, which is an identifier.
   */
  private func keyInventorySummary(_ keys: [PrivateKeyInfo]) -> String {
    guard let newest = keys.sorted(by: { $0.created > $1.created }).first else {
      return "[keys=0]"
    }
    return "[keys=\(keys.count), newest=\(newest.tag)]"
  }

  /// Human-readable message for a thrown error. `JOSEException` is a bare `struct`
  /// (not `LocalizedError`), so `localizedDescription` would hide its real text
  /// ("Decryption failed", "Unsupported JWE algorithm […]", "Expected … 5 parts […]").
  /// Reach into it explicitly; fall back to `localizedDescription` for everything else
  /// (e.g. `KeychainError`, which IS `LocalizedError`).
  private func errorMessage(_ error: Error) -> String {
    if let jose = error as? JOSEException {
      return jose.description
    }
    return error.localizedDescription
  }

  /// Safe base64url→`Data` for diagnostics: returns `nil` on malformed input instead of
  /// force-unwrapping like `Base64URL.decode` (`Data(base64Encoded:)!`), which would crash
  /// on a corrupt header — the exact case this diagnostic exists to report.
  private func base64URLDecodeSafely(_ segment: String) -> Data? {
    var base64 = segment.replacingOccurrences(of: "-", with: "+")
      .replacingOccurrences(of: "_", with: "/")
    let remainder = base64.count % 4
    if remainder > 0 {
      base64 += String(repeating: "=", count: 4 - remainder)
    }
    return Data(base64Encoded: base64)
  }

  /// Best-effort read of the *incoming* JWE protected header for diagnostics and decrypt-key
  /// selection. Reads the real `kid` straight off the wire — NOT `JWEHeader.kid`, which the
  /// parser overwrites with the server's own public-key id. Unreadable fields come back as "?".
  private func incomingJWEHeader(_ jweString: String) -> (alg: String, enc: String, kid: String, parts: Int) {
    let parts = jweString.components(separatedBy: ".")
    guard parts.count == 5, let headerSegment = parts.first,
          let headerData = base64URLDecodeSafely(headerSegment),
          let obj = (try? JSONSerialization.jsonObject(with: headerData)) as? [String: Any]
    else {
      return ("?", "?", "?", parts.count)
    }
    return (
      (obj["alg"] as? String) ?? "?",
      (obj["enc"] as? String) ?? "?",
      (obj["kid"] as? String) ?? "",
      parts.count
    )
  }

  /// Compact decrypt diagnostics for reject MESSAGE strings (problem reports now also carry
  /// userInfo, via AppError.summarizeCause; see `rejectWithDiagnostics`). Carries the key
  /// inventory plus the incoming JWE header and whether its kid matches any local key —
  /// the essentials for telling "no key" / "wrong key" / "unsupported alg" / "corrupt"
  /// apart from a field report alone.
  ///
  /// Non-throwing by construction: `decodePayload` builds this up front on every call
  /// (success path included), so it must never break decoding. It leans only on crash-safe
  /// helpers (`incomingJWEHeader`, `base64URLDecodeSafely`) and never force-unwraps — keep
  /// it that way. (The Android twin can throw, so there the whole body is guarded.)
  private func decodeDiagnosticsSummary(keys: [PrivateKeyInfo], jweString: String) -> String {
    let header = incomingJWEHeader(jweString)
    let newest = keys.sorted(by: { $0.created > $1.created }).first?.tag ?? "none"
    let kidMatchesLocal = !header.kid.isEmpty && keys.contains { $0.tag == header.kid }
    let jweKid = header.kid.isEmpty ? "none" : header.kid
    return "[keys=\(keys.count), newest=\(newest), jweParts=\(header.parts), jweAlg=\(header.alg), jweEnc=\(header.enc), jweKid=\(jweKid), kidMatchesLocal=\(kidMatchesLocal)]"
  }

  /// Signs `payload` with the newest key. `method` names the JS-facing caller so reports can tell quick login,
  /// pairing and the other signers apart: rejections use the site `method.stage` (list_keys, select_key,
  /// get_key, sign). The stages live in `JWTSigning` so they can be unit tested.
  private func signJWT(
    payload: JWTClaimsSet, method: String, reject: @escaping RCTPromiseRejectBlock
  ) -> String? {
    signOrReject(method: method, reject: reject) { try $0.sign(payload: payload, method: method) }
  }

  /// Runs `sign` with the newest key, rejecting with the failing stage's site. Returns nil once rejected.
  private func signOrReject(
    method: String, reject: @escaping RCTPromiseRejectBlock, sign: (JWTSigning) throws -> String
  ) -> String? {
    do {
      return try sign(JWTSigning(keyPairManager: KeyPairManager()))
    } catch let rejection as DiagnosticRejection {
      rejectWithDiagnostics(reject, rejection)
    } catch {
      // JWTSigning only throws DiagnosticRejection; kept so a future change still rejects.
      rejectWithDiagnostics(reject, DiagnosticRejection(
        code: "E_JWT_SIGN_FAILED", message: "Failed to sign or serialize the JWT.",
        site: "\(method).sign", error: error, diagnostics: SigningDiagnostics.errorDiagnostics(error)
      ))
    }
    return nil
  }

  /// Deletes every Keychain item belonging to this app (all Sec item classes). Used by the
  /// factory reset flow to ensure no stale tokens/keys/PIN secrets survive an app reinstall
  func clearAllKeychainData(
    _ resolve: @escaping RCTPromiseResolveBlock, reject _: @escaping RCTPromiseRejectBlock
  ) {
    KeychainClearingService().clearAll()
    logger.log("Keychain cleared for this app.")
    resolve(nil)
  }

  // MARK: - Public Methods

  func getAllKeys(
    _ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock
  ) {
    let keyPairManager = KeyPairManager()
    do {
      let keys = try keyPairManager.findAllPrivateKeys()

      let result = keys.map { keyInfo -> [String: Any] in
        [
          "keyType": keyInfo.keyType.name,
          "keySize": keyInfo.keySize,
          "id": keyInfo.tag,
          "created": keyInfo.created.timeIntervalSince1970,
        ]
      }

      resolve(result)
    } catch {
      reject("E_KEYSTORE_ERROR", "Error accessing keychain: \(error.localizedDescription)", error)
    }
  }

  /**
   * Enumerate every local private key together with its public RSA components (modulus/
   * exponent), for the JS-side key-recovery flow (issue #4166) to match local keys against
   * the server's jwks by modulus BYTES — never by kid, which can drift across migrations.
   *
   * Encoding matches the live DCR path exactly: `RSAUtil.secKeyRefToData` +
   * `splitIntoComponents`, then `Data.base64EncodedString()` — standard base64 WITH the DER
   * leading 0x00 sign byte retained when present. JS-side comparison must therefore be
   * decode-tolerant (see jwk-modulus.ts) rather than a raw string compare.
   *
   * Skips (and logs) any alias whose key pair or RSA components can't be read, rather than
   * rejecting the whole call — a single unreadable/foreign alias shouldn't block recovery
   * from seeing every OTHER key.
   */
  func getAllKeysWithPublicInfo(
    _ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock
  ) {
    let keyPairManager = KeyPairManager()
    do {
      let keys = try keyPairManager.findAllPrivateKeys()

      var result: [[String: Any]] = []
      for keyInfo in keys {
        do {
          let keyPair = try keyPairManager.getKeyPair(with: keyInfo.tag)
          guard let keyData = RSAUtil.secKeyRefToData(inputKey: keyPair.public),
                let (modulus, exponent) = RSAUtil.splitIntoComponents(keyData: keyData)
          else {
            logger.warning(
              "getAllKeysWithPublicInfo: could not extract RSA components for alias '\(keyInfo.tag)'; skipping"
            )
            continue
          }
          result.append([
            "id": keyInfo.tag,
            "created": keyInfo.created.timeIntervalSince1970,
            "n": modulus.base64EncodedString(),
            "e": exponent.base64EncodedString(),
          ])
        } catch {
          logger.warning(
            "getAllKeysWithPublicInfo: failed to read key pair for alias '\(keyInfo.tag)': \(error.localizedDescription); skipping"
          )
        }
      }

      resolve(result)
    } catch {
      reject("E_KEYSTORE_ERROR", "Error accessing keychain: \(error.localizedDescription)", error)
    }
  }

  /**
   * Mark a keychain alias as the active (newest) signing key.
   *
   * iOS picks the active key by `kSecAttrCreationDate` (newest-first), which is
   * read-only at the keychain level. The recovery flow's contract is that
   * setActiveKeyAlias is followed immediately by deleteKey() on every other
   * alias — once the unmatched aliases are pruned, the matched alias becomes
   * de-facto active by elimination. This method therefore only verifies the
   * alias actually exists; the prune step does the heavy lifting.
   */
  @objc(setActiveKeyAlias:resolve:reject:)
  func setActiveKeyAlias(
    _ alias: String,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let keyPairManager = KeyPairManager()
    do {
      let keys = try keyPairManager.findAllPrivateKeys()
      guard keys.contains(where: { $0.tag == alias }) else {
        reject("E_KEY_NOT_FOUND", "Alias '\(alias)' is not present in the keychain", nil)
        return
      }
      resolve(nil)
    } catch {
      reject("E_KEYSTORE_ERROR", "Error marking active alias: \(error.localizedDescription)", error)
    }
  }

  /**
   * Permanently delete a keychain alias. Used by the 401 key-recovery flow to
   * prune local keys the server does not recognise.
   *
   * Defence-in-depth: refuses to delete the alias if doing so would leave the
   * keychain with zero private keys, which would brick signing entirely. The
   * JS recovery layer is authoritative for never deleting the matched/active
   * alias — we deliberately do NOT guard "active" here, because on iOS
   * kSecAttrCreationDate is read-only and the matched alias only becomes
   * keychain-newest after the unmatched newer alias is pruned (see
   * setActiveKeyAlias). Guarding by "newest" would block the recovery path.
   */
  @objc(deleteKey:resolve:reject:)
  func deleteKey(
    _ alias: String,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let keyPairManager = KeyPairManager()
    // Best-effort: an enumeration failure must not block deletion (idempotency) — treat it as
    // "unknown remaining count" (-1) rather than tripping the last-key guard on a false [].
    // Mirrors Android's getAllBcscKeyPairInfos() sentinel in BcscCoreModule.kt's deleteKey.
    let remainingCount = (try? keyPairManager.findAllPrivateKeys().filter { $0.tag != alias }.count) ?? -1
    if remainingCount == 0 {
      reject(
        "E_KEY_DELETE_REFUSED_LAST",
        "Refusing to delete '\(alias)': would leave the keychain with no private keys",
        nil
      )
      return
    }
    let deleted = keyPairManager.deleteKey(withLabel: alias)
    if deleted {
      resolve(nil)
    } else {
      reject("E_KEYSTORE_ERROR", "Failed to delete key '\(alias)' from keychain", nil)
    }
  }

  /// Generates a new signing keypair; activation is implicit on generation — see the JS wrapper's warning.
  @objc(createNewKeyPair:reject:)
  func createNewKeyPair(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let keyPairManager = KeyPairManager()
    let newKeyId: String
    do {
      newKeyId = try generateKeyPair()
    } catch let KeychainError.keychainUnavailable(status) {
      reject(
        "E_120_KEYCHAIN_UNAVAILABLE_ERROR",
        "Keychain temporarily unavailable while generating new key pair (OSStatus \(status))",
        KeychainError.keychainUnavailable(status)
      )
      return
    } catch {
      reject(
        "E_120_KEYCHAIN_KEY_GENERATION_ERROR",
        "Failed to generate new key pair: \(error.localizedDescription)",
        error
      )
      return
    }

    do {
      let keyPair = try keyPairManager.getKeyPair(with: newKeyId)
      guard let keyData = RSAUtil.secKeyRefToData(inputKey: keyPair.public),
            let (modulus, exponent) = RSAUtil.splitIntoComponents(keyData: keyData)
      else {
        cleanUpUnregisteredKeyAfterGenerationFailure(
          newKeyId,
          keyPairManager: keyPairManager,
          context: "RSA component extraction failure"
        )
        // Reuse E_KEY_EXPORT_FAILED (same as getKeyPair's export failure) rather than
        // E_120_KEYCHAIN_KEY_DOESNT_EXIST_ERROR — the key exists, this is an export failure,
        // and that other code maps to KEYCHAIN_KEY_NOT_FOUND, which would misroute JS recovery.
        reject(
          "E_KEY_EXPORT_FAILED",
          "Generated new key '\(redactedAlias(newKeyId))' but could not extract its RSA components",
          nil
        )
        return
      }
      let keys = try? keyPairManager.findAllPrivateKeys()
      let created = keys?.first(where: { $0.tag == newKeyId })?.created.timeIntervalSince1970
        ?? Date().timeIntervalSince1970
      resolve([
        "id": newKeyId,
        "created": created,
        "n": modulus.base64EncodedString(),
        "e": exponent.base64EncodedString(),
      ])
    } catch let KeychainError.keychainUnavailable(status) {
      cleanUpUnregisteredKeyAfterGenerationFailure(
        newKeyId,
        keyPairManager: keyPairManager,
        context: "keychain-unavailable retrieval failure"
      )
      reject(
        "E_120_KEYCHAIN_UNAVAILABLE_ERROR",
        "Keychain temporarily unavailable while retrieving newly generated key '\(redactedAlias(newKeyId))' (OSStatus \(status))",
        KeychainError.keychainUnavailable(status)
      )
    } catch {
      cleanUpUnregisteredKeyAfterGenerationFailure(
        newKeyId,
        keyPairManager: keyPairManager,
        context: "retrieval failure"
      )
      reject(
        "E_120_KEYCHAIN_KEY_DOESNT_EXIST_ERROR",
        "Failed to retrieve newly generated key pair '\(redactedAlias(newKeyId))': \(error.localizedDescription)",
        error
      )
    }
  }

  /**
   * A key activates the instant `generateKeyPair()` returns, before JS gets its alias — so a
   * failure after that point must delete it here or strand signing on an unregistered key
   * (#4166/2111). Best-effort only: a cleanup failure is logged but never masks the caller's error.
   */
  private func cleanUpUnregisteredKeyAfterGenerationFailure(
    _ alias: String, keyPairManager: KeyPairManager, context: String
  ) {
    if !keyPairManager.deleteKey(withLabel: alias) {
      logger
        .warning(
          "createNewKeyPair: best-effort cleanup failed to delete unregistered key '\(redactedAlias(alias))' after \(context)"
        )
    }
  }

  /// Truncates the alias (`<provider><UUID>/N`) to avoid leaking the embedded per-device UUID
  /// in logs and reject() messages, while keeping enough to correlate a device's own entries.
  private func redactedAlias(_ alias: String) -> String {
    alias.count <= 8 ? alias : "…" + String(alias.suffix(8))
  }

  func getKeyPair(
    _ label: String, resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let keyPairManager = KeyPairManager()
    do {
      let keyPair = try keyPairManager.getKeyPair(with: label)
      var error: Unmanaged<CFError>?

      guard let publicKeyData = SecKeyCopyExternalRepresentation(keyPair.public, &error) as Data?
      else {
        // Handle error, maybe reject the promise
        let nsError = error!.takeRetainedValue() as Error
        reject(
          "E_KEY_EXPORT_FAILED", "Failed to export public key: \(nsError.localizedDescription)", nsError
        )

        return
      }

      guard let privateKeyData = SecKeyCopyExternalRepresentation(keyPair.private, &error) as Data?
      else {
        // Handle error, maybe reject the promise
        let nsError = error!.takeRetainedValue() as Error
        reject(
          "E_KEY_EXPORT_FAILED", "Failed to export private key: \(nsError.localizedDescription)", nsError
        )

        return
      }

      let result: [String: Any] = [
        "publicKey": publicKeyData.base64EncodedString(),
        "privateKey": privateKeyData.base64EncodedString(),
        "id": label,
      ]

      resolve(result)
    } catch KeychainError.keyNotExists {
      reject("E_KEY_NOT_FOUND", "Key pair with label '\(label)' not found.", nil)
    } catch {
      reject("E_KEY_ERROR", "An unexpected error occurred: \(error.localizedDescription)", error)
    }
  }

  private func generateKeyPair() throws -> String {
    let keyPairManager = KeyPairManager()
    let keys = try keyPairManager.findAllPrivateKeys()
    let initialKeyId = "\(BcscCore.provider)\(UUID().uuidString)/1"

    if let latestKeyInfo = keys.sorted(by: { $0.created > $1.created }).first {
      let existingTag = latestKeyInfo.tag
      var components = existingTag.split(separator: "/").map(String.init)

      // Check if the tag has at least one component (the numeric suffix)
      // and if that last component can be parsed as an Int.
      if let lastNumericString = components.last, var numericSuffix = Int(lastNumericString) {
        numericSuffix += 1
        components.removeLast() // Remove the old numeric suffix string
        let baseId = components.joined(separator: "/") // Reconstruct the base part of the ID
        let newKeyId = "\(baseId)/\(numericSuffix)"

        logger.log(
          "generateKeyPair - Latest key found: \(existingTag). Attempting to generate new incremented key with ID: \(newKeyId)"
        )
        _ = try keyPairManager.generateKeyPair(withLabel: newKeyId)
        logger.log(
          "generateKeyPair - Successfully generated new incremented key with ID: \(newKeyId)"
        )
        return newKeyId
      } else {
        // Parsing the existing tag failed (e.g., not in expected format or last part not a number).
        // Fallback: generate a completely new key using a fresh initial ID pattern.
        logger.warning(
          "generateKeyPair - Could not parse or increment existing key tag: \(existingTag). Attempting to generate a new key with a fresh initial ID pattern."
        )
        let freshGeneratedKeyId = "\(BcscCore.provider)\(UUID().uuidString)/1"
        logger.log(
          "generateKeyPair - Attempting to generate a new key with ID: \(freshGeneratedKeyId) due to parsing failure of existing key."
        )
        _ = try keyPairManager.generateKeyPair(withLabel: freshGeneratedKeyId)
        logger.log(
          "generateKeyPair - Successfully generated new key with ID: \(freshGeneratedKeyId) after parsing failure."
        )
        return freshGeneratedKeyId
      }
    } else {
      // No keys found, attempt to generate a new one
      logger.log(
        "generateKeyPair - No keys found. Attempting to generate a new key with ID: \(initialKeyId)"
      )
      _ = try keyPairManager.generateKeyPair(withLabel: initialKeyId)
      logger.log(
        "generateKeyPair - Successfully generated new key with ID: \(initialKeyId)"
      )
      return initialKeyId
    }
  }

  func getToken(
    _ tokenTypeNumber: NSNumber, resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) { // Changed parameter to NSNumber
    let tokenTypeAsInt = tokenTypeNumber.intValue
    let tokenStorageService = KeychainTokenStorageService()
    let storage = StorageService()
    let account: Account? = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )

    guard let currentAccount = account else {
      reject("E_ACCOUNT_NOT_FOUND", "Account or clientID not found.", nil)
      return
    }

    guard let tokenType = TokenType(rawValue: tokenTypeAsInt) else {
      reject("E_INVALID_TOKEN_TYPE", "Invalid token type number: \(tokenTypeAsInt)", nil)
      return
    }

    let id = "\(currentAccount.clientID)/tokens/\(tokenType.rawValue)/1"
    logger.log("getToken: querying type=\(tokenType.rawValue) id=\(id)")

    var diagnostic: String?
    if let token = tokenStorageService.get(id: id, diagnostic: &diagnostic) {
      logger.log("getToken: found type=\(tokenType.rawValue) expiry=\(token.expiry?.description ?? "none")")
      var tokenDict: [String: Any?] = [
        "id": token.id,
        "type": token.type.rawValue,
        "token": token.token,
        "created": token.created.timeIntervalSince1970,
      ]

      if let expiry = token.expiry {
        tokenDict["expiry"] = expiry.timeIntervalSince1970
      } else {
        tokenDict["expiry"] = nil
      }

      resolve(tokenDict)
    } else {
      logger.log("getToken: NOT found type=\(tokenType.rawValue) id=\(id) diagnostic=\(diagnostic ?? "none")")
      // Resolving a small object so we can capture more error data from token calls
      resolve(["diagnostic": diagnostic as Any])
    }
  }

  /// Saves a token to secure keychain storage.
  ///
  /// - Parameters:
  ///   - tokenTypeNumber: The token type (0=Access, 1=Refresh, 2=Registration)
  ///   - tokenString: The token string to store
  ///   - expiry: Optional expiry timestamp in seconds since epoch
  ///   - resolve: Returns true if saved successfully
  ///   - reject: Returns error on failure
  func setToken(
    _ tokenTypeNumber: NSNumber, tokenString: String, expiry: NSNumber,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let tokenTypeAsInt = tokenTypeNumber.intValue
    let tokenStorageService = KeychainTokenStorageService()
    let storage = StorageService()
    let account: Account? = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )

    guard let currentAccount = account else {
      reject("E_ACCOUNT_NOT_FOUND", "Account or clientID not found.", nil)
      return
    }

    guard let tokenType = TokenType(rawValue: tokenTypeAsInt) else {
      reject("E_INVALID_TOKEN_TYPE", "Invalid token type number: \(tokenTypeAsInt)", nil)
      return
    }

    let tokenId = "\(currentAccount.clientID)/tokens/\(tokenType.rawValue)/1"

    // Create expiry date if provided (negative value means no expiry)
    var expiryDate: Date? = nil
    let expiryValue = expiry.doubleValue
    if expiryValue > 0 {
      expiryDate = Date(timeIntervalSince1970: expiryValue)
    }

    let token = Token(
      id: tokenId,
      type: tokenType,
      token: tokenString,
      created: Date(),
      expiry: expiryDate
    )

    let result = tokenStorageService.save(token: token)

    if result.succeeded {
      logger.log("setToken: Successfully saved token of type \(tokenType) with id: \(tokenId)")
      resolve(true)
    } else {
      logger.error("setToken: Failed to save token of type \(tokenType) with id: \(tokenId) \(result.detail)")
      // userInfo reaches JS as error.userInfo and is forwarded to remote logging by
      // AppError.summarizeCause, which is the only way the OSStatus leaves the device (#4645).
      let error = NSError(
        domain: "BcscCore.TokenService",
        code: Int(result.status),
        userInfo: [
          NSLocalizedDescriptionKey: "Failed to save token to keychain",
          "osStatus": Int(result.status),
          "detail": result.detail,
          "tokenType": "\(tokenType)",
          "isProtectedDataAvailable": result.isProtectedDataAvailable,
        ]
      )
      reject("E_TOKEN_SAVE_FAILED", "Failed to save token to keychain", error)
    }
  }

  /// Deletes a token from secure keychain storage.
  ///
  /// - Parameters:
  ///   - tokenTypeNumber: The token type (0=Access, 1=Refresh, 2=Registration)
  ///   - resolve: Returns true if deleted successfully
  ///   - reject: Returns error on failure
  func deleteToken(
    _ tokenTypeNumber: NSNumber,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let tokenTypeAsInt = tokenTypeNumber.intValue
    let tokenStorageService = KeychainTokenStorageService()
    let storage = StorageService()
    let account: Account? = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )

    guard let currentAccount = account else {
      // No account means no tokens to delete — treat as success (idempotent)
      resolve(true)
      return
    }

    guard let tokenType = TokenType(rawValue: tokenTypeAsInt) else {
      reject("E_INVALID_TOKEN_TYPE", "Invalid token type number: \(tokenTypeAsInt)", nil)
      return
    }

    let tokenId = "\(currentAccount.clientID)/tokens/\(tokenType.rawValue)/1"

    let success = tokenStorageService.delete(id: tokenId)

    if success {
      logger.log("deleteToken: Successfully deleted token of type \(tokenType)")
      resolve(true)
    } else {
      // Token might not exist, which is okay
      logger.log("deleteToken: Token of type \(tokenType) not found or already deleted")
      resolve(true)
    }
  }

  /// Creates a JWT for evidence request using device code and client ID.
  ///
  /// - Parameters:
  ///   - deviceCode: The device code to include in the JWT.
  ///   - clientID: The client ID to include in the JWT.
  /// - Resolves: The hashed string in hexadecimal format.
  /// - Rejects: An error if the input is not valid base64 or if hashing fails.
  func createPreVerificationJWT(
    _ deviceCode: String, clientID: String, resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let builder = JWTClaimsSet.builder()
    builder.claim(name: "device_code", value: deviceCode)
      .claim(name: "client_id", value: clientID)

    let payload = builder.build()
    guard let serializedJWT = signJWT(payload: payload, method: "createPreVerificationJWT", reject: reject) else {
      return // Error already handled by signJWT; a second reject is an illegal callback invocation
    }
    resolve(serializedJWT)
  }

  /// Creates a JWT for evidence request using device code and client ID.
  ///
  /// - Parameters:
  ///   - claims: The raw claims as a dictionary
  /// - Resolves: The hashed string in hexadecimal format.
  /// - Rejects: An error if the input is not valid base64 or if hashing fails.
  func createSignedJWT(
    _ claims: NSDictionary,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let builder = JWTClaimsSet.builder()

    // Add any additional claims
    for (key, value) in claims {
      logger.log("\(key), \(value)")
      builder.claim(name: key as! String, value: value)
    }

    let payload = builder.build()

    guard let serializedJWT = signJWT(payload: payload, method: "createSignedJWT", reject: reject) else {
      return // Error already handled by signJWT
    }

    resolve(serializedJWT)
  }

  /// Sets the issuer URL in persistent storage.
  /// - Parameters:
  ///   - issuer: The issuer URL as a string.
  ///   - resolve: Called with true if the issuer was saved successfully.
  ///   - reject: Called with an error if saving fails.
  func setIssuer(
    _ issuer: NSString,
    resolve: @escaping RCTPromiseResolveBlock,
    reject _: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()

    let saved = storage.saveIssuerToFile(issuer: issuer as String)

    resolve(saved)
  }

  /// Gets the issuer URL from persistent storage.
  /// - Parameters:
  ///   - resolve: Called with the issuer URL string if found, otherwise nil.
  ///   - reject: Called with an error if reading fails.
  func getIssuer(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()
    let issuer = storage.issuer

    // If issuer equals production issuer (the default fallback), check if file exists
    if issuer == storage.productionIssuer {
      let pathDirectory = defaultSearchPathDirectory

      do {
        let rootDirectoryURL = try FileManager.default.url(
          for: pathDirectory,
          in: .userDomainMask,
          appropriateFor: nil,
          create: false
        )

        let issuerFileURL =
          rootDirectoryURL
            .appendingPathComponent("\(storage.currentBundleID)/data")
            .appendingPathComponent(issuerURLComponent)

        // If file doesn't exist, return nil to indicate no issuer has been set
        if !FileManager.default.fileExists(atPath: issuerFileURL.path) {
          resolve(nil)
          return
        }
      } catch {
        reject("E_STORAGE_ERROR", "Failed to check issuer file: \(error.localizedDescription)", error as NSError)
        return
      }
    }

    resolve(issuer)
  }

  /// Creates the account, or updates its issuer, security method and nickname.
  ///
  /// Never changes the client ID: a new account has none and an existing account keeps the one it has.
  /// Only `setRegistration` and `clearRegistration` change it.
  func setAccount(
    _ account: NSDictionary, resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    logger.log("setAccount called with account: \(account)")
    let storage = StorageService()

    // Extract required fields from the dictionary
    // `as? String ?? ""` rather than `as!` — a force-cast inside the guard's own condition traps
    // the process when JS omits securityMethod, instead of rejecting as this guard intends.
    guard let issuer = account["issuer"] as? String,
          let securityMethod = AccountSecurityMethod(
            rawValue: account["securityMethod"] as? String ?? ""
          )
    else {
      reject(
        "E_INVALID_ACCOUNT_DATA",
        "Account must have 'issuer' and 'securityMethod' fields", nil
      )
      return
    }

    // Check if an account already exists
    let existingAccount: Account? = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )

    let accountToSave: Account
    let accountID: String

    if let existing = existingAccount {
      // Update existing account - preserve the ID and the client ID, update the other fields
      logger.log("setAccount - Updating existing account with ID: \(existing.id)")
      accountID = existing.id
      accountToSave = existing

      // Update fields
      accountToSave.issuer = issuer
      accountToSave.securityMethod = securityMethod
      if let displayName = account["displayName"] as? String {
        accountToSave.displayName = displayName
      }
      if let didPostNicknameToServer = account["didPostNicknameToServer"] as? Bool {
        accountToSave.didPostNicknameToServer = didPostNicknameToServer
      }

      if let nickname = account["nickname"] as? String {
        accountToSave.nickname = nickname
      }
    } else {
      // Create new account with new ID. It has no registration yet, so no client ID.
      logger.log("setAccount - Creating new account")
      accountID = UUID().uuidString
      accountToSave = Account(
        id: accountID, clientID: "", issuer: issuer, securityMethod: securityMethod
      )

      if let displayName = account["displayName"] as? String {
        accountToSave.displayName = displayName
      }

      if let didPostNicknameToServer = account["didPostNicknameToServer"] as? Bool {
        accountToSave.didPostNicknameToServer = didPostNicknameToServer
      }

      if let nickname = account["nickname"] as? String {
        accountToSave.nickname = nickname
      }

      // Ensure account structure exists before writing
      do {
        try storage.updateAccountListEntry(accountID: accountID)
        logger.log("setAccount - Account list entry updated for ID: \(accountID)")
      } catch {
        reject(
          "E_UPDATE_ACCOUNT_LIST_ENTRY_FAILED",
          "Failed to update account list entry: \(error.localizedDescription)", error
        )
        return
      }
    }

    // Create a fresh storage instance to ensure currentAccountID is read from the updated file
    let writeStorage = StorageService()

    // Verify currentAccountID is now set (for new accounts) or still valid (for updates)
    guard let verifiedAccountID = writeStorage.currentAccountID else {
      reject("E_ACCOUNT_ID_NOT_SET", "Failed to set current account ID in storage", nil)
      return
    }

    logger.log("setAccount - Verified current account ID: \(verifiedAccountID)")

    let success = writeStorage.writeData(
      data: accountToSave,
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )

    if success {
      logger.log("setAccount - Account successfully stored with ID: \(accountID)")
      resolve(nil)
    } else {
      reject("E_ACCOUNT_STORAGE_FAILED", "Failed to store account data", nil)
    }
  }

  /// Saves the device registration in one call: the client ID and issuer on the account record, and the
  /// registration access token in the keychain. See `RegistrationStore` for the write order and rollback.
  ///
  /// - Parameters:
  ///   - clientID: The client ID the server issued. Never empty.
  ///   - issuer: The issuer the device is registered with. Never empty.
  ///   - registrationAccessToken: The token that manages the registration; nil leaves the stored token as it is.
  func setRegistration(
    _ clientID: String, issuer: String, registrationAccessToken: String?,
    resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      try RegistrationStore(accountStorage: StorageService(), tokenStorage: KeychainTokenStorageService())
        .save(clientID: clientID, issuer: issuer, registrationAccessToken: registrationAccessToken)
      resolve(nil)
    } catch let rejection as DiagnosticRejection {
      rejectWithDiagnostics(reject, rejection)
    } catch {
      // RegistrationStore only throws DiagnosticRejection; kept so a future change still rejects.
      rejectWithDiagnostics(reject, DiagnosticRejection(
        code: "E_SAVE_ACCOUNT_FAILED", message: "Failed to save the registration.",
        site: "setRegistration.save_account", error: error
      ))
    }
  }

  /// Removes the client ID and the registration access token. See `RegistrationStore`.
  func clearRegistration(
    _ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      try RegistrationStore(accountStorage: StorageService(), tokenStorage: KeychainTokenStorageService()).clear()
      resolve(nil)
    } catch let rejection as DiagnosticRejection {
      rejectWithDiagnostics(reject, rejection)
    } catch {
      // RegistrationStore only throws DiagnosticRejection; kept so a future change still rejects.
      rejectWithDiagnostics(reject, DiagnosticRejection(
        code: "E_SAVE_ACCOUNT_FAILED", message: "Failed to clear the registration.",
        site: "clearRegistration.save_account", error: error
      ))
    }
  }

  func getAccount(
    _ resolve: @escaping RCTPromiseResolveBlock, reject _: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService() // Changed from PersistentStorage
    let account: Account? = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )

    if let acc = account {
      var result: [String: Any?] = [
        "id": acc.id,
        "issuer": acc.issuer,
        "securityMethod": acc.securityMethod.rawValue,
        "displayName": acc.displayName,
        "didPostNicknameToServer": acc.didPostNicknameToServer,
        "nickname": acc.nickname,
      ]
      // An account with no registration has no client ID. It is stored as an empty string (see
      // RegistrationStore.clear) and left out here, so JS never sees a blank one.
      if !acc.clientID.isEmpty {
        result["clientID"] = acc.clientID
      }
      resolve(result)
    } else {
      resolve(nil)
    }
  }

  /// Explains why `getAccount` resolves nil. Never rejects.
  func getAccountReadStatus(
    _ resolve: @escaping RCTPromiseResolveBlock, reject _: @escaping RCTPromiseRejectBlock
  ) {
    resolve(StorageService().accountReadStatus())
  }

  /// Remove the current account and all related files.
  ///
  /// - Parameters:
  ///   - resolve: Called when the account is successfully removed (returns nil).
  ///   - reject: Called with an error if the account ID is missing/invalid or if account file removal fails.
  func removeAccount(
    _ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()
    guard let accountID = storage.currentAccountID else {
      reject(
        "E_MISSING_INVALID_ACCOUNT_ID",
        "Account ID is missing or invalid", nil
      )
      return
    }

    // Try to delete PIN from keychain before removing account files
    // We need the account data to get the issuer for the PIN secret ID
    if let account: Account = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    ) {
      let pinService = PINService()
      do {
        try pinService.deletePIN(issuer: account.issuer, accountID: account.id)
        logger.info("PIN deleted for account \(accountID)")
      } catch {
        // PIN might not exist, that's ok - continue with account removal
        logger.warning("Could not delete PIN (may not exist): \(error.localizedDescription)")
      }
    }

    let isDeleted = storage.removeAccountFiles(accountID: accountID)

    if !isDeleted {
      reject(
        "E_FAILED_TO_DELETE_ACCOUNT",
        "Failed to remove account files", nil
      )
      return
    }

    // account deleted successfully
    resolve(nil)
  }

  func getDeviceId(
    _ resolve: @escaping RCTPromiseResolveBlock, reject _: @escaping RCTPromiseRejectBlock
  ) {
    // Use the same device ID method as ias-ios
    let deviceId = UIDevice.current.identifierForVendor?.uuidString ?? ""

    if deviceId.isEmpty {
      // Fallback to a generated UUID if identifierForVendor is not available
      let fallbackId = UUID().uuidString
      logger.warning("identifierForVendor not available, using fallback UUID: \(fallbackId)")
      resolve(fallbackId)
    } else {
      logger.info("Retrieved device ID from identifierForVendor")
      resolve(deviceId)
    }
  }

  func getRefreshTokenRequestBody(
    _ issuer: String, clientID: String, refreshToken: String,
    resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock
  ) {
    // Validate all parameters are provided
    guard !issuer.isEmpty, !clientID.isEmpty, !refreshToken.isEmpty else {
      reject(
        "E_INVALID_PARAMETERS",
        "All parameters (issuer, clientID, refreshToken) are required and cannot be empty.", nil
      )
      return
    }

    let assertionType = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer"
    let grantType = "refresh_token"

    // Create the client assertion JWT using the helper function
    guard let serializedJWT = createClientAssertionJWT(
      audience: issuer, issuer: clientID, subject: clientID, reject: reject
    )
    else {
      return // Error already handled by createClientAssertionJWT
    }

    // Construct the body for the refresh token request using the provided refreshToken
    let body =
      "grant_type=\(grantType)&client_id=\(clientID)&client_assertion_type=\(assertionType)&client_assertion=\(serializedJWT)&refresh_token=\(refreshToken)"

    resolve(body)
  }

  func signPairingCode(
    _ code: String, issuer: String, clientID: String, fcmDeviceToken: String, deviceToken: String?,
    challengeSource: String,
    resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock
  ) {
    let hasOtherAccounts = false
    let accountSecurityMethod: AccountSecurityMethod? = nil

    // Use empty string if deviceToken is not provided
    let actualDeviceToken = deviceToken ?? ""

    let seconds = Int(Date().timeIntervalSince1970)
    let builder = JWTClaimsSet.builder()

    // Add standard claims
    builder
      .claim(name: "aud", value: issuer)
      .claim(name: "iss", value: clientID)
      .claim(name: "iat", value: seconds)
      .claim(name: "challenge", value: code)
      .claim(name: "challenge_source", value: challengeSource)
      .claim(name: "apns_token", value: actualDeviceToken)

    // Add device info claims using consolidated method
    addDeviceInfoClaims(to: builder, fcmDeviceToken: fcmDeviceToken, deviceToken: actualDeviceToken)

    // Add additional pairing-specific claims
    builder.claim(name: DeviceInfoKeys.hasOtherAccounts, value: hasOtherAccounts)

    if let securityMethod = accountSecurityMethod {
      builder.claim(name: DeviceInfoKeys.appSecurityOption, value: securityMethod.rawValue)
    }

    let payload = builder.build()

    if let signedJWT = signJWT(payload: payload, method: "signPairingCode", reject: reject) {
      resolve(signedJWT)
    }
  }

  func getDynamicClientRegistrationBody(
    _ fcmDeviceToken: NSString, deviceToken: NSString?, attestation: NSString?, nickname: NSString?,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let keyPairManager = KeyPairManager()
    let keys: [PrivateKeyInfo]
    do {
      keys = try keyPairManager.findAllPrivateKeys()
    } catch let KeychainError.keychainUnavailable(status) {
      // Deliberate retryable-vs-fatal split (pre-existing behavior for this function): the
      // keychain likely holds keys but can't be read right now (e.g. device locked) — surface a
      // distinct, retryable error rather than the generic keystore failure below.
      reject(
        "E_120_KEYCHAIN_UNAVAILABLE_ERROR",
        "Keychain temporarily unavailable while enumerating keys (OSStatus \(status))",
        KeychainError.keychainUnavailable(status)
      )
      return
    } catch {
      reject("E_KEYSTORE_ERROR", "Error accessing keychain: \(error.localizedDescription)", error)
      return
    }
    let hasOtherAccounts = false
    let accountSecurityMethod: AccountSecurityMethod? = nil
    let keyPair: (public: SecKey, private: SecKey)
    let keyId: String

    if let latestKeyInfo = keys.sorted(by: { $0.created > $1.created }).first {
      // Use existing latest key
      do {
        keyPair = try keyPairManager.getKeyPair(with: latestKeyInfo.tag)
        keyId = latestKeyInfo.tag
      } catch let KeychainError.keychainUnavailable(status) {
        // The key likely exists but cannot be read right now (e.g. device locked).
        // Surface a distinct, retryable error — never generate a replacement key
        // for a transient condition.
        reject(
          "E_120_KEYCHAIN_UNAVAILABLE_ERROR",
          "Keychain temporarily unavailable while retrieving key pair (OSStatus \(status)) \(keyInventorySummary(keys))",
          keychainDiagnosticsError(
            site: "retrieve_latest", underlying: KeychainError.keychainUnavailable(status), keys: keys
          )
        )
        return
      } catch {
        // The newest key is genuinely missing or unreadable (e.g. a foreign tag-only
        // item shadowing the real key). Self-heal: generate a fresh key — this DCR
        // body carries its public jwks, which replaces the server's registered key
        // set in the same call; if the request later fails, the 401 key-recovery
        // flow prunes the orphan.
        logger.warning(
          "getDynamicClientRegistrationBody - newest key '\(latestKeyInfo.tag)' unretrievable (\(error.localizedDescription)); generating a replacement key"
        )
        do {
          let newKeyId = try generateKeyPair()
          keyPair = try keyPairManager.getKeyPair(with: newKeyId)
          keyId = newKeyId
        } catch let KeychainError.keychainUnavailable(status) {
          // Keep the pre-generation inventory here: enumerating while the keychain
          // is unreadable returns an empty list, which would falsely report
          // "[keys=0]" — the snapshot from moments ago is the truthful data.
          reject(
            "E_120_KEYCHAIN_UNAVAILABLE_ERROR",
            "Keychain temporarily unavailable while generating replacement key (OSStatus \(status)) \(keyInventorySummary(keys))",
            keychainDiagnosticsError(
              site: "generate_replacement", underlying: KeychainError.keychainUnavailable(status), keys: keys
            )
          )
          return
        } catch KeychainError.keyNotExists {
          // Re-enumerate so the report shows whether the replacement key is now
          // visible in discovery — the state that matters for diagnosing this.
          // Best-effort: this runs inside a catch already rejecting the real error, so an
          // enumeration failure here must never mask it — fall back to an empty inventory.
          let postGenerationKeys = (try? keyPairManager.findAllPrivateKeys()) ?? []
          reject(
            "E_120_KEYCHAIN_KEY_DOESNT_EXIST_ERROR",
            "Replacement key was generated but could not be retrieved \(keyInventorySummary(postGenerationKeys))",
            keychainDiagnosticsError(
              site: "generate_replacement", underlying: KeychainError.keyNotExists, keys: postGenerationKeys
            )
          )
          return
        } catch {
          // Generation failures (keyGenError, keyAlreadyExists, unexpectedStatus, …)
          // are key-generation errors, not "key doesn't exist".
          // Best-effort re-enumeration (see comment above) — never mask the real rejection.
          let postGenerationKeys = (try? keyPairManager.findAllPrivateKeys()) ?? []
          reject(
            "E_120_KEYCHAIN_KEY_GENERATION_ERROR",
            "Failed to generate a replacement key: \(error.localizedDescription) \(keyInventorySummary(postGenerationKeys))",
            keychainDiagnosticsError(site: "generate_replacement", underlying: error, keys: postGenerationKeys)
          )
          return
        }
      }
    } else {
      // No keys found, generate a new one
      let newKeyId: String
      do {
        newKeyId = try generateKeyPair()
      } catch let error as KeychainError {
        switch error {
        case .keyAlreadyExists:
          reject(
            "E_120_KEYCHAIN_KEY_EXISTS_ERROR",
            "Keychain key already exists: \(error.localizedDescription) \(keyInventorySummary(keys))",
            keychainDiagnosticsError(site: "generate_new", underlying: error, keys: keys)
          )
        case .keyNotExists:
          reject(
            "E_120_KEYCHAIN_KEY_DOESNT_EXIST_ERROR",
            "Keychain key does not exist: \(error.localizedDescription) \(keyInventorySummary(keys))",
            keychainDiagnosticsError(site: "generate_new", underlying: error, keys: keys)
          )
        case .keychainUnavailable:
          reject(
            "E_120_KEYCHAIN_UNAVAILABLE_ERROR",
            "Keychain temporarily unavailable while generating key pair: \(error.localizedDescription) \(keyInventorySummary(keys))",
            keychainDiagnosticsError(site: "generate_new", underlying: error, keys: keys)
          )
        case .keyGenError, .unexpectedStatus:
          reject(
            "E_120_KEYCHAIN_KEY_GENERATION_ERROR",
            "Failed to generate key pair: \(error.localizedDescription) \(keyInventorySummary(keys))",
            keychainDiagnosticsError(site: "generate_new", underlying: error, keys: keys)
          )
        }
        return
      } catch {
        reject(
          "E_120_KEYCHAIN_KEY_GENERATION_ERROR",
          "Failed to generate or retrieve key pair for client registration: \(error.localizedDescription) \(keyInventorySummary(keys))",
          keychainDiagnosticsError(site: "generate_new", underlying: error, keys: keys)
        )
        return
      }

      do {
        keyPair = try keyPairManager.getKeyPair(with: newKeyId)
        keyId = newKeyId
      } catch let KeychainError.keychainUnavailable(status) {
        // Best-effort: this runs inside a catch already rejecting the real error, so an
        // enumeration failure here must never mask it — fall back to an empty inventory.
        let postGenerationKeys = (try? keyPairManager.findAllPrivateKeys()) ?? []
        reject(
          "E_120_KEYCHAIN_UNAVAILABLE_ERROR",
          "Keychain temporarily unavailable while retrieving newly generated key (OSStatus \(status)) \(keyInventorySummary(postGenerationKeys))",
          keychainDiagnosticsError(
            site: "retrieve_generated", underlying: KeychainError.keychainUnavailable(status),
            keys: postGenerationKeys
          )
        )
        return
      } catch {
        // Re-enumerate so the diagnostics show the post-generation keychain state,
        // i.e. whether the key we just generated is even visible to discovery.
        // Best-effort (see comment above) — never mask the real rejection.
        let postGenerationKeys = (try? keyPairManager.findAllPrivateKeys()) ?? []
        reject(
          "E_120_KEYCHAIN_KEY_DOESNT_EXIST_ERROR",
          "Failed to retrieve newly generated key pair: \(error.localizedDescription) \(keyInventorySummary(postGenerationKeys))",
          keychainDiagnosticsError(
            site: "retrieve_generated", underlying: error, keys: postGenerationKeys
          )
        )
        return
      }
    }

    // Extract RSA components using RSAUtil
    guard let keyData = RSAUtil.secKeyRefToData(inputKey: keyPair.public) else {
      reject("E_KEY_DATA_EXTRACTION_FAILED", "Failed to extract key data from public key", nil)
      return
    }

    guard let (modulus, exponent) = RSAUtil.splitIntoComponents(keyData: keyData) else {
      reject("E_KEY_COMPONENT_PARSING_FAILED", "Failed to parse RSA components from key data", nil)
      return
    }

    // Device info JWT
    let builder = JWTClaimsSet.builder()

    // Add device info claims using consolidated method
    addDeviceInfoClaims(
      to: builder, fcmDeviceToken: fcmDeviceToken as String, deviceToken: deviceToken as String?
    )

    // Add additional client registration specific claims
    builder.claim(name: DeviceInfoKeys.hasOtherAccounts, value: hasOtherAccounts)

    if let securityMethod = accountSecurityMethod {
      builder.claim(name: DeviceInfoKeys.appSecurityOption, value: securityMethod.rawValue)
    }

    // Add attestation if provided
    if let attestation = attestation, !(attestation as String).isEmpty {
      builder.claim(name: "attestation", value: attestation as String)
    }

    let deviceInfoClaims = builder.build()
    let deviceInfoJWT = JWS(
      header: JWSHeader(alg: JWSAlgorithm("none"), kid: ""), payload: deviceInfoClaims
    )

    // Convert device info JWT to JSON string (toJSONString)
    let deviceInfoJWTAsString: String
    do {
      deviceInfoJWTAsString = try deviceInfoJWT.serialize()
    } catch {
      reject(
        "E_120_TOJSONSTRING_METHOD_FAILURE",
        "Failed to convert device info JWT to JSON string: \(error.localizedDescription)", error
      )
      return
    }

    // Use nickname if provided, otherwise fall back to device name
    let clientName: String
    if let providedNickname = nickname as String?, !providedNickname.isEmpty {
      clientName = providedNickname
    } else {
      clientName = UIDevice.current.name
    }

    // Create client registration data with real values
    let clientRegistrationData: [String: Any] = [
      "client_name": clientName,
      "device_info": deviceInfoJWTAsString,
      "token_endpoint_auth_method": "private_key_jwt",
      "jwks": [
        "keys": [
          [
            "n": modulus.base64EncodedString(),
            "kid": keyId,
            "alg": "RS512",
            "kty": "RSA",
            "e": exponent.base64EncodedString(),
          ],
        ],
      ],
      "grant_types": [
        "authorization_code",
      ],
      "application_type": "native",
      "redirect_uris": [
        "http://localhost:8080/",
      ],
    ]

    do {
      // logger.log("BcscCore: getDynamicClientRegistrationBody - Client Registration Data: \(clientRegistrationData)")
      let jsonData = try JSONSerialization.data(withJSONObject: clientRegistrationData, options: [])
      let jsonString = String(data: jsonData, encoding: .utf8) ?? "{}"

      resolve(jsonString)
    } catch {
      reject(
        "E_120_TOJSON_METHOD_FAILURE",
        "Failed to serialize client registration data: \(error.localizedDescription)", error
      )
    }
  }

  func getDeviceCodeRequestBody(
    _ deviceCode: String, clientID: String, issuer: String, confirmationCode: String,
    resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock
  ) {
    let grantType = "urn:ietf:params:oauth:grant-type:device_code"
    let assertionType = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer"

    // Validate all parameters are provided
    guard !deviceCode.isEmpty, !clientID.isEmpty, !issuer.isEmpty, !confirmationCode.isEmpty else {
      reject(
        "E_INVALID_PARAMETERS",
        "All parameters (deviceCode, clientID, issuer, confirmationCode) are required and cannot be empty.",
        nil
      )
      return
    }

    // Create the client assertion JWT using the helper function with additional code claim
    let additionalClaims = ["code": confirmationCode]
    guard let serializedJWT = createClientAssertionJWT(
      audience: issuer, issuer: clientID, subject: clientID, additionalClaims: additionalClaims,
      reject: reject
    )
    else {
      return // Error already handled by createClientAssertionJWT
    }

    // Construct the body for the device code request using the provided information
    let body =
      "grant_type=\(grantType)&device_code=\(deviceCode)&code=\(confirmationCode)&client_id=\(clientID)&client_assertion_type=\(assertionType)&client_assertion=\(serializedJWT)"

    resolve(body)
  }

  /// Decodes a JWE string into its inner JWT, verifies the inner JWS signature (when a key is
  /// provided), and extracts the JWT's payload as a raw JSON string.
  ///
  /// - Parameters:
  ///   - jweString: A string representing the JWE to decode.
  ///   - key: Optional JWK public key used to verify the inner JWS signature. When omitted,
  ///     `verified` is `false` and the claims are still returned (the caller gates on `verified`).
  ///   - resolve: A `["verified": Bool, "claims": String]` map; `claims` is the decoded payload JSON string.
  ///   - reject: An error if the JWE cannot be parsed/decrypted, the payload cannot be decoded, or the
  ///     key cannot verify it (E_INVALID_JWK, E_JWS_VERIFY_ERROR).
  func decodePayload(
    _ jweString: String, key: NSDictionary?,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let keyPairManager = KeyPairManager()
    let keys: [PrivateKeyInfo]
    do {
      keys = try keyPairManager.findAllPrivateKeys()
    } catch {
      // A genuine enumeration failure is a keystore problem, not "no keys exist" — replaces
      // the previous false E_NO_KEYS_FOUND that a swallowed enumeration failure used to cause.
      reject("E_KEYSTORE_ERROR", "Failed to enumerate decrypt keys: \(error.localizedDescription)", error)
      return
    }
    // Built once up front so every failure path reports the same picture: key
    // inventory + the incoming JWE's alg/enc/kid + whether that kid matches a local
    // key. This is what makes 2507 reports self-classifying in the field.
    let diagnostics = decodeDiagnosticsSummary(keys: keys, jweString: jweString)

    let decryptKeyInfos = KeyPairManager.decryptKeyInfos(matching: incomingJWEHeader(jweString).kid, in: keys)
    guard !decryptKeyInfos.isEmpty else {
      reject(
        "E_NO_KEYS_FOUND",
        "No keys available to decrypt JWE \(diagnostics)",
        keychainDiagnosticsError(site: "decode_payload_no_keys", underlying: KeychainError.keyNotExists, keys: keys)
      )
      return
    }

    do {
      let payload = try JWEDecryption.decrypt(with: decryptKeyInfos, attempt: { decryptKeyInfo in
        let keyPair = try keyPairManager.getKeyPair(with: decryptKeyInfo.tag)
        // A JWE becomes stateful after decrypting, so each candidate needs a fresh parse.
        let jwe = try JWE.parse(s: jweString)
        return try jwe.decrypt(withDecrypter: RSADecrypter(privateKey: keyPair.private))
      })

      // Validate the decrypted payload is a compact JWS
      let segments = payload.components(separatedBy: ".")
      guard segments.count == BcscCore.jwsCompactSegmentCount else {
        reject("E_FAILED_TO_PARSE_JWS", "Invalid JWS format in decrypted payload \(diagnostics)", nil)
        return
      }

      // Parse the inner JWS and verify its signature. `verified` is false only for a missing key or
      // a signature mismatch; an unusable key or a verifier that cannot run has already rejected.
      // A malformed inner token maps to E_FAILED_TO_PARSE_JWS, distinct from the outer
      // decrypt/parse failure handled by the catch.
      let jws: JWS
      do {
        jws = try JWS.parse(s: payload)
      } catch {
        reject("E_FAILED_TO_PARSE_JWS", "Invalid JWS format in decrypted payload", error)
        return
      }
      guard let verified = verifySignatureOrReject(jws, key: key, context: diagnostics, reject: reject) else {
        return
      }

      // Decode the claims segment (base64url) into the raw JSON string
      var base64String = segments[1]
      let requiredLength = Int(4 * ceil(Float(base64String.count) / 4.0))
      let nbrPaddings = requiredLength - base64String.count
      if nbrPaddings > 0 {
        let padding = String().padding(toLength: nbrPaddings, withPad: "=", startingAt: 0)
        base64String = base64String.appending(padding)
      }
      base64String = base64String.replacingOccurrences(of: "-", with: "+")
      base64String = base64String.replacingOccurrences(of: "_", with: "/")
      guard let decodedData = Data(base64Encoded: base64String),
            let claims = String(data: decodedData, encoding: .utf8)
      else {
        reject("E_FAILED_TO_PARSE_JWS", "Failed to decode JWS payload segment \(diagnostics)", nil)
        return
      }
      resolve(["verified": verified, "claims": claims])
    } catch let KeychainError.keychainUnavailable(status) {
      reject(
        "E_KEYCHAIN_UNAVAILABLE",
        "Keychain temporarily unavailable while retrieving decrypt key (OSStatus \(status)) \(diagnostics)",
        keychainDiagnosticsError(
          site: "decode_payload_retrieve_key", underlying: KeychainError.keychainUnavailable(status), keys: keys
        )
      )
    } catch let error as KeychainError {
      reject(
        "E_KEYPAIR_RETRIEVAL_FAILED",
        "Failed to retrieve decrypt key: \(errorMessage(error)) \(diagnostics)",
        keychainDiagnosticsError(site: "decode_payload_retrieve_key", underlying: error, keys: keys)
      )
    } catch {
      // Wrong key, unsupported alg, corrupted/garbled ciphertext, or a malformed JWE all
      // land here. The diagnostics string is what tells them apart downstream:
      //   [keys=0]              → no usable key
      //   kidMatchesLocal=false → server did not name a local key; every local key was tried
      //   jweAlg/jweEnc unsupported → algorithm mismatch (iOS supports RSA1_5 + CBC-HMAC)
      //   jweParts!=5 / jweAlg=? → corrupted or replaced ciphertext in transit
      reject(
        "E_PAYLOAD_DECODE_ERROR",
        "Unable to decode payload: \(errorMessage(error)) \(diagnostics)",
        keychainDiagnosticsError(site: "decode_payload_decrypt", underlying: error, keys: keys)
      )
    }
  }

  /// Decodes a login challenge JWT and optionally verifies its signature.
  ///
  /// - Parameters:
  ///   - jwt: The JWT string containing the login challenge.
  ///   - key: Optional JWK public key for signature verification.
  ///   - resolve: Returns LoginChallengeResult with verified status and decoded claims.
  ///   - reject: An error if the JWT cannot be parsed or the key cannot verify it (E_INVALID_JWK,
  ///     E_JWS_VERIFY_ERROR).
  func decodeLoginChallenge(
    _ jwt: String, key: NSDictionary?,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    // Claim keys
    let kBcscChallenge = "bcsc_challenge"
    let kBcscClientName = "bcsc_client_name"

    guard !jwt.isEmpty else {
      reject("E_INVALID_JWT", "JWT must not be empty", nil)
      return
    }

    // 1. Parse the JWT
    let jws: JWS
    do {
      jws = try JWS.parse(s: jwt)
    } catch {
      reject(
        "E_FAILED_TO_PARSE_JWS",
        "Failed to parse JWS: \(error.localizedDescription)", error
      )
      return
    }

    do {
      // 2. Extract claims
      guard let claimsSet = try jws.getJwtClaimsSet() else {
        reject("E_INVALID_JWT", "Unable to parse JWT claims", nil)
        return
      }

      // 3. Verify the signature if a key is provided; an unusable key has already rejected
      guard let verified = verifySignatureOrReject(jws, key: key, context: "", reject: reject) else {
        return
      }

      // 4. Build claims response
      let claims: [String: Any] = [
        "aud": claimsSet.audience ?? "",
        "iss": claimsSet.issuer ?? "",
        kBcscChallenge: claimsSet.getClaimAsString(kBcscChallenge) ?? "",
        "exp": claimsSet.expirationTime?.timeIntervalSince1970 ?? 0,
        kBcscClientName: claimsSet.getClaimAsString(kBcscClientName) ?? "",
        "iat": claimsSet.issuedAt?.timeIntervalSince1970 ?? 0,
        "jti": claimsSet.jwtID ?? "",
      ]

      let result: [String: Any] = [
        "verified": verified,
        "claims": claims,
      ]

      resolve(result)
    } catch {
      reject(
        "E_DECODE_LOGIN_CHALLENGE_ERROR",
        "Unable to decode login challenge: \(error.localizedDescription)", error
      )
    }
  }

  /// Verifies a JWS signature against an optional JWK public key.
  ///
  /// `false` means no key was provided or the signature does not match, nothing else: a JWK that
  /// cannot become a key rejects with E_INVALID_JWK and a verifier that cannot run (unsupported
  /// alg) rejects with E_JWS_VERIFY_ERROR, both returning nil so the caller stops.
  private func verifySignatureOrReject(
    _ jws: JWS, key: NSDictionary?, context: String, reject: @escaping RCTPromiseRejectBlock
  ) -> Bool? {
    guard let keyDict = key else {
      return false
    }
    let kid = keyDict["kid"] as? String ?? "?"
    let alg = keyDict["alg"] as? String ?? "?"
    let kty = keyDict["kty"] as? String ?? "?"
    let secKey: SecKey
    do {
      guard let jwk = JWK(json: keyDict) else {
        throw JWKError.missingFields(kid: kid)
      }
      secKey = try JWK.jwkToSecKey(jwk: jwk)
    } catch {
      reject(
        "E_INVALID_JWK",
        "Unusable JWK for signature verification (kid=\(kid), alg=\(alg), kty=\(kty)): \(errorMessage(error)) \(context)",
        error
      )
      return nil
    }
    do {
      return try jws.verify(verifier: RSAVerifier(rsaKey: secKey))
    } catch {
      reject(
        "E_JWS_VERIFY_ERROR",
        "JWS verification could not run (alg=\(jws.header.alg.name)): \(errorMessage(error)) \(context)",
        error
      )
      return nil
    }
  }

  /// Reads the device and app values IAS receives as device claims. Never rejects.
  func getDeviceInfo(
    _ resolve: @escaping RCTPromiseResolveBlock, reject _: @escaping RCTPromiseRejectBlock
  ) {
    resolve([
      "systemName": BcscCore.generalizedOsName,
      "systemVersion": UIDevice.current.systemVersion,
      "deviceName": UIDevice.current.name,
      "deviceId": getDeviceIdSync(),
      "deviceModel": UIDevice.current.model,
      // Same fallbacks as Android
      "appVersion": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.0.0",
      "appBuild": Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "0",
      "appSetId": UIDevice.current.identifierForVendor?.uuidString ?? "",
    ])
  }

  /// Signs `payload` (JSON text) with the newest device key, byte for byte. Sites are `signJWT.<stage>`, as on Android.
  func signJWT(
    _ payload: String, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock
  ) {
    let method = "signJWT"
    guard !payload.isEmpty else {
      rejectWithDiagnostics(reject, DiagnosticRejection(
        code: "E_INVALID_PARAMETERS", message: "The payload to sign cannot be empty.", site: "\(method).validate"
      ))
      return
    }

    let jws = signOrReject(method: method, reject: reject) { try $0.sign(payloadJSON: payload, method: method) }
    if let jws {
      resolve(jws)
    }
  }

  /// Encrypts `payload` to a server key with the algorithms quick login has always used on iOS. Sites are
  /// `encryptJWE.<stage>`, as on Android.
  func encryptJWE(
    _ payload: String, key: NSDictionary,
    resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock
  ) {
    let method = "encryptJWE"
    guard !payload.isEmpty else {
      rejectWithDiagnostics(reject, DiagnosticRejection(
        code: "E_INVALID_PARAMETERS", message: "The payload to encrypt cannot be empty.", site: "\(method).validate"
      ))
      return
    }

    guard let jwk = JWK(json: key) else {
      rejectWithDiagnostics(reject, DiagnosticRejection(
        code: "E_INVALID_JWK", message: "Invalid JWK format provided.", site: "\(method).parse_jwk"
      ))
      return
    }

    let publicKey: SecKey
    do {
      publicKey = try JWK.jwkToSecKey(jwk: jwk)
    } catch {
      rejectWithDiagnostics(reject, DiagnosticRejection(
        code: "E_INVALID_JWK", message: "Unusable JWK for encryption.",
        site: "\(method).parse_jwk", error: error, diagnostics: SigningDiagnostics.errorDiagnostics(error)
      ))
      return
    }

    do {
      guard let jwe = try encryptJWTWithPublicKey(serializedJWT: payload, publicKey: publicKey, reject: reject) else {
        throw JOSEException("Encryption produced no JWE")
      }
      resolve(jwe)
    } catch {
      rejectWithDiagnostics(reject, DiagnosticRejection(
        code: "E_JWT_ENCRYPTION_FAILED", message: "Failed to encrypt JWT.",
        site: "\(method).encrypt", error: error, diagnostics: SigningDiagnostics.errorDiagnostics(error)
      ))
    }
  }

  /// Creates a quick login JWT assertion matching the format used in ias-ios app.
  /// This creates a signed JWT with device info claims and access token nonce, following QuickLoginProtocol pattern.
  ///
  /// - Parameters:
  ///   - accessToken: The access token to include in the nonce
  ///   - clientId: The client ID (for consistency with other methods)
  ///   - issuer: The issuer/audience for the JWT
  ///   - clientRefId: The client reference ID
  ///   - key: The JWK public key object for encryption
  ///   - fcmDeviceToken: The FCM device token for push notifications
  ///   - deviceToken: The device token (APNS token on iOS, optional)
  ///   - resolve: The signed and encrypted JWT string
  ///   - reject: An error if the JWT creation or encryption fails
  func createQuickLoginJWT(
    _ accessToken: String, clientId: String, issuer: String, clientRefId: String,
    key: NSDictionary, fcmDeviceToken: String, deviceToken: String?,
    resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock
  ) {
    // Sites are `createQuickLoginJWT.<stage>`, matching Android, so reports show which stage failed
    let method = "createQuickLoginJWT"

    guard !accessToken.isEmpty, !clientId.isEmpty, !issuer.isEmpty, !clientRefId.isEmpty,
          !fcmDeviceToken.isEmpty
    else {
      rejectWithDiagnostics(reject, DiagnosticRejection(
        code: "E_INVALID_PARAMETERS",
        message: "All required parameters (accessToken, clientId, issuer, clientRefId, fcmDeviceToken) cannot be empty.",
        site: "\(method).validate"
      ))
      return
    }

    // Convert the JWK dictionary to JWK object
    guard let jwk = JWK(json: key) else {
      rejectWithDiagnostics(reject, DiagnosticRejection(
        code: "E_INVALID_JWK", message: "Invalid JWK format provided.", site: "\(method).parse_jwk"
      ))
      return
    }

    // Build the in-memory encryption key from the JWK
    let publicKey: SecKey
    do {
      publicKey = try JWK.jwkToSecKey(jwk: jwk)
    } catch {
      rejectWithDiagnostics(reject, DiagnosticRejection(
        code: "E_INVALID_JWK", message: "Unusable JWK for quick login encryption.",
        site: "\(method).parse_jwk", error: error, diagnostics: SigningDiagnostics.errorDiagnostics(error)
      ))
      return
    }

    // Use the QuickLoginProtocol pattern from ias-ios
    guard let signedJWT = makeSignedJWTForAccountLogin(
      accessToken: accessToken,
      clientId: clientId,
      issuer: issuer,
      clientRefId: clientRefId,
      fcmDeviceToken: fcmDeviceToken,
      deviceToken: deviceToken,
      method: method,
      reject: reject
    )
    else {
      return // Error already handled in makeSignedJWTForAccountLogin
    }

    // Encrypt the signed JWT with the provided public key
    do {
      let encryptedJWT = try encryptJWTWithPublicKey(
        serializedJWT: signedJWT, publicKey: publicKey, reject: reject
      )

      guard let finalJWT = encryptedJWT else {
        rejectWithDiagnostics(reject, DiagnosticRejection(
          code: "E_JWT_ENCRYPTION_FAILED", message: "Failed to encrypt JWT.", site: "\(method).encrypt"
        ))
        return
      }

      resolve(finalJWT)
    } catch {
      rejectWithDiagnostics(reject, DiagnosticRejection(
        code: "E_JWT_ENCRYPTION_ERROR", message: "Failed to encrypt JWT.",
        site: "\(method).encrypt", error: error, diagnostics: SigningDiagnostics.errorDiagnostics(error)
      ))
    }
  }

  /// Creates a signed JWT following the ias-ios QuickLoginProtocol pattern. Rejects on failure, with sites under
  /// `method` (build_claims here; signJWT adds list_keys, select_key, get_key and sign).
  private func makeSignedJWTForAccountLogin(
    accessToken: String,
    clientId: String,
    issuer: String,
    clientRefId: String,
    fcmDeviceToken: String,
    deviceToken: String?,
    method: String,
    reject: @escaping RCTPromiseRejectBlock
  ) -> String? {
    guard let payload = makeJWTPayloadForAccountLogin(
      accessToken: accessToken,
      clientId: clientId,
      issuer: issuer,
      clientRefId: clientRefId,
      fcmDeviceToken: fcmDeviceToken,
      deviceToken: deviceToken
    )
    else {
      rejectWithDiagnostics(reject, DiagnosticRejection(
        code: "E_JWT_PAYLOAD_CREATION_FAILED", message: "Failed to create JWT payload.",
        site: "\(method).build_claims"
      ))
      return nil
    }

    return signJWT(payload: payload, method: method, reject: reject)
  }

  /// Creates JWT payload following the ias-ios QuickLoginProtocol pattern
  private func makeJWTPayloadForAccountLogin(
    accessToken: String,
    clientId: String,
    issuer: String,
    clientRefId: String,
    fcmDeviceToken: String,
    deviceToken: String?
  ) -> JWTClaimsSet? {
    let randomUDID = UUID().uuidString.lowercased()
    let seconds = Int(Date().timeIntervalSince1970)

    // Calculate HMAC nonce using the same pattern as ias-ios AssertionFactory
    let hmac = assertionFactoryHMAC(
      accessToken: accessToken, jwtID: randomUDID, clientID: clientId
    )

    let builder = JWTClaimsSet.builder()

    // Add device info claims first (matching ias-ios pattern)
    if !addDeviceInfoClaims(to: builder, fcmDeviceToken: fcmDeviceToken, deviceToken: deviceToken) {
      return nil
    }

    // Add standard claims matching ias-ios format
    builder.claim(name: "aud", value: issuer)
      .claim(name: "iss", value: clientId.lowercased())
      .claim(name: "client_ref_id", value: clientRefId)
      .claim(name: "nonce", value: hmac)
      .claim(name: "iat", value: seconds)
      .claim(name: "jti", value: randomUDID)

    return builder.build()
  }

  /// HMAC calculation matching ias-ios AssertionFactory.commonCryptoHMAC
  private func assertionFactoryHMAC(accessToken: String, jwtID: String, clientID: String) -> String {
    let accessTokenBytes: [UInt8] = Array(accessToken.utf8)
    let clientIdBytes: [UInt8] = Array(clientID.lowercased().utf8) // Lowercase here to match ias-ios
    let jwtIdBytes: [UInt8] = Array(jwtID.utf8)

    let macOut = UnsafeMutablePointer<UInt8>.allocate(capacity: Int(CC_SHA256_DIGEST_LENGTH))

    defer {
      macOut.deallocate()
    }

    var ctx = CCHmacContext()

    CCHmacInit(&ctx, CCHmacAlgorithm(kCCHmacAlgSHA256), accessTokenBytes, accessTokenBytes.count)
    CCHmacUpdate(&ctx, clientIdBytes, clientIdBytes.count)
    CCHmacUpdate(&ctx, jwtIdBytes, jwtIdBytes.count)
    CCHmacFinal(&ctx, macOut)

    let hmacData = Data(bytes: macOut, count: Int(CC_SHA256_DIGEST_LENGTH))
    return hmacData.base64EncodedString()
  }

  /// Encrypt JWT with public key using provided SecKey
  private func encryptJWTWithPublicKey(
    serializedJWT: String,
    publicKey: SecKey,
    reject _: @escaping RCTPromiseRejectBlock
  ) throws -> String? {
    do {
      let jwe = try JWE(
        header: JWEHeader(alg: JWEAlgorithm.RSA1_5, enc: EncryptionMethod.A128CBC_HS256),
        payload: serializedJWT
      )
      let encrypter = RSAEncrypter(publicKey: publicKey)

      try jwe.encrypt(withEncrypter: encrypter)
      return try jwe.serialize()
    } catch {
      throw error
    }
  }

  /// Helper method to add device info claims to JWT builder (used by all methods)
  @discardableResult
  private func addDeviceInfoClaims(
    to builder: JWTClaimsSet.Builder, fcmDeviceToken: String, deviceToken: String?
  ) -> Bool {
    guard let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString")
      as? String,
      let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String
    else {
      return false
    }

    let actualDeviceToken = deviceToken ?? ""
    let appSetId = UIDevice.current.identifierForVendor?.uuidString ?? ""

    builder.claim(name: DeviceInfoKeys.systemName, value: BcscCore.generalizedOsName)
      .claim(name: DeviceInfoKeys.systemVersion, value: UIDevice.current.systemVersion)
      .claim(name: DeviceInfoKeys.deviceName, value: UIDevice.current.name)
      .claim(
        name: DeviceInfoKeys.deviceID, value: getDeviceIdSync()
      )
      .claim(name: DeviceInfoKeys.deviceModel, value: UIDevice.current.model)
      .claim(name: DeviceInfoKeys.deviceToken, value: actualDeviceToken)
      .claim(name: DeviceInfoKeys.appVersion, value: version)
      .claim(name: DeviceInfoKeys.appBuild, value: build)
      .claim(name: DeviceInfoKeys.appSetID, value: appSetId)
      .claim(name: DeviceInfoKeys.fcmDeviceToken, value: fcmDeviceToken)

    return true
  }

  /// Hashes a base64 encoded string using SHA-256 and returns the hash as a hex string.
  ///
  /// - Parameters:
  ///   - base64: The base64 encoded string to hash.
  ///   - resolve: The hashed string in hexadecimal format.
  ///   - reject: An error if the input is not valid base64 or if hashing fails.
  func hashBase64(
    _ base64: String, resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let data = Data(base64Encoded: base64) else {
      reject("E_INVALID_BASE64", "Input is not valid base64", nil)
      return
    }
    var hash = [UInt8](repeating: 0, count: Int(CC_SHA256_DIGEST_LENGTH))
    data.withUnsafeBytes {
      _ = CC_SHA256($0, CC_LONG(data.count), &hash)
    }
    let hashedData = Data(hash)
    let hashString = hashedData.map { String(format: "%02hhx", $0) }.joined()

    resolve(hashString)
  }

  /// Copies a recorded video into an MP4 container without re-encoding, then deletes the original.
  ///
  /// VisionCamera v5 records with `AVCaptureMovieFileOutput`, which always writes QuickTime even when the
  /// file is named `.mp4`, and IAS only accepts MP4. The passthrough export keeps the original streams.
  /// Rejects if the result has no audio track: this is for selfie videos, which must have sound.
  ///
  /// - Parameters:
  ///   - path: Path or `file://` URI of the recorded video.
  ///   - resolve: Path of the new MP4, in the same form (path or `file://` URI) as the input.
  ///   - reject: An error if the path is invalid or the export fails.
  func remuxVideoToMp4(
    _ path: String, resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let isFileURI = path.hasPrefix("file://")
    guard let inputURL = isFileURI ? URL(string: path) : URL(fileURLWithPath: path) else {
      reject("E_INVALID_PATH", "Invalid video path", nil)
      return
    }

    VideoRemuxer.remuxToMp4(inputURL) { result in
      switch result {
      case let .success(outputURL):
        try? FileManager.default.removeItem(at: inputURL)
        resolve(isFileURI ? outputURL.absoluteString : outputURL.path)
      case .failure(.unsupported):
        reject("E_REMUX_UNSUPPORTED", "Video can't be exported as MP4", nil)
      case let .failure(.exportFailed(error)):
        let reason = error?.localizedDescription ?? "unknown error"
        reject("E_REMUX_FAILED", "Failed to convert video to MP4: \(reason)", error)
      case .failure(.audioLost):
        // A silent video would still upload and only be caught at ID Check review
        reject("E_REMUX_AUDIO_LOST", "The audio track was lost converting the video to MP4", nil)
      }
    }
  }

  /// Sets the shared audio session up for video recording and activates it; call before each recording.
  ///
  /// react-native-video deactivates the shared session when its last player goes away, even with
  /// `disableAudioSessionManagement`, which cuts the microphone off from a running camera. VisionCamera v4
  /// re-activated the session per recording; v5 only configures it when the camera session starts.
  /// `.defaultToSpeaker` without Bluetooth keeps capture on the built-in route, avoiding the A/V offset that
  /// buffered Bluetooth output adds (as the old v4 patch did).
  func activateAudioSessionForRecording(
    _ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.playAndRecord, mode: .videoRecording, options: [.defaultToSpeaker])
      try session.setActive(true)
      resolve(nil)
    } catch {
      reject("E_AUDIO_SESSION", "Failed to activate the audio session: \(error.localizedDescription)", error)
    }
  }

  /// Asks iOS for background time so a request in flight survives the app being sent to the background.
  /// Resolves an id to pass to `endBackgroundTask`, or nil when iOS refuses. Never rejects.
  func beginBackgroundTask(
    _ name: String, resolve: @escaping RCTPromiseResolveBlock, reject _: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      resolve(BackgroundTaskKeeper.shared.begin(name: name))
    }
  }

  /// Releases background time taken by `beginBackgroundTask`. Safe for an id that already ended or expired.
  func endBackgroundTask(
    _ taskId: NSNumber, resolve: @escaping RCTPromiseResolveBlock, reject _: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      BackgroundTaskKeeper.shared.end(taskId.intValue)
      resolve(nil)
    }
  }

  // MARK: - PIN Authentication Methods

  /// Sets a PIN for the current account
  /// - Parameters:
  ///   - pin: The PIN to set (should be validated on JS side)
  ///   - resolve: Returns PINSetupResult with success, walletKey, and isAutoGenerated
  ///   - reject: Returns error on failure
  func setPIN(
    _ pin: String, resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard !pin.isEmpty else {
      reject("E_INVALID_PARAMETERS", "PIN cannot be empty", nil)
      return
    }

    let storage = StorageService()
    guard let account: Account = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )
    else {
      reject("E_ACCOUNT_NOT_FOUND", "Account not found", nil)
      return
    }

    let pinService = PINService()

    do {
      let walletKey = try pinService.setPIN(
        issuer: account.issuer,
        accountID: account.id,
        pin: pin,
        isAutoGenerated: false
      )
      resolve([
        "success": true,
        "walletKey": walletKey,
        "isAutoGenerated": false,
      ])
    } catch {
      reject("E_SET_PIN_FAILED", "Failed to set PIN: \(error.localizedDescription)", error)
    }
  }

  /// Verifies a PIN for the current account. Only checks the PIN: wrong attempts are counted, and
  /// lockouts enforced, in TypeScript.
  /// - Parameters:
  ///   - pin: The PIN to verify
  ///   - resolve: Returns `success`, with `walletKey` when the PIN is correct
  ///   - reject: Returns error on failure
  func verifyPIN(
    _ pin: String, resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard !pin.isEmpty else {
      reject("E_INVALID_PARAMETERS", "PIN cannot be empty", nil)
      return
    }

    let storage = StorageService()
    guard let account: Account = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )
    else {
      reject("E_ACCOUNT_NOT_FOUND", "Account not found", nil)
      return
    }

    guard let walletKey = PINService().verifyPINAndGetHash(
      issuer: account.issuer, accountID: account.id, pin: pin
    )
    else {
      resolve(["success": false])
      return
    }

    resolve(["success": true, "walletKey": walletKey])
  }

  /// Deletes the PIN for the specified account
  /// - Parameters:
  ///   - accountID: The account identifier
  ///   - resolve: Returns true on success
  ///   - reject: Returns error on failure
  func deletePIN(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()
    guard let account: Account = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )
    else {
      reject("E_ACCOUNT_NOT_FOUND", "Account not found", nil)
      return
    }

    let pinService = PINService()

    do {
      try pinService.deletePIN(issuer: account.issuer, accountID: account.id)
      resolve(true)
    } catch {
      reject("E_DELETE_PIN_FAILED", "Failed to delete PIN: \(error.localizedDescription)", error)
    }
  }

  /// Checks if a PIN is set for the specified account
  /// - Parameters:
  ///   - accountID: The account identifier
  ///   - resolve: Returns true if PIN is set, false otherwise
  ///   - reject: Returns error on failure
  func hasPINSet(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()
    guard let account: Account = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )
    else {
      reject("E_ACCOUNT_NOT_FOUND", "Account not found", nil)
      return
    }

    let hasPIN = account.hasPINSetup()
    resolve(hasPIN)
  }

  // MARK: - Device Authentication Methods

  /// Performs device authentication (biometric or passcode)
  /// - Parameters:
  ///   - reason: Optional reason string for the authentication prompt
  ///   - resolve: Returns true on successful authentication
  ///   - reject: Returns error on failure
  func performDeviceAuthentication(
    _ reason: String?, resolve: @escaping RCTPromiseResolveBlock,
    reject _: @escaping RCTPromiseRejectBlock
  ) {
    let authReason = reason ?? "Authentication required"
    let deviceAuthService = DeviceAuthService()

    Task {
      let success = await deviceAuthService.performAuthentication(reason: authReason)

      await MainActor.run {
        resolve(success)
      }
    }
  }

  /// Checks if device authentication is available
  /// - Parameters:
  ///   - resolve: Returns true if device authentication is available
  ///   - reject: Returns error on failure
  func canPerformDeviceAuthentication(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject _: @escaping RCTPromiseRejectBlock
  ) {
    let deviceAuthService = DeviceAuthService()
    let canPerform = deviceAuthService.canPerformAuthentication()
    resolve(canPerform)
  }

  /// Gets the available biometric type
  /// - Parameters:
  ///   - resolve: Returns biometric type: 'none', 'touchID', 'faceID', or 'opticID'
  ///   - reject: Returns error on failure
  func getAvailableBiometricType(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject _: @escaping RCTPromiseRejectBlock
  ) {
    let deviceAuthService = DeviceAuthService()
    let biometricType = deviceAuthService.getBiometricType()
    resolve(biometricType.rawValue)
  }

  /// Checks if biometric authentication (not including passcode) is available
  /// - Parameters:
  ///   - resolve: Returns true if biometric authentication is available
  ///   - reject: Returns error on failure
  func canPerformBiometricAuthentication(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject _: @escaping RCTPromiseRejectBlock
  ) {
    let deviceAuthService = DeviceAuthService()
    let canPerform = deviceAuthService.canPerformBiometricAuthentication()
    resolve(canPerform)
  }

  // MARK: - Account Security Methods

  /// Sets the security method for the specified account
  /// - Parameters:
  ///   - accountID: The account identifier
  ///   - securityMethod: The security method ('device_authentication', 'app_pin_no_device_authn',
  /// 'app_pin_has_device_authn')
  ///   - resolve: Returns true on success
  ///   - reject: Returns error on failure
  func setAccountSecurityMethod(
    _ securityMethod: String, resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard !securityMethod.isEmpty else {
      reject("E_INVALID_PARAMETERS", "securityMethod cannot be empty", nil)
      return
    }

    guard let method = AccountSecurityMethod(rawValue: securityMethod) else {
      reject("E_INVALID_SECURITY_METHOD", "Invalid security method: \(securityMethod)", nil)
      return
    }

    let storage = StorageService()
    guard let account: Account = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )
    else {
      reject("E_ACCOUNT_NOT_FOUND", "Account not found", nil)
      return
    }

    account.securityMethod = method

    let success = storage.writeData(
      data: account,
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )

    if success {
      resolve(true)
    } else {
      reject("E_SAVE_ACCOUNT_FAILED", "Failed to save account with new security method", nil)
    }
  }

  /// Gets the security method for the specified account
  /// - Parameters:
  ///   - accountID: The account identifier
  ///   - resolve: Returns the security method string
  ///   - reject: Returns error on failure
  func getAccountSecurityMethod(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()
    guard let account: Account = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )
    else {
      reject("E_ACCOUNT_NOT_FOUND", "Account not found", nil)
      return
    }

    let securityMethod = account.securityMethod.rawValue
    resolve(securityMethod)
  }

  // MARK: - Device Security Methods

  /// Generates a random 6-digit PIN for internal use
  private func generateRandomPIN() -> String {
    let randomBytes = SecureRandom.nextBytes(count: 6)
    var pinDigits = ""
    for i in 0 ..< 6 {
      let digit = Int(randomBytes[i]) % 10
      pinDigits += String(digit)
    }
    return pinDigits
  }

  /// Sets up device security by generating a random PIN internally and storing its hash
  /// - Parameters:
  ///   - accountID: The account identifier
  ///   - resolve: Returns PINSetupResult with success, walletKey, and isAutoGenerated=true
  ///   - reject: Returns error on failure
  func setupDeviceSecurity(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()
    guard let account: Account = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )
    else {
      reject("E_ACCOUNT_NOT_FOUND", "Account not found", nil)
      return
    }

    let pinService = PINService()

    do {
      // Generate random PIN internally - user never sees this
      let randomPIN = generateRandomPIN()

      // Store with isAutoGenerated flag set to true
      let walletKey = try pinService.setPIN(
        issuer: account.issuer,
        accountID: account.id,
        pin: randomPIN,
        isAutoGenerated: true
      )

      resolve([
        "success": true,
        "walletKey": walletKey,
        "isAutoGenerated": true,
      ])
    } catch {
      reject(
        "E_SETUP_DEVICE_SECURITY_FAILED",
        "Failed to setup device security: \(error.localizedDescription)", error
      )
    }
  }

  /// Unlocks using device security and returns the wallet key
  /// - Parameters:
  ///   - accountID: The account identifier
  ///   - reason: Optional reason string for the biometric prompt
  ///   - resolve: Returns DeviceSecurityUnlockResult with success and walletKey
  ///   - reject: Returns error on failure
  func unlockWithDeviceSecurity(
    _ reason: String?, resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()
    guard let account: Account = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )
    else {
      reject("E_ACCOUNT_NOT_FOUND", "Account not found", nil)
      return
    }

    let authReason = reason ?? "Authenticate to unlock"

    Task { @MainActor in
      let context = LAContext()
      var error: NSError?

      guard LAContext.canPerformLocalAuthenticate(context: context, error: &error) else {
        let detail = LAContext.describeAuthError(error)
        logger.error("unlockWithDeviceSecurity: device auth unavailable: \(detail)")
        reject("E_DEVICE_AUTH_UNAVAILABLE", "Device authentication unavailable: \(detail)", error)
        return
      }

      let authSuccess: Bool
      do {
        authSuccess = try await context.evaluatePolicy(
          .deviceOwnerAuthentication, localizedReason: authReason
        )
      } catch {
        if LAContext.isUserCancellation(error) {
          resolve([
            "success": false,
            "reason": LAContext.describeAuthError(error),
          ])
          return
        }

        let detail = LAContext.describeAuthError(error)

        if LAContext.isAuthUnavailable(error) {
          logger.error("unlockWithDeviceSecurity: device auth unavailable: \(detail)")
          reject("E_DEVICE_AUTH_UNAVAILABLE", "Device authentication unavailable: \(detail)", error)
          return
        }

        logger.error("unlockWithDeviceSecurity: LAContext error: \(detail)")
        reject("E_DEVICE_AUTH_FAILED", "Device authentication failed: \(detail)", error)
        return
      }

      if authSuccess {
        // Get the stored wallet key hash
        let pinService = PINService()
        if let hashResult = pinService.getPINHash(issuer: account.issuer, accountID: account.id) {
          resolve([
            "success": true,
            "walletKey": hashResult.hash,
          ])
        } else {
          // No PIN hash found - this is a v3 migration scenario
          // User had device security but no random PIN. Generate one now.
          do {
            var randomBytes = [UInt8](repeating: 0, count: 6)
            let status = SecRandomCopyBytes(kSecRandomDefault, randomBytes.count, &randomBytes)
            guard status == errSecSuccess else {
              reject("E_RANDOM_GENERATION_FAILED", "Failed to generate secure random bytes", nil)
              return
            }

            let pin = randomBytes.map { String($0 % 10) }.joined()
            let hash = try pinService.setPIN(
              issuer: account.issuer,
              accountID: account.id,
              pin: pin,
              isAutoGenerated: true
            )
            resolve([
              "success": true,
              "walletKey": hash,
              "migrated": true,
            ])
          } catch {
            reject(
              "E_MIGRATION_FAILED", "Failed to migrate v3 user: \(error.localizedDescription)",
              error
            )
          }
        }
      } else {
        logger.error("unlockWithDeviceSecurity: evaluatePolicy returned false without an error")
        reject(
          "E_DEVICE_AUTH_FAILED",
          "Device authentication failed: evaluatePolicy returned false without an error",
          nil
        )
      }
    }
  }

  /// Retrieves the pending authorization request from storage, this value is cleared once a user is verified.
  ///  Expect this to be empty when migrating a verified v3 user since the v3 app clears this value immediately after
  ///  verification, but it will be populated for users who were pending verification during migration and for all new
  ///  users. This reads from the same location used by the v3 native app, so it can be set by either version.
  ///   - resolve: Returns the authorization request as a dictionary, or null if not found
  ///   - reject: Returns error on failure
  func getAuthorizationRequest(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      let storage = StorageService()

      guard let accountID = storage.currentAccountID else {
        logger.log("getAuthorizationRequest: No current account ID found")
        resolve(nil)
        return
      }

      let rootDirectoryURL = try FileManager.default.url(
        for: defaultSearchPathDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let fileUrl =
        rootDirectoryURL
          .appendingPathComponent(storage.basePath)
          .appendingPathComponent(accountID)
          .appendingPathComponent(AccountFiles.authorizationRequest.rawValue)

      guard FileManager.default.fileExists(atPath: fileUrl.path) else {
        logger.log("getAuthorizationRequest: File does not exist")
        resolve(nil)
        return
      }

      let data = try Data(contentsOf: fileUrl)
      logger.log("getAuthorizationRequest: Read \(data.count) bytes")

      let unarchiver = try NSKeyedUnarchiver(forReadingFrom: data)
      unarchiver.requiresSecureCoding = false

      registerV3ClassNames(for: AuthorizationRequest.self)
      registerV3ClassNames(for: Address.self)
      let rootObject = try unarchiver.decodeTopLevelObject(forKey: NSKeyedArchiveRootObjectKey)

      // Empty dictionary = no authorization request (v3 writes empty dict after removing a request)
      // return nil, don't throw an error since this is an expected scenario
      if let dict = rootObject as? [AnyHashable: Any], dict.isEmpty {
        logger.log("getAuthorizationRequest: Empty dictionary - no authorization request")
        resolve(nil)
        return
      }

      // Read dictionary [String: AuthorizationRequest] - just get the first value regardless of key
      if let requestsDict = rootObject as? [String: AuthorizationRequest],
         let authRequest = requestsDict.values.first
      {
        logger.log(
          "getAuthorizationRequest: Successfully decoded dictionary with \(requestsDict.count) entries"
        )
        resolve(authRequest.toDictionary())
        return
      }

      // Fallback: try as single AuthorizationRequest
      if let authRequest = rootObject as? AuthorizationRequest {
        logger.log("getAuthorizationRequest: Successfully decoded as single AuthorizationRequest")
        resolve(authRequest.toDictionary())
        return
      }

      logger.log("getAuthorizationRequest: Failed to decode")
      reject("E_STORAGE_ERROR", "Failed to decode authorization request", nil)
    } catch {
      logger.log("getAuthorizationRequest: Exception - \(error.localizedDescription)")
      reject("E_STORAGE_ERROR", "Failed to read authorization request: \(error.localizedDescription)", error as NSError)
    }
  }

  /// Saves authorization request data to storage.
  /// This writes to the authorization_request file in Application Support,
  /// which is the same location used by the v3 native app.
  ///
  /// - Parameters:
  ///   - data: Dictionary containing the authorization request fields
  ///   - resolve: Returns true if saved successfully
  ///   - reject: Returns error on failure
  func setAuthorizationRequest(
    _ data: NSDictionary,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      guard let dataDict = data as? [String: Any] else {
        reject("E_INVALID_DATA", "Data must be a dictionary", nil)
        return
      }

      let authRequest = AuthorizationRequest.fromDictionary(dataDict)
      let storage = StorageService()

      // Get account to use issuer as fallback key for v3 compatibility
      guard let account: Account = storage.readData(
        file: AccountFiles.accountMetadata,
        pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
      )
      else {
        reject("E_ACCOUNT_NOT_FOUND", "Account not found", nil)
        return
      }

      guard let accountID = storage.currentAccountID else {
        reject("E_ACCOUNT_ID_NOT_FOUND", "Current account ID not found", nil)
        return
      }

      let rootDirectoryURL = try FileManager.default.url(
        for: defaultSearchPathDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let baseUrl =
        rootDirectoryURL
          .appendingPathComponent(storage.basePath)
          .appendingPathComponent(accountID)
      try FileManager.default.createDirectory(
        at: baseUrl,
        withIntermediateDirectories: true,
        attributes: nil
      )

      let fileUrl = baseUrl.appendingPathComponent(AccountFiles.authorizationRequest.rawValue)

      // Save as dictionary [String: AuthorizationRequest] keyed by audience (v3 format maintained for compatibility)
      // Use account issuer as fallback key for v3 rollback compatibility
      let key = authRequest.audience ?? account.issuer
      let requestsDict = [key: authRequest]

      let archiver = NSKeyedArchiver(requiringSecureCoding: false)
      archiver.setClassName(
        "\(storage.nativeModuleName).AuthorizationRequest", for: AuthorizationRequest.self
      )
      archiver.setClassName("\(storage.nativeModuleName).Address", for: Address.self)
      archiver.encode(requestsDict, forKey: NSKeyedArchiveRootObjectKey)
      archiver.finishEncoding()

      try archiver.encodedData.write(to: fileUrl)

      logger.log("setAuthorizationRequest: Successfully saved authorization request")
      resolve(true)
    } catch {
      reject(
        "E_SAVE_FAILED", "Failed to save authorization request: \(error.localizedDescription)",
        error
      )
    }
  }

  /// Deletes the stored authorization request data.
  ///
  /// - Parameters:
  ///   - resolve: Returns true if deleted successfully (or if it didn't exist)
  ///   - reject: Returns error on failure
  func deleteAuthorizationRequest(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()

    guard let accountID = storage.currentAccountID else {
      // No account, so no authorization request to delete
      resolve(true)
      return
    }

    do {
      let rootDirectoryURL = try FileManager.default.url(
        for: FileManager.SearchPathDirectory.applicationSupportDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let fileUrl =
        rootDirectoryURL
          .appendingPathComponent(storage.basePath)
          .appendingPathComponent(accountID)
          .appendingPathComponent(AccountFiles.authorizationRequest.rawValue)

      if FileManager.default.fileExists(atPath: fileUrl.path) {
        try FileManager.default.removeItem(at: fileUrl)
        logger.log("deleteAuthorizationRequest: Successfully deleted authorization request file")
      } else {
        logger.log("deleteAuthorizationRequest: Authorization request file did not exist")
      }

      resolve(true)
    } catch {
      reject(
        "E_DELETE_FAILED", "Failed to delete authorization request: \(error.localizedDescription)",
        error
      )
    }
  }

  /// Checks if the stored PIN was auto-generated (for device security) or user-created
  /// - Parameters:
  ///   - resolve: Returns true if PIN was auto-generated, false if user-created
  ///   - reject: Returns error on failure
  func isPINAutoGenerated(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()
    guard let account: Account = storage.readData(
      file: AccountFiles.accountMetadata,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )
    else {
      reject("E_ACCOUNT_NOT_FOUND", "Account not found", nil)
      return
    }

    let pinService = PINService()
    let isAutoGenerated = pinService.isPINAutoGenerated(
      issuer: account.issuer, accountID: account.id
    )
    resolve(isAutoGenerated)
  }

  // MARK: - Android Global Flags Storage Methods (stubs)

  /// No-op stub on iOS. Platform branching in TypeScript routes iOS to getAccountFlags instead.
  func getAndroidGlobalFlags(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject _: @escaping RCTPromiseRejectBlock
  ) {
    resolve([:])
  }

  /// No-op stub on iOS. Platform branching in TypeScript routes iOS to setAccountFlags instead.
  func setAndroidGlobalFlags(
    _: NSDictionary,
    resolve: @escaping RCTPromiseResolveBlock,
    reject _: @escaping RCTPromiseRejectBlock
  ) {
    resolve(true)
  }

  // MARK: - Account Flags Storage Methods

  /// Gets account flags from storage.
  /// These are stored in the account_flag file, compatible with v3 native app.
  /// Common flags include: isEmailVerified, userSkippedEmailVerification, emailAddress
  ///
  /// - Parameters:
  ///   - resolve: Returns the flags dictionary, or empty dictionary if not found
  ///   - reject: Returns error on failure
  func getAccountFlags(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject _: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()

    guard let flags: NSDictionary = storage.readData(
      file: AccountFiles.accountFlag,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )
    else {
      // No flags stored yet - return empty dictionary
      resolve([:])
      return
    }

    // Convert to a format React Native can handle
    let result = NSMutableDictionary()
    for (key, value) in flags {
      if let stringKey = key as? String {
        result[stringKey] = value
      }
    }

    logger.log("getAccountFlags: Successfully read account flags")
    resolve(result)
  }

  /// Sets account flags in storage.
  /// These are stored in the account_flag file, compatible with v3 native app.
  ///
  /// - Parameters:
  ///   - flags: Dictionary of flags to store (merges with existing)
  ///   - resolve: Returns true if saved successfully
  ///   - reject: Returns error on failure
  func setAccountFlags(
    _ flags: NSDictionary,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()

    // Read existing flags
    var existingFlags: [String: Any] = [:]
    if let existing: NSDictionary = storage.readData(
      file: AccountFiles.accountFlag,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    ) {
      for (key, value) in existing {
        if let stringKey = key as? String {
          existingFlags[stringKey] = value
        }
      }
    }

    // Merge with new flags
    for (key, value) in flags {
      if let stringKey = key as? String {
        existingFlags[stringKey] = value
      }
    }

    // Write back - account_flag is stored as NSDictionary
    let flagsToWrite = existingFlags as NSDictionary
    let success = storage.writeData(
      data: flagsToWrite,
      file: AccountFiles.accountFlag,
      pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
    )

    if success {
      logger.log("setAccountFlags: Successfully saved account flags")
      resolve(true)
    } else {
      reject("E_SAVE_FAILED", "Failed to save account flags", nil)
    }
  }

  /// Deletes all account flags from storage.
  ///
  /// - Parameters:
  ///   - resolve: Returns true if deleted successfully
  ///   - reject: Returns error on failure
  func deleteAccountFlags(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()

    guard let accountID = storage.currentAccountID else {
      // No account, so no flags to delete
      resolve(true)
      return
    }

    do {
      let rootDirectoryURL = try FileManager.default.url(
        for: FileManager.SearchPathDirectory.applicationSupportDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let fileUrl =
        rootDirectoryURL
          .appendingPathComponent(storage.basePath)
          .appendingPathComponent(accountID)
          .appendingPathComponent(AccountFiles.accountFlag.rawValue)

      if FileManager.default.fileExists(atPath: fileUrl.path) {
        try FileManager.default.removeItem(at: fileUrl)
        logger.log("deleteAccountFlags: Successfully deleted account flags file")
      } else {
        logger.log("deleteAccountFlags: Account flags file did not exist")
      }

      resolve(true)
    } catch {
      reject(
        "E_DELETE_FAILED", "Failed to delete account flags: \(error.localizedDescription)", error
      )
    }
  }

  // MARK: - Evidence Metadata Storage Methods

  /// Gets evidence metadata from storage.
  /// Evidence metadata contains user's collected evidence during verification flow.
  /// Gets evidence metadata from the documents file.
  ///
  /// - Parameters:
  ///   - resolve: Returns array of evidence metadata dictionaries
  ///   - reject: Returns error on failure
  func getEvidence(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject _: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()

    if let evidence = readDocumentsAsMetadataArray(storage: storage) {
      resolve(evidence)
      return
    }

    logger.log("getEvidence: No evidence found, returning empty array")
    resolve([])
  }

  /// Saves evidence metadata to the documents file.
  ///
  /// - Parameters:
  ///   - evidence: Array of evidence metadata dictionaries
  ///   - resolve: Returns true if saved successfully
  ///   - reject: Returns error on failure
  func setEvidence(
    _ evidence: NSArray,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()

    guard let accountID = storage.currentAccountID else {
      reject("E_NO_ACCOUNT", "No account ID available", nil)
      return
    }

    do {
      let documentsModel = convertEvidenceToDocumentsModel(evidence)
      let issuer = storage.issuer
      let documentsDict: [String: DocumentsDataModel] = [issuer: documentsModel]

      let archiver = DocumentsArchiver()
      guard let encodedData = archiver.encode(documentsDict) else {
        reject("E_ENCODE_FAILED", "Failed to encode documents data", nil)
        return
      }

      let rootDirectoryURL = try FileManager.default.url(
        for: FileManager.SearchPathDirectory.applicationSupportDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let directoryUrl = rootDirectoryURL
        .appendingPathComponent(storage.basePath)
        .appendingPathComponent(accountID)
      let fileUrl = directoryUrl.appendingPathComponent(AccountFiles.documents.rawValue)

      if !FileManager.default.fileExists(atPath: directoryUrl.path) {
        try FileManager.default.createDirectory(
          at: directoryUrl,
          withIntermediateDirectories: true,
          attributes: nil
        )
      }

      try encodedData.write(to: fileUrl, options: [.atomic])
      logger.log("setEvidence: Successfully saved evidence to documents file")
      resolve(true)
    } catch {
      reject("E_SAVE_FAILED", "Failed to save evidence: \(error.localizedDescription)", error)
    }
  }

  /// Deletes all evidence data from the documents file.
  ///
  /// - Parameters:
  ///   - resolve: Returns true if deleted successfully
  ///   - reject: Returns error on failure
  func deleteEvidence(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()

    guard let accountID = storage.currentAccountID else {
      resolve(true)
      return
    }

    do {
      let rootDirectoryURL = try FileManager.default.url(
        for: FileManager.SearchPathDirectory.applicationSupportDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let accountDir = rootDirectoryURL
        .appendingPathComponent(storage.basePath)
        .appendingPathComponent(accountID)

      let documentsUrl = accountDir.appendingPathComponent(AccountFiles.documents.rawValue)
      if FileManager.default.fileExists(atPath: documentsUrl.path) {
        try FileManager.default.removeItem(at: documentsUrl)
        logger.log("deleteEvidence: Deleted documents file")
      }

      // Also remove extracted JPEG photos from the documents directory
      let photosDir = rootDirectoryURL
        .appendingPathComponent(storage.basePath)
        .appendingPathComponent("documents")
      if FileManager.default.fileExists(atPath: photosDir.path) {
        try FileManager.default.removeItem(at: photosDir)
        logger.log("deleteEvidence: Deleted documents photo directory")
      }

      resolve(true)
    } catch {
      reject(
        "E_DELETE_FAILED", "Failed to delete evidence: \(error.localizedDescription)",
        error
      )
    }
  }

  /// Saves a photo to permanent storage.
  /// On iOS, photos are embedded as base64 in the documents file, but this method
  /// also saves the raw JPEG for cross-platform consistency and file_path references.
  ///
  /// - Parameters:
  ///   - base64Data: Base64-encoded photo data
  ///   - filename: Target filename for the photo
  ///   - resolve: Returns the absolute path to the saved file
  ///   - reject: Returns error on failure
  func saveEvidencePhoto(
    _ base64Data: String,
    filename: String,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let photoData = Data(base64Encoded: base64Data) else {
      reject("E_INVALID_BASE64", "Invalid base64 data", nil)
      return
    }

    do {
      let rootDirectoryURL = try FileManager.default.url(
        for: FileManager.SearchPathDirectory.applicationSupportDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: true
      )
      let storage = StorageService()
      let documentsDir = rootDirectoryURL
        .appendingPathComponent(storage.basePath)
        .appendingPathComponent("documents")

      if !FileManager.default.fileExists(atPath: documentsDir.path) {
        try FileManager.default.createDirectory(
          at: documentsDir,
          withIntermediateDirectories: true,
          attributes: nil
        )
      }

      let fileUrl = documentsDir.appendingPathComponent(filename)
      try photoData.write(to: fileUrl, options: [.atomic])

      logger.log("saveEvidencePhoto: Saved photo to \(fileUrl.path)")
      resolve(fileUrl.path)
    } catch {
      reject("E_SAVE_FAILED", "Failed to save evidence photo: \(error.localizedDescription)", error)
    }
  }

  // MARK: - Documents Conversion Helpers

  /// Reads the `documents` file and returns an array of evidence metadata dictionaries.
  private func readDocumentsAsMetadataArray(storage: StorageService) -> [[String: Any]]? {
    guard let accountID = storage.currentAccountID else { return nil }

    do {
      let rootDirectoryURL = try FileManager.default.url(
        for: FileManager.SearchPathDirectory.applicationSupportDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let fileUrl =
        rootDirectoryURL
          .appendingPathComponent(storage.basePath)
          .appendingPathComponent(accountID)
          .appendingPathComponent(AccountFiles.documents.rawValue)

      guard FileManager.default.fileExists(atPath: fileUrl.path) else { return nil }

      let data = try Data(contentsOf: fileUrl)
      let archiver = DocumentsArchiver()

      guard let documentsDict = archiver.decode(from: data) else { return nil }

      // Try current issuer key, then try all keys
      let issuer = storage.issuer
      let documentsModel = documentsDict[issuer] ?? documentsDict.values.first

      guard let model = documentsModel else { return nil }

      return convertDocumentsModelToMetadata(model)
    } catch {
      logger.error("readDocumentsAsMetadataArray: Error reading documents file: \(error)")
      return nil
    }
  }

  /// Converts a DocumentsDataModel to an array of evidence metadata dictionaries.
  private func convertDocumentsModelToMetadata(_ model: DocumentsDataModel) -> [[String: Any]] {
    var result = [[String: Any]]()

    if let firstId = model.firstId {
      result.append(convertEvidenceModelToMetadata(firstId, prefix: "first"))
    }
    if let secondId = model.secondId {
      result.append(convertEvidenceModelToMetadata(secondId, prefix: "second"))
    }

    return result
  }

  /// Converts an EvidenceModel to an evidence metadata dictionary.
  private func convertEvidenceModelToMetadata(_ evidence: EvidenceModel, prefix: String = "evidence") -> [String: Any] {
    var dict = [String: Any]()

    // Evidence type
    if let evidenceType = evidence.evidenceType {
      dict["evidenceType"] = evidenceType.toDictionary()
    }

    // Document number
    if let docNumber = evidence.evidenceDetails?.documentNumber {
      dict["documentNumber"] = docNumber
    }

    // Photos → PhotoMetadata array
    let imageSides = evidence.evidenceType?.imageSides ?? []
    var metadataArray = [[String: Any]]()
    if let photos = evidence.evidencePhotos {
      for (index, photo) in photos.enumerated() {
        var photoDict = [String: Any]()
        photoDict["content_type"] = "image/jpeg"
        photoDict["date"] = photo.timestamp ?? 0

        // Use imageSideName from evidenceType (matches v3 native behavior)
        if index < imageSides.count {
          photoDict["label"] = imageSides[index].imageSideName
        } else {
          photoDict["label"] = index == 0 ? "FRONT_SIDE" : "BACK_SIDE"
        }

        // Compute sha256 and content_length from base64 photo data,
        // and save the photo to disk so the JS side can read it for upload.
        if let base64 = photo.photoBase64String,
           let photoData = Data(base64Encoded: base64, options: .ignoreUnknownCharacters)
        {
          photoDict["sha256"] = DocumentsArchiver.sha256Hex(photoData)
          photoDict["content_length"] = photoData.count

          let filename = "\(prefix)_\(index).jpg"
          if let filePath = savePhotoDataToDisk(photoData, filename: filename) {
            photoDict["file_path"] = filePath
          } else {
            photoDict["file_path"] = ""
          }
          photoDict["filename"] = filename
        } else {
          photoDict["sha256"] = ""
          photoDict["content_length"] = 0
          photoDict["file_path"] = ""
          photoDict["filename"] = ""
        }

        metadataArray.append(photoDict)
      }
    }
    dict["metadata"] = metadataArray

    // Barcodes
    if !evidence.barcodeData.isEmpty {
      dict["barcodes"] = evidence.barcodeData.map { $0.toPayloadDictionary() }
    }

    return dict
  }

  /// Saves photo data to the evidence documents directory, returning the absolute path on success.
  private func savePhotoDataToDisk(_ photoData: Data, filename: String) -> String? {
    do {
      let rootDirectoryURL = try FileManager.default.url(
        for: FileManager.SearchPathDirectory.applicationSupportDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: true
      )
      let storage = StorageService()
      let documentsDir = rootDirectoryURL
        .appendingPathComponent(storage.basePath)
        .appendingPathComponent("documents")

      if !FileManager.default.fileExists(atPath: documentsDir.path) {
        try FileManager.default.createDirectory(
          at: documentsDir,
          withIntermediateDirectories: true,
          attributes: nil
        )
      }

      let fileUrl = documentsDir.appendingPathComponent(filename)
      try photoData.write(to: fileUrl, options: [.atomic])
      logger.log("savePhotoDataToDisk: Saved evidence photo to \(fileUrl.path)")
      return fileUrl.path
    } catch {
      logger.error("savePhotoDataToDisk: Failed to save evidence photo: \(error.localizedDescription)")
      return nil
    }
  }

  /// Converts evidence NSArray to a DocumentsDataModel.
  private func convertEvidenceToDocumentsModel(_ evidence: NSArray) -> DocumentsDataModel {
    let items = evidence as? [[String: Any]] ?? []

    let firstId = items.count > 0 ? convertMetadataToEvidenceModel(items[0]) : nil
    let secondId = items.count > 1 ? convertMetadataToEvidenceModel(items[1]) : nil

    return DocumentsDataModel(firstId: firstId, secondId: secondId)
  }

  /// Converts an evidence metadata dictionary to an EvidenceModel.
  private func convertMetadataToEvidenceModel(_ dict: [String: Any]) -> EvidenceModel {
    // Evidence type
    var evidenceType: EvidenceType?
    if let etDict = dict["evidenceType"] as? [String: Any] {
      evidenceType = EvidenceType(fromDictionary: etDict)
    }

    // Document number → EvidenceDetails
    var evidenceDetails: EvidenceDetails?
    if let docNumber = dict["documentNumber"] as? String {
      evidenceDetails = EvidenceDetails(documentNumber: docNumber)
    }

    // PhotoMetadata array → EvidencePhoto array (with base64 data)
    var evidencePhotos = [EvidencePhoto]()
    if let metadataArray = dict["metadata"] as? [[String: Any]] {
      for photoDict in metadataArray {
        evidencePhotos.append(EvidencePhoto.fromPhotoDict(photoDict))
      }
    }

    // Barcodes
    var barcodes = [BarcodeData]()
    if let barcodesArray = dict["barcodes"] as? [[String: Any]] {
      barcodes = barcodesArray.map { BarcodeData(fromPayload: $0) }
    }

    return EvidenceModel(
      evidenceDetails: evidenceDetails,
      evidencePhotos: evidencePhotos.isEmpty ? nil : evidencePhotos,
      evidenceType: evidenceType,
      barcodeData: barcodes
    )
  }

  // ============================================================================
  // MARK: - Credential Storage Methods

  // ============================================================================

  /**
   * Gets credential information from native storage.
   * iOS: Stored within ClientRegistration in the client_registration file
   * Compatible with v3 native app storage for verification state detection.
   */
  func getCredential(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      guard let accountID = StorageService().currentAccountID else {
        logger.log("getCredential: No current account ID found")
        resolve(nil)
        return
      }

      let storage = StorageService()
      let rootDirectoryURL = try FileManager.default.url(
        for: defaultSearchPathDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let fileUrl =
        rootDirectoryURL
          .appendingPathComponent(storage.basePath)
          .appendingPathComponent(accountID)
          .appendingPathComponent(AccountFiles.clientRegistration.rawValue)

      guard FileManager.default.fileExists(atPath: fileUrl.path) else {
        logger.log("getCredential: ClientRegistration file does not exist")
        resolve(nil)
        return
      }

      let data = try Data(contentsOf: fileUrl)
      logger.log("getCredential: Read \(data.count) bytes from client_registration file")

      let unarchiver = try NSKeyedUnarchiver(forReadingFrom: data)
      unarchiver.requiresSecureCoding = false

      registerV3ClassNames(for: ClientRegistration.self)
      registerV3ClassNames(for: Credential.self)

      // Try to decode the root object first to see what type it is
      let rootObject = try unarchiver.decodeTopLevelObject(forKey: NSKeyedArchiveRootObjectKey)
      logger.log("getCredential: Root object type: \(type(of: rootObject))")

      // Read dictionary [String: ClientRegistration] keyed by issuer (v3 format maintained for compatibility)
      guard let clientRegistrationsDict = rootObject as? [String: ClientRegistration] else {
        logger.log("getCredential: Failed to cast root object to [String: ClientRegistration]")
        reject("E_READ_FAILED", "Failed to decode credential data: unexpected format", nil)
        return
      }

      logger
        .log(
          "getCredential: Successfully decoded dictionary with \(clientRegistrationsDict.count) entries, keys: \(clientRegistrationsDict.keys)"
        )

      guard let clientRegistration = clientRegistrationsDict.values.first else {
        logger.log("getCredential: Dictionary is empty")
        resolve(nil)
        return
      }

      logger
        .log(
          "getCredential: ClientRegistration decoded, credential property: \(String(describing: clientRegistration.credential))"
        )

      guard let credential = clientRegistration.credential else {
        logger.log("getCredential: No credential found in ClientRegistration")
        resolve(nil)
        return
      }

      logger.log(
        "getCredential: Successfully decoded credential from ClientRegistration dictionary"
      )

      // Convert credential to dictionary for React Native
      let credentialDict: [String: Any] = [
        "issuer": credential.issuer,
        "subject": credential.subject,
        "label": credential.label,
        "created": credential.created.timeIntervalSince1970,
        "bcscEvent": credential.bcscEvent ?? NSNull(),
        "bcscReason": credential.bcscReason ?? NSNull(),
        "lastUsed": credential.lastUsed?.timeIntervalSince1970 ?? NSNull(),
        "updatedDate": credential.updatedDate?.timeIntervalSince1970 ?? NSNull(),
        "bcscStatusDate": credential.bcscStatusDate?.timeIntervalSince1970 ?? NSNull(),
        "bcscEventDate": credential.bcscEventDate?.timeIntervalSince1970 ?? NSNull(),
        "devicesCount": credential.devicesCount ?? NSNull(),
        "maxDevices": credential.maxDevices ?? NSNull(),
        "cardType": credential.cardType ?? NSNull(),
        "accountType": credential.accountType ?? NSNull(),
        "acr": credential.acr ?? NSNull(),
        "cardExpiry": credential.cardExpiry ?? NSNull(),
        "cardExpiryDateString": credential.cardExpiryDateString ?? NSNull(),
        "cardExpiryWarningText": credential.cardExpiryWarningText ?? NSNull(),
        "hasShownExpiryAlert": credential.hasShownExpiryAlert,
        "hasShownFeedbackAlert": credential.hasShownFeedbackAlert,
        "accessTokenIDs": credential.accessTokenIDs ?? NSNull(),
        "refreshTokenIDs": credential.refreshTokenIDs ?? NSNull(),
        "clientID": credential.clientID ?? NSNull(),
      ]

      logger.log("getCredential: Successfully retrieved credential")
      resolve(credentialDict)
    } catch {
      reject("E_READ_FAILED", "Failed to read credential: \\(error.localizedDescription)", error)
    }
  }

  /**
   * Sets credential information in native storage.
   * iOS: Stores within ClientRegistration in the client_registration file
   * Compatible with v3 native app storage for verification state detection.
   */
  func setCredential(
    _ credentialData: [String: Any],
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      guard let accountID = StorageService().currentAccountID else {
        reject("E_NO_ACCOUNT", "No current account ID found", nil)
        return
      }

      let storage = StorageService()
      let rootDirectoryURL = try FileManager.default.url(
        for: defaultSearchPathDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: true
      )
      let fileUrl =
        rootDirectoryURL
          .appendingPathComponent(storage.basePath)
          .appendingPathComponent(accountID)
          .appendingPathComponent(AccountFiles.clientRegistration.rawValue)

      // Create the directory if it doesn't exist
      let directoryUrl = fileUrl.deletingLastPathComponent()
      try FileManager.default.createDirectory(at: directoryUrl, withIntermediateDirectories: true)

      var clientRegistration: ClientRegistration

      // Load existing ClientRegistration or create new one
      if FileManager.default.fileExists(atPath: fileUrl.path) {
        let data = try Data(contentsOf: fileUrl)
        let unarchiver = try NSKeyedUnarchiver(forReadingFrom: data)
        registerV3ClassNames(for: ClientRegistration.self)
        registerV3ClassNames(for: Credential.self)

        if let decoded = unarchiver.decodeObject(
          of: ClientRegistration.self, forKey: NSKeyedArchiveRootObjectKey
        ) {
          clientRegistration = decoded
        } else {
          clientRegistration = ClientRegistration()
        }
      } else {
        clientRegistration = ClientRegistration()
      }

      // Create credential from dictionary
      guard let issuer = credentialData["issuer"] as? String,
            let subject = credentialData["subject"] as? String,
            let label = credentialData["label"] as? String,
            let createdTimestamp = credentialData["created"] as? Double
      else {
        reject("E_INVALID_DATA", "Missing required credential fields", nil)
        return
      }

      let credential = Credential(
        issuer: issuer,
        subject: subject,
        label: label,
        created: Date(timeIntervalSince1970: createdTimestamp),
        bcscEvent: credentialData["bcscEvent"] as? String,
        bcscReason: credentialData["bcscReason"] as? String
      )

      // Set optional fields
      if let lastUsedTimestamp = credentialData["lastUsed"] as? Double {
        credential.lastUsed = Date(timeIntervalSince1970: lastUsedTimestamp)
      }
      if let updatedTimestamp = credentialData["updatedDate"] as? Double {
        credential.updatedDate = Date(timeIntervalSince1970: updatedTimestamp)
      }
      if let bcscStatusTimestamp = credentialData["bcscStatusDate"] as? Double {
        credential.bcscStatusDate = Date(timeIntervalSince1970: bcscStatusTimestamp)
      }
      if let bcscEventTimestamp = credentialData["bcscEventDate"] as? Double {
        credential.bcscEventDate = Date(timeIntervalSince1970: bcscEventTimestamp)
      }
      credential.devicesCount = credentialData["devicesCount"] as? Int
      credential.maxDevices = credentialData["maxDevices"] as? Int
      credential.cardType = credentialData["cardType"] as? String
      credential.accountType = credentialData["accountType"] as? String
      credential.acr = credentialData["acr"] as? Int
      credential.cardExpiry = credentialData["cardExpiry"] as? String
      credential.cardExpiryDateString = credentialData["cardExpiryDateString"] as? String
      credential.cardExpiryWarningText = credentialData["cardExpiryWarningText"] as? String
      credential.hasShownExpiryAlert = credentialData["hasShownExpiryAlert"] as? Bool ?? false
      credential.hasShownFeedbackAlert = credentialData["hasShownFeedbackAlert"] as? Bool ?? false
      credential.accessTokenIDs = credentialData["accessTokenIDs"] as? [String]
      credential.refreshTokenIDs = credentialData["refreshTokenIDs"] as? [String]
      credential.clientID = credentialData["clientID"] as? String

      // Set credential in ClientRegistration
      clientRegistration.credential = credential

      // Get account to find issuer for dictionary key
      guard let account: Account = storage.readData(
        file: AccountFiles.accountMetadata,
        pathDirectory: FileManager.SearchPathDirectory.applicationSupportDirectory
      )
      else {
        reject("E_ACCOUNT_NOT_FOUND", "Account not found", nil)
        return
      }

      let clientRegistrationsDict = [account.issuer: clientRegistration]

      let archiver = NSKeyedArchiver(requiringSecureCoding: false)
      archiver.setClassName(
        "\(storage.nativeModuleName).ClientRegistration", for: ClientRegistration.self
      )
      archiver.setClassName("\(storage.nativeModuleName).Credential", for: Credential.self)
      archiver.encode(clientRegistrationsDict, forKey: NSKeyedArchiveRootObjectKey)
      archiver.finishEncoding()

      try archiver.encodedData.write(to: fileUrl)

      logger.log("setCredential: Successfully saved credential")
      resolve(true)
    } catch {
      reject("E_SAVE_FAILED", "Failed to save credential: \\(error.localizedDescription)", error)
    }
  }

  /**
   * Deletes credential information from native storage.
   * This effectively marks the account as not verified
   */
  func deleteCredential(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      guard let accountID = StorageService().currentAccountID else {
        logger.log("deleteCredential: No current account ID found")
        resolve(true)
        return
      }

      let storage = StorageService()
      let rootDirectoryURL = try FileManager.default.url(
        for: defaultSearchPathDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let fileUrl =
        rootDirectoryURL
          .appendingPathComponent(storage.basePath)
          .appendingPathComponent(accountID)
          .appendingPathComponent(AccountFiles.clientRegistration.rawValue)

      guard FileManager.default.fileExists(atPath: fileUrl.path) else {
        logger.log("deleteCredential: ClientRegistration file does not exist")
        resolve(true)
        return
      }

      // Load existing ClientRegistration dictionary
      let data = try Data(contentsOf: fileUrl)
      let unarchiver = try NSKeyedUnarchiver(forReadingFrom: data)
      unarchiver.requiresSecureCoding = false

      registerV3ClassNames(for: ClientRegistration.self)
      registerV3ClassNames(for: Credential.self)

      let rootObject = try unarchiver.decodeTopLevelObject(forKey: NSKeyedArchiveRootObjectKey)

      guard let clientRegistrationsDict = rootObject as? [String: ClientRegistration],
            let issuer = clientRegistrationsDict.keys.first,
            let clientRegistration = clientRegistrationsDict[issuer]
      else {
        logger.log("deleteCredential: Could not decode ClientRegistration dictionary")
        resolve(true)
        return
      }

      // Remove credential from ClientRegistration
      clientRegistration.credential = nil

      // Save updated dictionary
      let updatedDict = [issuer: clientRegistration]
      let archiver = NSKeyedArchiver(requiringSecureCoding: false)
      archiver.setClassName(
        "\(storage.nativeModuleName).ClientRegistration", for: ClientRegistration.self
      )
      archiver.setClassName("\(storage.nativeModuleName).Credential", for: Credential.self)
      archiver.encode(updatedDict, forKey: NSKeyedArchiveRootObjectKey)
      archiver.finishEncoding()

      try archiver.encodedData.write(to: fileUrl)

      logger.log("deleteCredential: Successfully removed credential from ClientRegistration")
      resolve(true)
    } catch {
      reject(
        "E_DELETE_FAILED", "Failed to delete credential: \\(error.localizedDescription)", error
      )
    }
  }

  /**
   * Checks if a credential exists without retrieving it.
   * Useful for quick verification status checks
   */
  func hasCredential(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      guard let accountID = StorageService().currentAccountID else {
        logger.log("hasCredential: No current account ID found")
        resolve(false)
        return
      }

      let storage = StorageService()
      let rootDirectoryURL = try FileManager.default.url(
        for: defaultSearchPathDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let fileUrl =
        rootDirectoryURL
          .appendingPathComponent(storage.basePath)
          .appendingPathComponent(accountID)
          .appendingPathComponent(AccountFiles.clientRegistration.rawValue)

      guard FileManager.default.fileExists(atPath: fileUrl.path) else {
        logger.log("hasCredential: ClientRegistration file does not exist")
        resolve(false)
        return
      }

      let data = try Data(contentsOf: fileUrl)
      let unarchiver = try NSKeyedUnarchiver(forReadingFrom: data)
      registerV3ClassNames(for: ClientRegistration.self)
      registerV3ClassNames(for: Credential.self)

      guard let clientRegistration = unarchiver.decodeObject(
        of: ClientRegistration.self,
        forKey: NSKeyedArchiveRootObjectKey
      )
      else {
        logger.log("hasCredential: Could not decode ClientRegistration")
        reject("E_CHECK_FAILED", "Failed to decode ClientRegistration", nil)
        return
      }

      let hasCredential = clientRegistration.credential != nil
      logger.log("hasCredential: \\(hasCredential)")
      resolve(hasCredential)
    } catch {
      reject(
        "E_CHECK_FAILED", "Failed to check credential existence: \\(error.localizedDescription)",
        error
      )
    }
  }

  // MARK: - Native File Scan (Diagnostics)

  private func recursiveFileScan(at base: URL, relativeTo: URL) throws -> [String] {
    var results: [String] = []
    let enumerator = FileManager.default.enumerator(
      at: base,
      includingPropertiesForKeys: [.isDirectoryKey],
      options: [.skipsHiddenFiles]
    )

    while let fileURL = enumerator?.nextObject() as? URL {
      let relativePath = fileURL.path.replacingOccurrences(of: relativeTo.path + "/", with: "")
      let resourceValues = try fileURL.resourceValues(forKeys: [.isDirectoryKey])
      let isDirectory = resourceValues.isDirectory ?? false
      results.append(isDirectory ? "\(relativePath)/" : relativePath)
    }

    return results.sorted()
  }

  /// Scans the app's Application Support bundle directory and logs all files.
  /// Useful for diagnosing v3 vs v4 migration and file systems
  func getNativeFilesScan(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      let bundleID = Bundle.main.bundleIdentifier ?? "ca.bc.gov.iddev.servicescard"
      let rootDirectory = try FileManager.default.url(
        for: .applicationSupportDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let bundleDirectory = rootDirectory.appendingPathComponent(bundleID)

      var result: [String: Any] = [:]
      result["bundleID"] = bundleID
      result["bundleDirectory"] = bundleDirectory.path
      let bundleExists = FileManager.default.fileExists(atPath: bundleDirectory.path)
      result["bundleDirectoryExists"] = bundleExists

      if bundleExists {
        let allFiles = try recursiveFileScan(at: bundleDirectory, relativeTo: bundleDirectory)
        result["files"] = allFiles
        result["fileCount"] = allFiles.count
        logger.log("[Native File Scan] Found \(allFiles.count) files/directories")
        #if DEBUG
          // Log each file/directory only in debug builds to avoid leaking sensitive paths
          // and to reduce logging overhead in production.
          for file in allFiles {
            logger.log("[Native File Scan] \(file)")
          }
        #endif
      } else {
        result["files"] = []
        result["fileCount"] = 0
        logger.log("[Native File Scan] Bundle directory does not exist")
      }

      resolve(result)
    } catch {
      reject("E_NATIVE_FILE_SCAN_FAILED", "Failed to scan native files: \(error.localizedDescription)", error)
    }
  }

  // MARK: - Saved Services (Client Metadata) Storage

  /// Gets saved services (client metadata) from native storage.
  /// Reads the client_metadata file using ClientMetadataArchiver for v3-compatible decoding.
  func getSavedServices(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject _: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()

    guard let accountID = storage.currentAccountID else {
      logger.log("getSavedServices: No account ID, returning empty array")
      resolve([])
      return
    }

    do {
      let rootDirectoryURL = try FileManager.default.url(
        for: defaultSearchPathDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let fileUrl = rootDirectoryURL
        .appendingPathComponent(storage.basePath)
        .appendingPathComponent(accountID)
        .appendingPathComponent(AccountFiles.clientMetadata.rawValue)

      guard FileManager.default.fileExists(atPath: fileUrl.path) else {
        logger.log("getSavedServices: client_metadata file not found, returning empty array")
        resolve([])
        return
      }

      let data = try Data(contentsOf: fileUrl)
      let archiver = ClientMetadataArchiver()

      guard let model = archiver.decode(from: data) else {
        logger.log("getSavedServices: Failed to decode client_metadata, returning empty array")
        resolve([])
        return
      }

      let services = (model.clients ?? []).map { $0.toDictionary() }
      logger.log("getSavedServices: Read \(services.count) services from client_metadata")
      resolve(services)
    } catch {
      logger.error("getSavedServices: Error reading client_metadata: \(error)")
      resolve([])
    }
  }

  /// Saves services (client metadata) to native storage using v3-compatible NSKeyedArchiver format.
  func setSavedServices(
    _ services: NSArray,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()

    guard let accountID = storage.currentAccountID else {
      reject("E_NO_ACCOUNT", "No account ID available", nil)
      return
    }

    do {
      let clients: [MetadataClients] = (services as? [[String: Any]] ?? []).map {
        MetadataClients.fromDictionary($0)
      }
      let model = ClientMetadataResponseModel(clients: clients)
      let archiver = ClientMetadataArchiver()

      guard let encodedData = archiver.encode(model) else {
        reject("E_ENCODE_FAILED", "Failed to encode client metadata", nil)
        return
      }

      let rootDirectoryURL = try FileManager.default.url(
        for: defaultSearchPathDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let directoryUrl = rootDirectoryURL
        .appendingPathComponent(storage.basePath)
        .appendingPathComponent(accountID)
      let fileUrl = directoryUrl.appendingPathComponent(AccountFiles.clientMetadata.rawValue)

      if !FileManager.default.fileExists(atPath: directoryUrl.path) {
        try FileManager.default.createDirectory(
          at: directoryUrl,
          withIntermediateDirectories: true,
          attributes: nil
        )
      }

      try encodedData.write(to: fileUrl, options: [.atomic])
      logger.log("setSavedServices: Successfully saved \(clients.count) services to client_metadata")
      resolve(true)
    } catch {
      reject("E_SAVE_FAILED", "Failed to save client metadata: \(error.localizedDescription)", error)
    }
  }

  /// Deletes the client_metadata file from native storage.
  func deleteSavedServices(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let storage = StorageService()

    guard let accountID = storage.currentAccountID else {
      resolve(true)
      return
    }

    do {
      let rootDirectoryURL = try FileManager.default.url(
        for: defaultSearchPathDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: false
      )
      let fileUrl = rootDirectoryURL
        .appendingPathComponent(storage.basePath)
        .appendingPathComponent(accountID)
        .appendingPathComponent(AccountFiles.clientMetadata.rawValue)

      if FileManager.default.fileExists(atPath: fileUrl.path) {
        try FileManager.default.removeItem(at: fileUrl)
        logger.log("deleteSavedServices: Deleted client_metadata file")
      }

      resolve(true)
    } catch {
      reject("E_DELETE_FAILED", "Failed to delete client metadata: \(error.localizedDescription)", error)
    }
  }

  func isThirdPartyKeyboardActive(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject _: @escaping RCTPromiseRejectBlock
  ) {
    // iOS doesn't provide a public API to reliably detect third party keyboards
    // returning false to not interrupt the user
    resolve(false)
  }

  func openKeyboardSelector(resolve: @escaping RCTPromiseResolveBlock, _: @escaping RCTPromiseRejectBlock) {
    // iOS doesn't provide a public API to open the keyboard selector
    // resolve immediately
    logger.log("openKeyboardSelector: Unsupported on iOS")
    resolve(nil)
  }

  func moveAppToBackground(
    _ resolve: @escaping RCTPromiseResolveBlock, reject _: @escaping RCTPromiseRejectBlock
  ) {
    // iOS doesn't provide a public API to background the app
    logger.log("moveAppToBackground: Unsupported on iOS")
    resolve(nil)
  }

  func isBluetoothAudioConnected(
    _ resolve: @escaping RCTPromiseResolveBlock, reject _: @escaping RCTPromiseRejectBlock
  ) {
    // Bluetooth audio detection is not implemented on iOS yet, null means unknown
    logger.log("isBluetoothAudioConnected: Not implemented yet on iOS")
    resolve(nil)
  }

  // Support for the new architecture (Fabric)
  #if RCT_NEW_ARCH_ENABLED
    @objc
    class func moduleName() -> String! {
      return "BcscCore"
    }
  #endif
}
