//
//  SceneDelegate.swift
//  BCWallet
//

import React
import UIKit

/// Owns the window and forwards URL opens. The app is single-scene and iPhone/iPad share one configuration.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo _: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene,
          let appDelegate = UIApplication.shared.delegate as? AppDelegate
    else {
      return
    }

    // A scene reconnecting inside one process must not start React Native again: the factory reuses
    // the React host but mounts a new surface on every call.
    if let existing = appDelegate.window, existing.rootViewController != nil {
      existing.windowScene = windowScene
      existing.makeKeyAndVisible()
      window = existing
      connectionOptions.urlContexts.forEach(forward)
      return
    }

    guard appDelegate.reactNativeFactory != nil else {
      NSLog("SceneDelegate: React Native factory is missing, cannot start the app")
      return
    }

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    appDelegate.window = window

    // Only the first URL is the cold-start link: iOS delivers one URL per open for this single-scene
    // app, and any others would be dropped anyway because JS has not subscribed to link events yet.
    //
    // `connectionOptions.notificationResponse` is deliberately not forwarded. The notification-centre
    // delegate set in `AppDelegate` already receives the cold-launch tap and RNFB records it from there,
    // so forwarding it here would deliver it twice.
    appDelegate.startReactNative(in: window, initialURL: connectionOptions.urlContexts.first?.url)
  }

  func scene(_: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    URLContexts.forEach(forward)
  }

  func sceneDidBecomeActive(_: UIScene) {
    // Deprecated since iOS 17, but its replacement (`UNUserNotificationCenter.setBadgeCount`) needs iOS 16+
    UIApplication.shared.applicationIconBadgeNumber = 0
  }

  private func forward(_ context: UIOpenURLContext) {
    // RCTLinkingManager ignores the options and posts the `url` event
    _ = RCTLinkingManager.application(UIApplication.shared, open: context.url, options: [:])
  }
}
