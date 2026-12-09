//
//  RegistrationKey.swift
//  bc-services-card
//
//  The device key a registration carries, kept free of React Native so it can be unit tested.
//  BcscCore.getRegistrationKey wraps it.
//

import Foundation
import Security

/// Finds the key a registration carries: the newest device key, or a new one when there is none or the newest can't
/// be read. Failures throw a `DiagnosticRejection` with the E_120_* codes registration has always used, at site
/// `getRegistrationKey.<stage>`: list_keys, retrieve_latest, generate_replacement, generate_new, retrieve_generated,
/// export_key.
struct RegistrationKey {
  static let method = "getRegistrationKey"

  private enum Code {
    static let unavailable = "E_120_KEYCHAIN_UNAVAILABLE_ERROR"
    static let keyExists = "E_120_KEYCHAIN_KEY_EXISTS_ERROR"
    static let keyMissing = "E_120_KEYCHAIN_KEY_DOESNT_EXIST_ERROR"
    static let generation = "E_120_KEYCHAIN_KEY_GENERATION_ERROR"
  }

  private static let logger = AppLogger(
    subsystem: Bundle.main.bundleIdentifier ?? "ca.bc.gov.id.servicescard", category: "RegistrationKey"
  )

  let keyPairManager: KeyPairManagerProtocol
  /// Generates a key pair and returns its tag
  let generateKey: () throws -> String
  /// A public key's PKCS #1 DER. The app's copy goes through the keychain, so tests pass their own.
  var exportPublicKey: (SecKey) -> Data? = RSAUtil.secKeyRefToData(inputKey:)

  /// The key's tag as `id`, with `n` and `e` as iOS has always sent them: standard base64 of the DER integers,
  /// so `n` keeps its leading zero byte.
  func publicInfo() throws -> [String: String] {
    let key = try select()

    guard let keyData = exportPublicKey(key.publicKey) else {
      throw DiagnosticRejection(
        code: "E_KEY_DATA_EXTRACTION_FAILED", message: "Failed to export the public key.", site: site("export_key")
      )
    }
    guard let (modulus, exponent) = RSAUtil.splitIntoComponents(keyData: keyData) else {
      throw DiagnosticRejection(
        code: "E_KEY_COMPONENT_PARSING_FAILED", message: "Failed to parse the public key's RSA components.",
        site: site("export_key")
      )
    }

    return ["id": key.tag, "n": modulus.base64EncodedString(), "e": exponent.base64EncodedString()]
  }

  private func select() throws -> (tag: String, publicKey: SecKey) {
    let keys: [PrivateKeyInfo]
    do {
      keys = try keyPairManager.findAllPrivateKeys()
    } catch {
      throw rejection(
        code: Self.isUnavailable(error) ? Code.unavailable : "E_KEYSTORE_ERROR",
        message: "Failed to list the device keys.", stage: "list_keys", error: error, keys: nil
      )
    }

    guard let newest = keys.sorted(by: { $0.created > $1.created }).first else {
      return try generateFirst()
    }

    do {
      return try (newest.tag, keyPairManager.getKeyPair(with: newest.tag).public)
    } catch let KeychainError.keychainUnavailable(status) {
      // The key may well exist: never replace it while the keychain is locked
      throw rejection(
        code: Code.unavailable, message: "Keychain unavailable while reading the newest key.",
        stage: "retrieve_latest", error: KeychainError.keychainUnavailable(status), keys: keys
      )
    } catch {
      // Missing or unreadable. The registration replaces the server's keys with the new one, and key recovery
      // prunes it if the request fails.
      Self.logger.warning("\(Self.method): newest key unreadable (\(type(of: error))); generating a replacement")
      return try generateReplacement(keys: keys)
    }
  }

  private func generateFirst() throws -> (tag: String, publicKey: SecKey) {
    let tag: String
    do {
      tag = try generateKey()
    } catch {
      throw rejection(
        code: Self.firstKeyGenerationCode(error), message: "Failed to generate a key pair.",
        stage: "generate_new", error: error, keys: []
      )
    }

    do {
      return try (tag, keyPairManager.getKeyPair(with: tag).public)
    } catch {
      throw rejection(
        code: Self.isUnavailable(error) ? Code.unavailable : Code.keyMissing,
        message: "Failed to read the newly generated key.", stage: "retrieve_generated", error: error,
        keys: keysAfterGeneration()
      )
    }
  }

  private func generateReplacement(keys: [PrivateKeyInfo]) throws -> (tag: String, publicKey: SecKey) {
    do {
      let tag = try generateKey()
      return try (tag, keyPairManager.getKeyPair(with: tag).public)
    } catch let KeychainError.keychainUnavailable(status) {
      // Listing now would return no keys, so report the keys from before
      throw rejection(
        code: Code.unavailable, message: "Keychain unavailable while replacing an unreadable key.",
        stage: "generate_replacement", error: KeychainError.keychainUnavailable(status), keys: keys
      )
    } catch KeychainError.keyNotExists {
      throw rejection(
        code: Code.keyMissing, message: "The replacement key was generated but could not be read.",
        stage: "generate_replacement", error: KeychainError.keyNotExists, keys: keysAfterGeneration()
      )
    } catch {
      throw rejection(
        code: Code.generation, message: "Failed to generate a replacement key.",
        stage: "generate_replacement", error: error, keys: keysAfterGeneration()
      )
    }
  }

  /// Codes the first key's generation has always used
  private static func firstKeyGenerationCode(_ error: Error) -> String {
    guard let keychainError = error as? KeychainError else {
      return Code.generation
    }
    switch keychainError {
    case .keyAlreadyExists:
      return Code.keyExists
    case .keyNotExists:
      return Code.keyMissing
    case .keychainUnavailable:
      return Code.unavailable
    case .keyGenError, .unexpectedStatus:
      return Code.generation
    }
  }

  private static func isUnavailable(_ error: Error) -> Bool {
    if case KeychainError.keychainUnavailable = error {
      return true
    }
    return false
  }

  /// Best effort: runs while a rejection is being built, so it must not throw
  private func keysAfterGeneration() -> [PrivateKeyInfo] {
    (try? keyPairManager.findAllPrivateKeys()) ?? []
  }

  private func site(_ stage: String) -> String {
    "\(Self.method).\(stage)"
  }

  /// Key count and creation dates when the keys are known. Never tags: they are identifiers.
  private func rejection(
    code: String, message: String, stage: String, error: Error, keys: [PrivateKeyInfo]?
  ) -> DiagnosticRejection {
    var diagnostics = SigningDiagnostics.errorDiagnostics(error)
    if let keys {
      diagnostics["keyCount"] = keys.count
      diagnostics["keyCreated"] = SigningDiagnostics.keyCreatedDates(keys)
    }
    return DiagnosticRejection(
      code: code, message: message, site: site(stage), error: error, diagnostics: diagnostics
    )
  }
}
