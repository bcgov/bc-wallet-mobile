//
//  AppDelegate.swift
//  BCWallet
//
//  Created by James Ebert on 3/12/21.
//  Copyright © 2021 Facebook. All rights reserved.
//

import Firebase
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import UIKit
import UserNotifications

@main
class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
  /// Assigned by `SceneDelegate`. RNFB Messaging, Reanimated and LogBox still read it through
  /// `UIApplication.shared.delegate`.
  var window: UIWindow?

  private var launchOptions: [UIApplication.LaunchOptionsKey: Any]?

  var reactNativeDelegate: ReactNativeDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  func application(
    _: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    // Configure WebRTC for background camera access
    WebRTCModuleOptions.sharedInstance().enableMultitaskingCameraAccess = true

    // Configure Firebase
    FirebaseApp.configure()

    // Claim the notification center delegate before React Native starts: RNFB Messaging and notifee
    // each wrap whichever delegate is set at launch and forward to it, so anything this class
    // implements stays in the chain. Foreground presentation is decided by those libraries
    UNUserNotificationCenter.current().delegate = self

    let delegate = ReactNativeDelegate()
    let factory = RCTReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory
    self.launchOptions = launchOptions

    // Exclude .afj folder from backup
    excludeDotAFJFolderFromBackup()

    return true
  }

  /// React Native starts from the scene delegate. `getInitialURL` reads the launch options when the
  /// React host is created, so the cold-start URL has to be merged in here.
  func startReactNative(in window: UIWindow, initialURL: URL?) {
    var options = launchOptions ?? [:]
    if let initialURL {
      options[.url] = initialURL
    }

    reactNativeFactory?.startReactNative(withModuleName: "BCWallet", in: window, launchOptions: options)
  }

  func application(
    _: UIApplication,
    supportedInterfaceOrientationsFor _: UIWindow?
  ) -> UIInterfaceOrientationMask {
    return Orientation.getOrientation()
  }

  /// The .afj folder from Credo cannot be restored.
  private func excludeDotAFJFolderFromBackup() {
    let folderName = ".afj"
    guard let documentsURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else {
      NSLog("Could not get documents directory")
      return
    }

    let folderURL = documentsURL.appendingPathComponent(folderName)

    // Check if the directory exists
    var isDir: ObjCBool = false
    let fileExists = FileManager.default.fileExists(atPath: folderURL.path, isDirectory: &isDir)

    if !fileExists || !isDir.boolValue {
      NSLog("Directory %@ does not exist. Skipping backup exclusion.", folderName)
      return
    }

    // Exclude the folder from backup
    do {
      var resourceValues = URLResourceValues()
      resourceValues.isExcludedFromBackup = true
      var mutableURL = folderURL
      try mutableURL.setResourceValues(resourceValues)
      NSLog("Excluded folder %@ from backup.", folderName)
    } catch {
      NSLog("Error excluding folder %@ from backup: %@", folderName, error.localizedDescription)
    }
  }
}

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func bundleURL() -> URL? {
    #if DEBUG
      RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
    #else
      Bundle.main.url(forResource: "main", withExtension: "jsbundle")
    #endif
  }
}
