import UIKit

/// The device and app values IAS receives as device claims, under the names TypeScript reads (`NativeDeviceInfo`).
enum DeviceInfo {
  static let systemName = "iOS"

  /// - Parameters:
  ///   - deviceId: The same value as `getDeviceId`
  ///   - infoValue: Reads an Info.plist key; tests pass their own
  static func values(
    deviceId: String, infoValue: (String) -> Any? = Bundle.main.object(forInfoDictionaryKey:)
  ) -> [String: String] {
    [
      "systemName": systemName,
      "systemVersion": UIDevice.current.systemVersion,
      "deviceName": UIDevice.current.name,
      "deviceId": deviceId,
      "deviceModel": UIDevice.current.model,
      // Same fallbacks as Android
      "appVersion": infoValue("CFBundleShortVersionString") as? String ?? "0.0.0",
      "appBuild": infoValue("CFBundleVersion") as? String ?? "0",
      "appSetId": UIDevice.current.identifierForVendor?.uuidString ?? "",
    ]
  }
}
