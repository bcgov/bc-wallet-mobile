@testable import BcscCoreTestable
import UIKit
import XCTest

private final class FakeBackgroundTaskApplication: BackgroundTaskApplication {
  private(set) var began: [(identifier: UIBackgroundTaskIdentifier, name: String?)] = []
  private(set) var ended: [UIBackgroundTaskIdentifier] = []
  private var handlers: [UIBackgroundTaskIdentifier: () -> Void] = [:]
  private var nextIdentifier = 100
  var grantsTasks = true
  /// Fires the expiration handler before `beginBackgroundTask` returns.
  var expiresImmediately = false

  func beginBackgroundTask(withName taskName: String?, expirationHandler handler: (() -> Void)?)
    -> UIBackgroundTaskIdentifier
  {
    guard grantsTasks else { return .invalid }
    let identifier = UIBackgroundTaskIdentifier(rawValue: nextIdentifier)
    nextIdentifier += 1
    began.append((identifier, taskName))
    handlers[identifier] = handler
    if expiresImmediately {
      handler?()
    }
    return identifier
  }

  func endBackgroundTask(_ identifier: UIBackgroundTaskIdentifier) {
    ended.append(identifier)
  }

  func expire(_ identifier: UIBackgroundTaskIdentifier) {
    handlers[identifier]?()
  }
}

final class BackgroundTaskKeeperTests: XCTestCase {
  private var application: FakeBackgroundTaskApplication!
  private var keeper: BackgroundTaskKeeper!

  override func setUp() {
    super.setUp()
    application = FakeBackgroundTaskApplication()
    keeper = BackgroundTaskKeeper(application: application)
  }

  func testBeginReturnsAnIdAndPassesTheName() throws {
    let id = try XCTUnwrap(keeper.begin(name: "IAS POST"))

    XCTAssertEqual(application.began.count, 1)
    XCTAssertEqual(application.began.first?.name, "IAS POST")
    XCTAssertTrue(application.ended.isEmpty)
    keeper.end(id)
  }

  func testEndEndsTheTaskOnce() throws {
    let id = try XCTUnwrap(keeper.begin(name: "IAS POST"))

    keeper.end(id)
    keeper.end(id)

    XCTAssertEqual(application.ended, [application.began[0].identifier])
  }

  func testOverlappingTasksEndTheirOwnIdentifiers() throws {
    let first = try XCTUnwrap(keeper.begin(name: "IAS POST"))
    let second = try XCTUnwrap(keeper.begin(name: "IAS PUT"))
    XCTAssertNotEqual(first, second)

    keeper.end(second)

    XCTAssertEqual(application.ended, [application.began[1].identifier])
    keeper.end(first)
    XCTAssertEqual(application.ended, [application.began[1].identifier, application.began[0].identifier])
  }

  func testExpiryEndsTheTaskAndALaterEndDoesNothing() throws {
    let id = try XCTUnwrap(keeper.begin(name: "IAS POST"))

    application.expire(application.began[0].identifier)
    keeper.end(id)

    XCTAssertEqual(application.ended, [application.began[0].identifier])
  }

  func testExpiryAfterEndDoesNothing() throws {
    let id = try XCTUnwrap(keeper.begin(name: "IAS POST"))

    keeper.end(id)
    application.expire(application.began[0].identifier)

    XCTAssertEqual(application.ended, [application.began[0].identifier])
  }

  func testExpiryBeforeRegistrationEndsTheTaskOnce() {
    application.expiresImmediately = true

    let id = keeper.begin(name: "IAS POST")

    XCTAssertNil(id)
    XCTAssertEqual(application.ended, [application.began[0].identifier])
    keeper.end(1)
    XCTAssertEqual(application.ended.count, 1)
  }

  func testRefusedTaskReturnsNilAndTracksNothing() {
    application.grantsTasks = false

    XCTAssertNil(keeper.begin(name: "IAS POST"))

    keeper.end(1)
    XCTAssertTrue(application.ended.isEmpty)
  }
}
