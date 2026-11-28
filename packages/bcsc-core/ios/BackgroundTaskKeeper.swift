import Foundation
import UIKit

protocol BackgroundTaskApplication {
  func beginBackgroundTask(withName taskName: String?, expirationHandler handler: (() -> Void)?)
    -> UIBackgroundTaskIdentifier
  func endBackgroundTask(_ identifier: UIBackgroundTaskIdentifier)
}

extension UIApplication: BackgroundTaskApplication {}

/// Holds iOS background time for work started from JS, so a request in flight survives the app being sent
/// to the background. JS gets an opaque id per task and hands it back to release it.
///
/// Main queue only: begin, register and end all run there, so an expiry and a JS release can't race.
/// A task's id is ended exactly once, whichever of the release or the expiry comes first.
final class BackgroundTaskKeeper {
  static let shared = BackgroundTaskKeeper(application: UIApplication.shared)

  private let application: BackgroundTaskApplication
  private var tasks: [Int: UIBackgroundTaskIdentifier] = [:]
  private var beginning: Set<Int> = []
  private var expiredWhileBeginning: Set<Int> = []
  private var nextId = 1

  init(application: BackgroundTaskApplication) {
    self.application = application
  }

  /// Returns nil when iOS refuses the task (e.g. background time already exhausted).
  func begin(name: String) -> Int? {
    let id = nextId
    nextId += 1
    beginning.insert(id)
    defer { beginning.remove(id) }

    // On expiry we only end the task. The app is suspended and the request fails as it would have anyway.
    let identifier = application.beginBackgroundTask(withName: name) { [weak self] in
      self?.expire(id)
    }
    guard identifier != .invalid else { return nil }

    if expiredWhileBeginning.remove(id) != nil {
      application.endBackgroundTask(identifier)
      return nil
    }
    tasks[id] = identifier
    return id
  }

  /// No-op for an id that has already ended or expired.
  func end(_ taskId: Int) {
    guard let identifier = tasks.removeValue(forKey: taskId) else { return }
    application.endBackgroundTask(identifier)
  }

  private func expire(_ id: Int) {
    if beginning.contains(id) {
      expiredWhileBeginning.insert(id)
    } else {
      end(id)
    }
  }
}
