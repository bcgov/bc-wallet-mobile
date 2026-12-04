//
//  KeyPairManager.swift
//  bc-services-card
//
//  Created by marcosc on 2017-12-22.
//  Copyright © 2017 Province of British Columbia. All rights reserved.
//

import Foundation
import Security

enum KeychainError: Error, LocalizedError {
  case keyAlreadyExists
  case keyNotExists
  case keyGenError
  /// The keychain cannot be read right now (device locked, auth failure,
  /// service unavailable) — the key may well exist. Transient; retryable.
  case keychainUnavailable(OSStatus)
  /// Any other SecItemCopyMatching failure.
  case unexpectedStatus(OSStatus)

  /// LocalizedError (not a plain computed property) so the message survives
  /// access through the `Error` existential, e.g. in `error.localizedDescription`
  /// interpolations at the React Native reject sites.
  var errorDescription: String? {
    switch self {
    case .keyAlreadyExists:
      return "key already exists in the keychain"
    case .keyNotExists:
      return "key does not exist in the keychain"
    case .keyGenError:
      return "key pair generation failed"
    case let .keychainUnavailable(status):
      return "keychain is temporarily unavailable (OSStatus \(status))"
    case let .unexpectedStatus(status):
      return "keychain lookup failed with unexpected OSStatus \(status)"
    }
  }
}

enum KeySize {
  static let max = 4096
}

struct KeyType {
  let name: String
  let kSecAttrKeyType: CFString
  static let EC = KeyType(name: "EC", kSecAttrKeyType: kSecAttrKeyTypeEC)
  static let ECSECPR = KeyType(name: "ECSECPrimeRandom", kSecAttrKeyType: kSecAttrKeyTypeECSECPrimeRandom)
  static let RSA = KeyType(name: "RSA", kSecAttrKeyType: kSecAttrKeyTypeRSA)
}

struct PrivateKeyInfo {
  let keyType: KeyType
  let keySize: Int
  let tag: String
  let created: Date
}

protocol KeyPairManagerProtocol {
  func deleteKey(withLabel label: String) -> Bool
  func findAllPrivateKeys() throws -> [PrivateKeyInfo]
  func findPrivateKey(with label: String) -> PrivateKeyInfo?
  func generateKeyPair(withLabel label: String, keyType: KeyType, keySize: Int) throws
    -> (public: SecKey, private: SecKey)
  func getKeyPair(with label: String) throws -> (public: SecKey, private: SecKey)
  func keyPairExists(with label: String) throws -> Bool
  /// What the keychain holds, for a rejection when signing finds no usable key. See `KeychainCensus`.
  func keychainCensus() -> [String: Any]
}

/**
 Creates and manages keys in the KeyChain.

 You can create new keys with a `label` that can be used to find and retrieve the keypair later.
 ````
    let kpm = KeyPairManager()
    let (pub, priv) = try kpm.generateRandomKeyPair(withLabel: "mylabel2")
 ````
 */
class KeyPairManager: KeyPairManagerProtocol {
  private let log = AppLogger(
    subsystem: Bundle.main.bundleIdentifier ?? "ca.bc.gov.id.servicescard", category: "KeyPairManager"
  )

  /**
   Returns true if a public / private key pair in the KeyChain with the given `label` can be found.

   - Parameter label: The unique `kSecAttrApplicationTag` attribute used to find the key.

   - Throws: `KeychainError.keychainUnavailable` / `KeychainError.unexpectedStatus` when
             existence cannot be determined — only a definitive not-found returns false,
             so callers never mistake a locked keychain for a missing key.

   - Returns: true if the keypair can be found, false otherwise.
   */
  func keyPairExists(with label: String) throws -> Bool {
    do {
      _ = try findKey(withLabel: label)
      return true
    } catch KeychainError.keyNotExists {
      return false
    }
  }

  /**
   Find and return an existing public / private key pair in the KeyChain with the given `label`

   - Parameter label: The unique `kSecAttrApplicationTag` attribute used to retrieve the key.

   - Throws: `KeychainError.keyNotExists` if a key with the `label` parameter can not be found in the KeyChain

   - Returns: The public and private keys.

   */
  func getKeyPair(with label: String) throws -> (public: SecKey, private: SecKey) {
    let privateKey = try findKey(withLabel: label)
    guard let publicKey = SecKeyCopyPublicKey(privateKey) else {
      throw KeychainError.keyNotExists
    }

    return (publicKey, privateKey)
  }

  /**
   Find and return the PrivateKeyInfo for an existing key pair in the KeyChain with the given `label`

   - Parameter label: The unique `kSecAttrApplicationTag` attribute used to retrieve the key.

   - Returns: The PrivateKeyInfo for the key if found, nil otherwise

   */
  func findPrivateKey(with label: String) -> PrivateKeyInfo? {
    let query: NSDictionary = [
      kSecClass: kSecClassKey,
      kSecAttrIsPermanent: kCFBooleanTrue,
      kSecMatchLimit: kSecMatchLimitOne,
      kSecAttrLabel: label,
      kSecAttrApplicationTag: label.data(using: .utf8)!,
      kSecReturnRef: kCFBooleanFalse,
      kSecReturnData: kCFBooleanFalse,
      kSecReturnAttributes: kCFBooleanTrue,
      kSecReturnPersistentRef: kCFBooleanFalse,
    ]
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query, &result)
    guard status == errSecSuccess else {
      log.error("findPrivateKey: lookup for label '\(label)' failed with OSStatus \(status)")
      return nil
    }

    return Self.makePrivateKeyInfo(dictionary: result as! [String: Any])
  }

  /// Decodes an enumerated item, or returns nil to skip it. `KeychainCensus.decodeFailures` names what it rejects.
  static func makePrivateKeyInfo(dictionary: [String: Any]) -> PrivateKeyInfo? {
    guard let tagData = dictionary[kSecAttrApplicationTag as String] as? Data,
          let tag = String(data: tagData, encoding: .utf8),
          let keySize = dictionary[kSecAttrKeySizeInBits as String] as? Int,
          let created = dictionary[kSecAttrCreationDate as String] as? Date,
          let typ = dictionary[kSecAttrKeyType as String] as? Int,
          let keyType = (kSecAttrKeyTypeRSA as String) == String(typ) ? KeyType.RSA :
          (kSecAttrKeyTypeEC as String) == String(typ) ? KeyType.EC :
          (kSecAttrKeyTypeECSECPrimeRandom as String) == String(typ) ? KeyType.ECSECPR : nil
    else {
      return nil
    }
    return PrivateKeyInfo(keyType: keyType, keySize: keySize, tag: tag, created: created)
  }

  /**
   Find and return a list of all private keys in the KeyChain that have a kSecAttrApplicationTag

   - Throws: `KeychainError.keychainUnavailable` when the keychain cannot be read right now
             (device locked, auth failure, service unavailable); `KeychainError.unexpectedStatus`
             for any other enumeration failure. A definitive "no items" (`errSecItemNotFound`)
             is NOT an error — it's the normal fresh-install state — and returns an empty list.

   - Returns: A list of any found PrivateKeyInfo objects, empty if none were found

   */
  func findAllPrivateKeys() throws -> [PrivateKeyInfo] {
    var result: CFTypeRef?
    let status = SecItemCopyMatching(Self.privateKeyEnumerationQuery, &result)
    do {
      guard try KeyPairManager.shouldDecodeEnumerationResult(status: status) else {
        return []
      }
    } catch {
      log.error("findAllPrivateKeys: enumeration failed with OSStatus \(status)")
      throw error
    }

    guard let list = result as? [[String: Any]] else {
      log.error(
        "findAllPrivateKeys: SecItemCopyMatching returned success but result was not the expected [[String: Any]] shape"
      )
      throw KeychainError.unexpectedStatus(status)
    }
    var keys = [PrivateKeyInfo]()
    for dict in list {
      guard let pk = Self.makePrivateKeyInfo(dictionary: dict) else {
        log.warning("findAllPrivateKeys: skipping keychain item with missing or undecodable key attributes")
        continue
      }
      keys.append(pk)
    }
    return keys
  }

  /**
   Classifies a `SecItemCopyMatching` status from the "enumerate all private keys" query.

   A small, pure, unit-testable seam so the OSStatus → outcome mapping can be pinned without a
   live keychain (the entitlement-less SPM test runner can exercise this even though it can't
   exercise the keychain itself). Mirrors `findKey(withLabel:)`'s classification.

   - Returns: `true` when the caller should decode `result` as a list of key attributes,
              `false` when the query definitively found no items (fresh install, no keys yet).
   - Throws: `KeychainError.keychainUnavailable` when the keychain cannot be read right now,
             `KeychainError.unexpectedStatus` for any other failure.
   */
  static func shouldDecodeEnumerationResult(status: OSStatus) throws -> Bool {
    switch status {
    case errSecSuccess:
      return true
    case errSecItemNotFound:
      return false
    case errSecInteractionNotAllowed, errSecAuthFailed, errSecNotAvailable:
      throw KeychainError.keychainUnavailable(status)
    default:
      throw KeychainError.unexpectedStatus(status)
    }
  }

  /// The response-named key gets the first attempt; all other existing keys follow newest-first.
  /// The snapshot prevents keychain changes during a decrypt from changing the retry set.
  static func decryptKeyInfos(matching kid: String, in keys: [PrivateKeyInfo]) -> [PrivateKeyInfo] {
    let newestFirst = keys.sorted(by: { $0.created > $1.created })
    guard !kid.isEmpty, let match = newestFirst.first(where: { $0.tag == kid }) else {
      return newestFirst
    }
    return [match] + newestFirst.filter { $0.tag != match.tag }
  }

  func generateKeyPair(
    withLabel label: String,
    keyType: KeyType = KeyType.RSA,
    keySize: Int = 4096
  ) throws -> (public: SecKey, private: SecKey) {
    let pubKeyAttrs: NSDictionary = [
      kSecAttrLabel: "\(label)/pub",
      // kSecAttrApplicationTag: "\(label)/pub".data(using: .utf8)!,
      kSecAttrIsPermanent: kCFBooleanFalse,
    ]
    let privKeyAttrs: NSDictionary = [
      kSecAttrLabel: label,
      kSecAttrApplicationTag: label.data(using: .utf8)!,
      kSecAttrIsPermanent: kCFBooleanTrue,
    ]

    let parameters: NSDictionary = [
      kSecAttrKeyType: keyType.kSecAttrKeyType,
      kSecAttrKeySizeInBits: keySize,
      kSecPublicKeyAttrs: pubKeyAttrs,
      kSecPrivateKeyAttrs: privKeyAttrs,
    ]

    if try keyPairExists(with: label) {
      log.debug("generateKeyPair: key pair for label '\(label)' already exists, returning it")
      return try getKeyPair(with: label)
    }

    var publicKey: SecKey?
    var privateKey: SecKey?
    let status = SecKeyGeneratePair(parameters, &publicKey, &privateKey)
    if errSecSuccess != status {
      log.error("generateKeyPair: SecKeyGeneratePair for label '\(label)' failed with OSStatus \(status)")
      if status == errSecDuplicateItem {
        throw KeychainError.keyAlreadyExists
      }
      throw KeychainError.keyGenError
    }

    guard let publicKey = publicKey, let privateKey = privateKey else {
      log.error("generateKeyPair: SecKeyGeneratePair reported success but returned nil key(s) for label '\(label)'")
      throw KeychainError.keyGenError
    }

    return (publicKey, privateKey)
  }

  /**
    Delete the key with the given `label` if it exists.

    - Parameter label: The unique `kSecAttrApplicationTag` attribute used to find the key.

    - Returns: true if the key was deleted, false otherwise
   */
  func deleteKey(withLabel label: String) -> Bool {
    let query: NSDictionary = [kSecClass: kSecClassKey, kSecAttrApplicationTag: label.data(using: .utf8)!]
    let status = SecItemDelete(query)
    if status != errSecSuccess {
      log.error("deleteKey: delete for label '\(label)' failed with OSStatus \(status)")
    }
    return errSecSuccess == status
  }

  /**
    Locate the private key stored under `label`.

    Keys are created and discovered (`findAllPrivateKeys`) by `kSecAttrApplicationTag`,
    so the tag query is primary — a label-only query cannot see tag-only items and
    was the root of error 2603 (key discoverable by tag, unretrievable by label).
    The label query remains as a fallback for legacy items that predate tag+label
    parity.

    - Throws: `KeychainError.keyNotExists` when neither query matches,
              `KeychainError.keychainUnavailable` when the keychain cannot be read
              right now (device locked, auth failure, service unavailable),
              `KeychainError.unexpectedStatus` for any other failure.
   */
  private func findKey(withLabel label: String) throws -> SecKey {
    let baseQuery: [NSObject: Any] = [
      kSecClass: kSecClassKey,
      kSecAttrKeyClass: kSecAttrKeyClassPrivate,
      kSecAttrIsPermanent: true,
      kSecMatchLimit: kSecMatchLimitOne,
      kSecReturnRef: true,
    ]

    var tagQuery = baseQuery
    tagQuery[kSecAttrApplicationTag] = label.data(using: .utf8)!

    var result: CFTypeRef?
    var status = SecItemCopyMatching(tagQuery as CFDictionary, &result)
    if status == errSecItemNotFound {
      var labelQuery = baseQuery
      labelQuery[kSecAttrLabel] = label
      status = SecItemCopyMatching(labelQuery as CFDictionary, &result)
    }

    switch status {
    case errSecSuccess where result != nil:
      return (result as! SecKey)
    case errSecSuccess, errSecItemNotFound:
      log.error("findKey: no private key found for '\(label)' by tag or label")
      throw KeychainError.keyNotExists
    case errSecInteractionNotAllowed, errSecAuthFailed, errSecNotAvailable:
      log.error("findKey: keychain unavailable while looking up '\(label)' (OSStatus \(status))")
      throw KeychainError.keychainUnavailable(status)
    default:
      log.error("findKey: lookup for '\(label)' failed with OSStatus \(status)")
      throw KeychainError.unexpectedStatus(status)
    }
  }
}

// MARK: - Keychain census

extension KeyPairManager {
  /// The query `findAllPrivateKeys` runs: every permanent private key, with its attributes.
  static var privateKeyEnumerationQuery: NSDictionary {
    [
      kSecClass: kSecClassKey,
      kSecAttrKeyClass: kSecAttrKeyClassPrivate,
      kSecAttrIsPermanent: kCFBooleanTrue,
      kSecMatchLimit: kSecMatchLimitAll,
      kSecReturnRef: kCFBooleanFalse,
      kSecReturnData: kCFBooleanFalse,
      kSecReturnAttributes: kCFBooleanTrue,
      kSecReturnPersistentRef: kCFBooleanFalse,
    ]
  }

  /// Runs the signing query, then a wider one over every key-class item. The wider query includes
  /// iCloud-synchronizable items, which the signing query never returns.
  func keychainCensus() -> [String: Any] {
    KeychainCensus.summary(
      signing: Self.copyAllAttributes(Self.privateKeyEnumerationQuery),
      keyItems: Self.copyAllAttributes([
        kSecClass: kSecClassKey,
        kSecAttrSynchronizable: kSecAttrSynchronizableAny,
        kSecMatchLimit: kSecMatchLimitAll,
        kSecReturnAttributes: kCFBooleanTrue,
      ])
    )
  }

  private static func copyAllAttributes(_ query: NSDictionary) -> KeychainCensus.QueryResult {
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query, &result)
    return KeychainCensus.QueryResult(status: status, items: result as? [[String: Any]] ?? [])
  }
}

/// Describes the keychain for a rejection when signing finds no usable key, so a problem report can tell
/// "no key at all" from "a key the signing query skips or can't see". Attributes only: a tag holds a key ID
/// or a client ID, so it is reduced to its kind, and labels and key data are never read.
enum KeychainCensus {
  struct QueryResult {
    let status: OSStatus
    let items: [[String: Any]]
  }

  /// Caps the listed items so the bridge payload stays small. Items are newest first, so the cap drops the oldest.
  static let maxItems = 10

  static func summary(signing: QueryResult, keyItems: QueryResult) -> [String: Any] {
    let newestFirst = keyItems.items.sorted { (created($0) ?? .distantPast) > (created($1) ?? .distantPast) }
    return [
      "signingQuery": ["status": Int(signing.status), "count": signing.items.count],
      "keyItems": [
        "status": Int(keyItems.status),
        "count": keyItems.items.count,
        "items": newestFirst.prefix(maxItems).map(entry),
      ],
    ]
  }

  /// One item's attributes, and what makes `findAllPrivateKeys` skip it (`skipped` is empty when it decodes).
  static func entry(_ attributes: [String: Any]) -> [String: Any] {
    var entry: [String: Any] = [
      "class": keyClassName(attributes[kSecAttrKeyClass as String]),
      "type": keyTypeName(attributes[kSecAttrKeyType as String]),
      "tagKind": tagKind(attributes[kSecAttrApplicationTag as String]),
      "skipped": decodeFailures(attributes),
    ]
    entry["permanent"] = attributes[kSecAttrIsPermanent as String] as? Bool
    entry["size"] = attributes[kSecAttrKeySizeInBits as String] as? Int
    entry["created"] = created(attributes).map { ISO8601DateFormatter().string(from: $0) }
    entry["accessible"] = attributes[kSecAttrAccessible as String] as? String
    entry["accessGroup"] = attributes[kSecAttrAccessGroup as String] as? String
    entry["synchronizable"] = attributes[kSecAttrSynchronizable as String] as? Bool
    entry["tokenID"] = attributes[kSecAttrTokenID as String] as? String
    return entry
  }

  /// Each attribute that stops `KeyPairManager.makePrivateKeyInfo` decoding the item; empty when it decodes.
  static func decodeFailures(_ attributes: [String: Any]) -> [String] {
    var failures: [String] = []
    let tag = attributes[kSecAttrApplicationTag as String]
    if tag == nil {
      failures.append("tag-missing")
    } else if let tagData = tag as? Data {
      if String(data: tagData, encoding: .utf8) == nil {
        failures.append("tag-not-utf8")
      }
    } else {
      failures.append("tag-not-data")
    }
    if attributes[kSecAttrKeySizeInBits as String] as? Int == nil {
      failures.append("size-not-int")
    }
    if attributes[kSecAttrCreationDate as String] as? Date == nil {
      failures.append("created-not-date")
    }
    if let type = attributes[kSecAttrKeyType as String] as? Int {
      let supported = [kSecAttrKeyTypeRSA, kSecAttrKeyTypeEC, kSecAttrKeyTypeECSECPrimeRandom]
      if !supported.contains(where: { ($0 as String) == String(type) }) {
        failures.append("type-unsupported")
      }
    } else {
      failures.append("type-not-int")
    }
    return failures
  }

  /// What a tag looks like, never the tag: `key` (`<provider><UUID>/N`), `token` (`{clientID}/tokens/{type}/1`),
  /// `token-v3` (`{clientID}/{type}/1`), or `other`, `none`, `not-data`, `not-utf8`.
  static func tagKind(_ value: Any?) -> String {
    guard let value else {
      return "none"
    }
    guard let data = value as? Data else {
      return "not-data"
    }
    guard let tag = String(data: data, encoding: .utf8) else {
      return "not-utf8"
    }
    if tag.contains("/tokens/") {
      return "token"
    }
    if tag.range(of: #"/\d+/\d+$"#, options: .regularExpression) != nil {
      return "token-v3"
    }
    let uuidThenVersion = #"[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}/\d+$"#
    if tag.range(of: uuidThenVersion, options: .regularExpression) != nil {
      return "key"
    }
    return "other"
  }

  private static func created(_ attributes: [String: Any]) -> Date? {
    attributes[kSecAttrCreationDate as String] as? Date
  }

  /// `kSecAttrKeyClass` and `kSecAttrKeyType` come back as numbers; the constants are their string form.
  private static func keyClassName(_ value: Any?) -> String {
    guard let value else {
      return "missing"
    }
    let names = [
      kSecAttrKeyClassPrivate as String: "private",
      kSecAttrKeyClassPublic as String: "public",
      kSecAttrKeyClassSymmetric as String: "symmetric",
    ]
    return names["\(value)"] ?? "other(\(value))"
  }

  private static func keyTypeName(_ value: Any?) -> String {
    guard let value else {
      return "missing"
    }
    // kSecAttrKeyTypeEC is the same value as kSecAttrKeyTypeECSECPrimeRandom; a repeated literal key would trap
    let names = [kSecAttrKeyTypeRSA as String: "RSA", kSecAttrKeyTypeECSECPrimeRandom as String: "EC"]
    return names["\(value)"] ?? "other(\(value))"
  }
}
