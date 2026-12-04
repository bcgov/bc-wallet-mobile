@testable import BcscCoreTestable
import XCTest

/// `KeychainCensus` describes the keychain in a no-keys rejection (#5189). It must say why
/// `findAllPrivateKeys` skipped an item, exactly as `makePrivateKeyInfo` decides, and never carry a tag:
/// key tags hold key IDs and token tags hold client IDs.
final class KeychainCensusTests: XCTestCase {
  private let keyTag = "https://idsit.example/device/0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9/1"

  /// The attributes the keychain returns for a key the app generated.
  private func keyAttributes(created: Date = Date(timeIntervalSince1970: 1_700_000_000)) -> [String: Any] {
    [
      kSecAttrKeyClass as String: NSNumber(value: 1),
      kSecAttrIsPermanent as String: NSNumber(value: true),
      kSecAttrApplicationTag as String: Data(keyTag.utf8),
      kSecAttrLabel as String: keyTag,
      kSecAttrKeyType as String: NSNumber(value: 42),
      kSecAttrKeySizeInBits as String: NSNumber(value: 4096),
      kSecAttrCreationDate as String: created,
      kSecAttrAccessible as String: "ak",
      kSecAttrAccessGroup as String: "TEAMID.ca.bc.gov.example",
      kSecAttrSynchronizable as String: NSNumber(value: false),
    ]
  }

  private func with(_ attributes: [String: Any], _ key: CFString, _ value: Any?) -> [String: Any] {
    var copy = attributes
    copy[key as String] = value
    return copy
  }

  // MARK: - decodeFailures

  func testDecodeFailuresAgreeWithMakePrivateKeyInfo() {
    let key = keyAttributes()
    let cases: [(String, [String: Any], [String])] = [
      ("usable RSA key", key, []),
      ("EC key", with(key, kSecAttrKeyType, NSNumber(value: 73)), []),
      ("no tag", with(key, kSecAttrApplicationTag, nil), ["tag-missing"]),
      ("string tag", with(key, kSecAttrApplicationTag, keyTag), ["tag-not-data"]),
      ("non-UTF-8 tag", with(key, kSecAttrApplicationTag, Data([0xFF, 0xFE, 0xFD])), ["tag-not-utf8"]),
      ("no size", with(key, kSecAttrKeySizeInBits, nil), ["size-not-int"]),
      ("no creation date", with(key, kSecAttrCreationDate, nil), ["created-not-date"]),
      ("string type", with(key, kSecAttrKeyType, "42"), ["type-not-int"]),
      ("token type", with(key, kSecAttrKeyType, NSNumber(value: 0)), ["type-unsupported"]),
      ("nothing", [:], ["tag-missing", "size-not-int", "created-not-date", "type-not-int"]),
    ]

    for (name, attributes, expected) in cases {
      XCTAssertEqual(KeychainCensus.decodeFailures(attributes), expected, name)
      XCTAssertEqual(
        KeyPairManager.makePrivateKeyInfo(dictionary: attributes) != nil, expected.isEmpty,
        "\(name): the census must report a skip exactly when findAllPrivateKeys skips"
      )
    }
  }

  // MARK: - entry

  func testEntryDescribesTheKeyWithoutItsTagOrLabel() throws {
    let entry = KeychainCensus.entry(keyAttributes())

    XCTAssertEqual(entry["class"] as? String, "private")
    XCTAssertEqual(entry["type"] as? String, "RSA")
    XCTAssertEqual(entry["size"] as? Int, 4096)
    XCTAssertEqual(entry["permanent"] as? Bool, true)
    XCTAssertEqual(entry["created"] as? String, "2023-11-14T22:13:20Z")
    XCTAssertEqual(entry["accessible"] as? String, "ak")
    XCTAssertEqual(entry["accessGroup"] as? String, "TEAMID.ca.bc.gov.example")
    XCTAssertEqual(entry["synchronizable"] as? Bool, false)
    XCTAssertEqual(entry["tagKind"] as? String, "key")
    XCTAssertEqual(entry["skipped"] as? [String], [])

    let serialized = try String(decoding: JSONSerialization.data(withJSONObject: entry), as: UTF8.self)
    XCTAssertFalse(serialized.contains("0A1B2C3D"), "the key ID in the tag and label must never be reported")
    XCTAssertFalse(serialized.contains("idsit"), "the provider in the tag and label must never be reported")
  }

  func testEntryReportsATokenItemAsSkipped() {
    // A registration token as the keychain returns it: a key-class item with class 0, type 0 and size 0
    let token: [String: Any] = [
      kSecAttrKeyClass as String: NSNumber(value: 0),
      kSecAttrIsPermanent as String: NSNumber(value: true),
      kSecAttrApplicationTag as String: Data("CLIENT-ID/tokens/2/1".utf8),
      kSecAttrKeyType as String: NSNumber(value: 0),
      kSecAttrKeySizeInBits as String: NSNumber(value: 0),
      kSecAttrCreationDate as String: Date(timeIntervalSince1970: 0),
      kSecAttrAccessible as String: "aku",
    ]

    let entry = KeychainCensus.entry(token)

    XCTAssertEqual(entry["class"] as? String, "public")
    XCTAssertEqual(entry["type"] as? String, "other(0)")
    XCTAssertEqual(entry["tagKind"] as? String, "token")
    XCTAssertEqual(entry["skipped"] as? [String], ["type-unsupported"])
  }

  func testEntryOmitsAttributesTheItemDoesNotHave() {
    let entry = KeychainCensus.entry([:])

    XCTAssertEqual(entry["class"] as? String, "missing")
    XCTAssertEqual(entry["type"] as? String, "missing")
    XCTAssertEqual(entry["tagKind"] as? String, "none")
    for absent in ["permanent", "size", "created", "accessible", "accessGroup", "synchronizable", "tokenID"] {
      XCTAssertNil(entry[absent], absent)
    }
  }

  // MARK: - tagKind

  func testTagKindNamesTheShapeOfTheTag() {
    XCTAssertEqual(KeychainCensus.tagKind(Data(keyTag.utf8)), "key")
    XCTAssertEqual(KeychainCensus.tagKind(Data("prefix0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9/12".utf8)), "key")
    XCTAssertEqual(KeychainCensus.tagKind(Data("0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9/tokens/2/1".utf8)), "token")
    XCTAssertEqual(KeychainCensus.tagKind(Data("0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9/2/1".utf8)), "token-v3")
    XCTAssertEqual(KeychainCensus.tagKind(Data("something-else".utf8)), "other")
    XCTAssertEqual(KeychainCensus.tagKind(nil), "none")
    XCTAssertEqual(KeychainCensus.tagKind(keyTag), "not-data")
    XCTAssertEqual(KeychainCensus.tagKind(Data([0xFF, 0xFE])), "not-utf8")
  }

  // MARK: - summary

  func testSummaryCountsBothQueriesAndListsTheNewestItemsFirst() throws {
    let items = (0 ..< 12).map { keyAttributes(created: Date(timeIntervalSince1970: Double($0) * 86400)) }

    let summary = KeychainCensus.summary(
      signing: .init(status: errSecItemNotFound, items: []),
      keyItems: .init(status: errSecSuccess, items: items)
    )

    let signingQuery = try XCTUnwrap(summary["signingQuery"] as? [String: Any])
    XCTAssertEqual(signingQuery["status"] as? Int, Int(errSecItemNotFound))
    XCTAssertEqual(signingQuery["count"] as? Int, 0)

    let keyItems = try XCTUnwrap(summary["keyItems"] as? [String: Any])
    XCTAssertEqual(keyItems["status"] as? Int, Int(errSecSuccess))
    XCTAssertEqual(keyItems["count"] as? Int, 12, "the true total, not the capped list")
    let listed = try XCTUnwrap(keyItems["items"] as? [[String: Any]])
    XCTAssertEqual(listed.count, KeychainCensus.maxItems)
    XCTAssertEqual(listed.first?["created"] as? String, "1970-01-12T00:00:00Z", "newest first")
    XCTAssertTrue(JSONSerialization.isValidJSONObject(summary), "must cross the bridge as plain JSON")
  }
}
