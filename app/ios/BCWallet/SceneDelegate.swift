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

    // Cold launch takes the first URL only; iOS sends one per open to this single-scene app.
    // `notificationResponse` is not forwarded: AppDelegate's notification delegate already delivers cold taps.
    appDelegate.startReactNative(in: window, initialURL: connectionOptions.urlContexts.first?.url)
  }

  func scene(_: UIScene, openURLContexts urlContexts: Set<UIOpenURLContext>) {
    urlContexts.forEach(forward)
  }

  func sceneDidBecomeActive(_: UIScene) {
    // Deprecated since iOS 17, but `setBadgeCount` needs iOS 16 and the app supports iOS 15.5
    UIApplication.shared.applicationIconBadgeNumber = 0
  }

  private func forward(_ context: UIOpenURLContext) {
    // RCTLinkingManager ignores the options and posts the `url` event
    _ = RCTLinkingManager.application(UIApplication.shared, open: context.url, options: [:])
  }
}
