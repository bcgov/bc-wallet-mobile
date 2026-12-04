@testable import BcscCoreTestable
import XCTest

/// `RegistrationKey` picks the key a registration carries. It must pick the key signing uses, generate one only when
/// none can be read, reject with the codes registration has always used, and encode `n` and `e` as iOS always has.
final class RegistrationKeyTests: XCTestCase {
  private final class MockKeyPairManager: KeyPairManagerProtocol {
    var keys: [PrivateKeyInfo] = []
    var findAllError: Error?
    /// Keys after generation, for the inventory a rejection reports
    var keysAfterGeneration: [PrivateKeyInfo]?
    var keyPairs: [String: Result < (public: SecKey, private: SecKey), Error>] = [:]
    private(set) var requestedTags: [String] = []

    func findAllPrivateKeys() throws -> [PrivateKeyInfo] {
      if let findAllError {
        throw findAllError
      }
      return keys
    }

    func getKeyPair(with label: String) throws -> (public: SecKey, private: SecKey) {
      requestedTags.append(label)
      guard let result = keyPairs[label] else {
        throw KeychainError.keyNotExists
      }
      return try result.get()
    }

    func deleteKey(withLabel _: String) -> Bool {
      false
    }

    func findPrivateKey(with _: String) -> PrivateKeyInfo? {
      nil
    }

    func generateKeyPair(withLabel _: String, keyType _: KeyType, keySize _: Int) throws
      -> (public: SecKey, private: SecKey)
    {
      throw KeychainError.keyGenError
    }

    func keyPairExists(with _: String) throws -> Bool {
      false
    }

    func keychainCensus() -> [String: Any] {
      [:]
    }
  }

  private var keyPairManager = MockKeyPairManager()
  private var generateError: Error?
  private var generateCount = 0

  override func setUp() {
    keyPairManager = MockKeyPairManager()
    generateError = nil
    generateCount = 0
  }

  // MARK: - Fixtures

  /// In-memory RSA pair; never written to the keychain.
  private func makeRSAKeyPair() throws -> (public: SecKey, private: SecKey) {
    let attributes: [String: Any] = [
      kSecAttrKeyType as String: kSecAttrKeyTypeRSA,
      kSecAttrKeySizeInBits as String: 2048,
      kSecPrivateKeyAttrs as String: [kSecAttrIsPermanent as String: false],
    ]
    var error: Unmanaged<CFError>?
    let privateKey = try XCTUnwrap(SecKeyCreateRandomKey(attributes as CFDictionary, &error))
    let publicKey = try XCTUnwrap(SecKeyCopyPublicKey(privateKey))
    return (publicKey, privateKey)
  }

  private func keyInfo(tag: String, created: Date = Date(timeIntervalSince1970: 1000)) -> PrivateKeyInfo {
    PrivateKeyInfo(keyType: .RSA, keySize: 2048, tag: tag, created: created)
  }

  private func registrationKey(exportPublicKey: @escaping (SecKey) -> Data? = {
    SecKeyCopyExternalRepresentation($0, nil) as Data?
  }) -> RegistrationKey {
    RegistrationKey(
      keyPairManager: keyPairManager,
      generateKey: { [self] in
        generateCount += 1
        // The keychain as it is after the attempt, even a failed one
        if let keysAfterGeneration = keyPairManager.keysAfterGeneration {
          keyPairManager.keys = keysAfterGeneration
        }
        if let generateError {
          throw generateError
        }
        return "generated"
      },
      exportPublicKey: exportPublicKey
    )
  }

  private func publicInfo() -> Result<[String: String], Error> {
    Result { try registrationKey().publicInfo() }
  }

  private func rejection(_ result: Result<[String: String], Error>, file: StaticString = #filePath, line: UInt = #line)
    throws -> DiagnosticRejection
  {
    guard case let .failure(error) = result else {
      XCTFail("expected a rejection, got a key", file: file, line: line)
      throw XCTSkip()
    }
    return try XCTUnwrap(error as? DiagnosticRejection, "threw \(type(of: error))", file: file, line: line)
  }

  // MARK: - Choosing the key

  func testUsesTheNewestKeyWithoutGeneratingOne() throws {
    keyPairManager.keys = [
      keyInfo(tag: "old", created: Date(timeIntervalSince1970: 1000)),
      keyInfo(tag: "newest", created: Date(timeIntervalSince1970: 3000)),
      keyInfo(tag: "middle", created: Date(timeIntervalSince1970: 2000)),
    ]
    keyPairManager.keyPairs["newest"] = try .success(makeRSAKeyPair())

    let info = try publicInfo().get()

    XCTAssertEqual(info["id"], "newest")
    XCTAssertEqual(keyPairManager.requestedTags, ["newest"])
    XCTAssertEqual(generateCount, 0)
  }

  func testEncodesNAndEAsStandardBase64OfTheDERIntegers() throws {
    keyPairManager.keys = [keyInfo(tag: "k")]
    keyPairManager.keyPairs["k"] = try .success(makeRSAKeyPair())

    let info = try publicInfo().get()

    // Data(base64Encoded:) accepts only the padded standard alphabet, so base64url would fail here
    let modulus = try XCTUnwrap(Data(base64Encoded: XCTUnwrap(info["n"])))
    XCTAssertEqual(modulus.count, 257, "a 2048-bit modulus plus the DER sign byte")
    XCTAssertEqual(modulus.first, 0x00)
    XCTAssertEqual(info["e"], "AQAB")
  }

  func testGeneratesTheFirstKeyWhenThereIsNone() throws {
    keyPairManager.keyPairs["generated"] = try .success(makeRSAKeyPair())

    let info = try publicInfo().get()

    XCTAssertEqual(info["id"], "generated")
    XCTAssertEqual(generateCount, 1)
  }

  func testReplacesANewestKeyThatCannotBeRead() throws {
    keyPairManager.keys = [keyInfo(tag: "unreadable")]
    keyPairManager.keyPairs["unreadable"] = .failure(KeychainError.unexpectedStatus(errSecDecode))
    keyPairManager.keyPairs["generated"] = try .success(makeRSAKeyPair())

    let info = try publicInfo().get()

    XCTAssertEqual(info["id"], "generated")
    XCTAssertEqual(keyPairManager.requestedTags, ["unreadable", "generated"])
    XCTAssertEqual(generateCount, 1)
  }

  // MARK: - Rejections

  func testNeverReplacesTheNewestKeyWhileTheKeychainIsLocked() throws {
    keyPairManager.keys = [keyInfo(tag: "newest")]
    keyPairManager.keyPairs["newest"] = .failure(KeychainError.keychainUnavailable(errSecInteractionNotAllowed))

    let rejection = try rejection(publicInfo())

    XCTAssertEqual(rejection.code, "E_120_KEYCHAIN_UNAVAILABLE_ERROR")
    XCTAssertEqual(rejection.site, "getRegistrationKey.retrieve_latest")
    XCTAssertEqual(rejection.diagnostics["osStatus"] as? Int, Int(errSecInteractionNotAllowed))
    XCTAssertEqual(rejection.diagnostics["keyCount"] as? Int, 1)
    XCTAssertEqual(generateCount, 0)
  }

  func testListingFailuresRejectAtListKeysWithoutAKeyCount() throws {
    for (error, code) in [
      (KeychainError.keychainUnavailable(errSecInteractionNotAllowed), "E_120_KEYCHAIN_UNAVAILABLE_ERROR"),
      (KeychainError.unexpectedStatus(errSecDecode), "E_KEYSTORE_ERROR"),
    ] {
      keyPairManager.findAllError = error

      let rejection = try rejection(publicInfo())

      XCTAssertEqual(rejection.code, code)
      XCTAssertEqual(rejection.site, "getRegistrationKey.list_keys")
      XCTAssertNil(rejection.diagnostics["keyCount"], "an unreadable keychain is not an empty one")
      XCTAssertEqual(generateCount, 0)
    }
  }

  func testFirstKeyGenerationFailuresKeepTheirCodes() throws {
    for (error, code) in [
      (KeychainError.keyAlreadyExists, "E_120_KEYCHAIN_KEY_EXISTS_ERROR"),
      (KeychainError.keyNotExists, "E_120_KEYCHAIN_KEY_DOESNT_EXIST_ERROR"),
      (KeychainError.keychainUnavailable(errSecInteractionNotAllowed), "E_120_KEYCHAIN_UNAVAILABLE_ERROR"),
      (KeychainError.keyGenError, "E_120_KEYCHAIN_KEY_GENERATION_ERROR"),
      (KeychainError.unexpectedStatus(errSecParam), "E_120_KEYCHAIN_KEY_GENERATION_ERROR"),
      (NSError(domain: "test", code: 1), "E_120_KEYCHAIN_KEY_GENERATION_ERROR"),
    ] as [(Error, String)] {
      generateError = error

      let rejection = try rejection(publicInfo())

      XCTAssertEqual(rejection.code, code, "\(error)")
      XCTAssertEqual(rejection.site, "getRegistrationKey.generate_new")
      XCTAssertEqual(rejection.diagnostics["keyCount"] as? Int, 0)
    }
  }

  func testAGeneratedFirstKeyThatCannotBeReadRejectsAtRetrieveGenerated() throws {
    for (error, code) in [
      (KeychainError.keyNotExists, "E_120_KEYCHAIN_KEY_DOESNT_EXIST_ERROR"),
      (KeychainError.keychainUnavailable(errSecInteractionNotAllowed), "E_120_KEYCHAIN_UNAVAILABLE_ERROR"),
    ] {
      keyPairManager.keys = []
      keyPairManager.keysAfterGeneration = [keyInfo(tag: "generated")]
      keyPairManager.keyPairs["generated"] = .failure(error)

      let rejection = try rejection(publicInfo())

      XCTAssertEqual(rejection.code, code)
      XCTAssertEqual(rejection.site, "getRegistrationKey.retrieve_generated")
      XCTAssertEqual(rejection.diagnostics["keyCount"] as? Int, 1, "the keys after generation")
    }
  }

  func testReplacementFailuresKeepTheirCodes() throws {
    for (error, code) in [
      (KeychainError.keyNotExists, "E_120_KEYCHAIN_KEY_DOESNT_EXIST_ERROR"),
      (KeychainError.keyAlreadyExists, "E_120_KEYCHAIN_KEY_GENERATION_ERROR"),
      (KeychainError.keyGenError, "E_120_KEYCHAIN_KEY_GENERATION_ERROR"),
    ] {
      keyPairManager.keys = [keyInfo(tag: "unreadable")]
      keyPairManager.keyPairs["unreadable"] = .failure(KeychainError.unexpectedStatus(errSecDecode))
      generateError = error

      let rejection = try rejection(publicInfo())

      XCTAssertEqual(rejection.code, code, "\(error)")
      XCTAssertEqual(rejection.site, "getRegistrationKey.generate_replacement")
    }
  }

  func testAReplacementBlockedByALockedKeychainReportsTheKeysFromBefore() throws {
    keyPairManager.keys = [keyInfo(tag: "unreadable"), keyInfo(tag: "older", created: Date(timeIntervalSince1970: 1))]
    keyPairManager.keyPairs["unreadable"] = .failure(KeychainError.keyNotExists)
    keyPairManager.keysAfterGeneration = []
    generateError = KeychainError.keychainUnavailable(errSecInteractionNotAllowed)

    let rejection = try rejection(publicInfo())

    XCTAssertEqual(rejection.code, "E_120_KEYCHAIN_UNAVAILABLE_ERROR")
    XCTAssertEqual(rejection.site, "getRegistrationKey.generate_replacement")
    XCTAssertEqual(rejection.diagnostics["keyCount"] as? Int, 2)
  }

  func testExportFailuresRejectAtExportKey() throws {
    keyPairManager.keys = [keyInfo(tag: "k")]
    keyPairManager.keyPairs["k"] = try .success(makeRSAKeyPair())

    for (exported, code) in [
      (nil, "E_KEY_DATA_EXTRACTION_FAILED"),
      (Data([0x01, 0x02]), "E_KEY_COMPONENT_PARSING_FAILED"),
    ] as [(Data?, String)] {
      let result = Result { try registrationKey(exportPublicKey: { _ in exported }).publicInfo() }

      let rejection = try rejection(result)

      XCTAssertEqual(rejection.code, code)
      XCTAssertEqual(rejection.site, "getRegistrationKey.export_key")
    }
  }

  func testRejectionsNeverCarryAKeyTag() throws {
    let tag = "https://idsit.gov.bc.ca/device/0B7C3E2A-5F4D-4C1E-9A8B-7D6E5F4C3B2A/1"
    keyPairManager.keys = [keyInfo(tag: tag)]
    keyPairManager.keyPairs[tag] = .failure(KeychainError.keychainUnavailable(errSecInteractionNotAllowed))

    let nsError = try rejection(publicInfo()).nsError

    for value in nsError.userInfo.values {
      XCTAssertFalse("\(value)".contains("0B7C3E2A"), "\(value)")
    }
  }
}
