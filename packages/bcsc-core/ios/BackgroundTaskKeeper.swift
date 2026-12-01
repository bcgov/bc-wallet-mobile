import Foundation
import UIKit

protocol BackgroundTaskApplication {
  func beginBackgroundTask(withName taskName: String?, expirationHandler handler: (() -> Void)?)
    -> UIBackgroundTaskIdentifier
  func endBackgroundTask(_ identifier: UIBackgroundTaskIdentifier)
}

extension UIApplication: BackgroundTaskApplication {}

/// Holds iOS background time for JS work under opaque ids. Main queue only, so each task is ended exactly
/// once, whichever of the JS release or the expiry comes first.
final class BackgroundTaskKeeper {
  static let shared = BackgroundTaskKeeper(application: UIApplication.shared)

  private let application: BackgroundTaskApplication
  private var tasks: [Int: UIBackgroundTaskIdentifier] = [:]
  private var nextId = 1

  init(application: BackgroundTaskApplication) {
    self.application = application
  }

  /// Returns nil when iOS refuses the task (e.g. background time already exhausted).
  func begin(name: String) -> Int? {
    let id = nextId
    nextId += 1

    // A handler that fires before registration can't find the task yet, so it flags the begin call to end it.
    // On expiry we only end the task. The app is suspended and the request fails as it would have anyway.
    var registered = false
    var expiredEarly = false
    let identifier = application.beginBackgroundTask(withName: name) { [weak self] in
      if registered {
        self?.end(id)
      } else {
        expiredEarly = true
      }
    }
    guard identifier != .invalid else { return nil }

    if expiredEarly {
      application.endBackgroundTask(identifier)
      return nil
    }
    tasks[id] = identifier
    registered = true
    return id
  }

  /// No-op for an id that has already ended or expired.
  func end(_ taskId: Int) {
    guard let identifier = tasks.removeValue(forKey: taskId) else { return }
    application.endBackgroundTask(identifier)
  }
}
