@testable import BcscCoreTestable
import UIKit
import XCTest

/// `getDeviceInfo` resolves these values under the names TS reads (`NativeDeviceInfo`); a renamed key would drop its
/// claim from the token. Mirrors Android's `BcscCoreModuleDeviceInfoTest`.
final class DeviceInfoTests: XCTestCase {
  private func deviceInfo(
    _ plist: [String: Any] = ["CFBundleShortVersionString": "4.3.0", "CFBundleVersion": "1234"]
  ) -> [String: String] {
    DeviceInfo.values(deviceId: "device-id", infoValue: { plist[$0] })
  }

  func testResolvesEveryFieldUnderTheNamesTSReads() {
    XCTAssertEqual(
      Set(deviceInfo().keys),
      ["systemName", "systemVersion", "deviceName", "deviceId", "deviceModel", "appVersion", "appBuild", "appSetId"]
    )
  }

  func testReportsIOSAndTheDeviceValues() {
    let info = deviceInfo()

    XCTAssertEqual(info["systemName"], "iOS")
    XCTAssertEqual(info["systemVersion"], UIDevice.current.systemVersion)
    XCTAssertEqual(info["deviceName"], UIDevice.current.name)
    XCTAssertEqual(info["deviceModel"], UIDevice.current.model)
    XCTAssertEqual(info["appSetId"], UIDevice.current.identifierForVendor?.uuidString ?? "")
  }

  func testPassesTheDeviceIDThrough() {
    XCTAssertEqual(deviceInfo()["deviceId"], "device-id")
  }

  func testReadsTheAppVersionAndBuild() {
    let info = deviceInfo()

    XCTAssertEqual(info["appVersion"], "4.3.0")
    XCTAssertEqual(info["appBuild"], "1234")
  }

  func testFallsBackLikeAndroidWithoutVersionKeys() {
    let info = deviceInfo([:])

    XCTAssertEqual(info["appVersion"], "0.0.0")
    XCTAssertEqual(info["appBuild"], "0")
  }
}
