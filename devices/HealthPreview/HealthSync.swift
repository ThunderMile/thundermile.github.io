import BackgroundTasks
import CryptoKit
import Foundation
import HealthKit
import OSLog

enum HealthSyncKind: String, CaseIterable, Codable {
    case run, sleep
}

struct SavedHealthSummary: Codable, Equatable {
    let kind: HealthSyncKind
    let id: String
    let durationSeconds: Int
    var startedAt: Date?
    var distanceMeters: Int?

    var key: String { "\(kind.rawValue):\(id)" }
}

enum ActivitySource: String, Codable {
    case bedtime, heart, location, music, video
    case sleepStage = "sleep_stage"
    case lastSleep = "last_sleep"
}

struct ActivitySignal: Codable {
    static let heartReadingLifetime: TimeInterval = 2 * 60 * 60

    let source: ActivitySource
    let action: String
    let at: Date
    var bpm: Int?
    var measuredAt: Date?
    var stage: String?
    var startedAt: Date?
    var endedAt: Date?
    var place: String?
    var city: String?
    var app: String?
    var track: String?
    var artist: String?
    var signal: String?
    var durationSeconds: Int?

    init(source: ActivitySource, action: String, at: Date) {
        self.source = source
        self.action = action
        self.at = at
    }

}

enum HealthSyncPreferences {
    static func origin(for kind: HealthSyncKind) -> String? {
        UserDefaults.standard.string(forKey: "automaticSummary.\(kind.rawValue)")
    }

    static func set(_ origin: String?, for kind: HealthSyncKind) {
        UserDefaults.standard.set(origin, forKey: "automaticSummary.\(kind.rawValue)")
    }

    static func isEnabled(_ kind: HealthSyncKind, for origin: String) -> Bool { self.origin(for: kind) == origin }
}

enum ActivityPreferences {
    static func origin(for source: ActivitySource) -> String? {
        UserDefaults.standard.string(forKey: "publicActivity.\(source.rawValue)")
    }

    static func set(_ origin: String?, for source: ActivitySource) {
        UserDefaults.standard.set(origin, forKey: "publicActivity.\(source.rawValue)")
    }

    static func isEnabled(_ source: ActivitySource, for origin: String) -> Bool { self.origin(for: source) == origin }
}

enum HealthSync {
    static func manual(_ kind: HealthSyncKind) async throws -> String {
        let service = UploadService.shared
        let origin = try await service.configuredOrigin()
        let at = Date.now
        guard let summary = try await summary(kind) else {
            return kind == .run ? "No readable saved run to sync." : "No readable sleep to sync."
        }
        guard let origin, try await service.configuredOrigin() == origin else { throw UploadError.configurationRequired }
        guard let id = try await service.queueHealth(summary, at: at, expectedOrigin: origin) else {
            return UploadOutcome.unchanged.message
        }
        return try await service.attempt(id, at: origin).message
    }

    static func summary(_ kind: HealthSyncKind) async throws -> SavedHealthSummary? {
        let health = HealthReader.shared
        switch kind {
        case .run:
            guard let run = try await health.latestRun(), let id = run.sampleID, run.duration > 0 else { return nil }
            let digest = SHA256.hash(data: Data(id.uuidString.utf8)).map { String(format: "%02x", $0) }.joined()
            return SavedHealthSummary(kind: .run, id: digest, durationSeconds: max(1, Int(run.duration.rounded())),
                                      startedAt: run.date, distanceMeters: run.kilometers.map { Int(($0 * 1000).rounded()) })
        case .sleep:
            guard let sleep = try await health.latestSleep() else { return nil }
            let day = DateFormatter()
            day.locale = Locale(identifier: "en_US_POSIX")
            day.calendar = Calendar(identifier: .gregorian)
            day.dateFormat = "yyyy-MM-dd"
            return SavedHealthSummary(kind: .sleep, id: day.string(from: sleep.date),
                                      durationSeconds: max(1, Int(sleep.seconds.rounded())))
        }
    }
}

@MainActor
final class HealthBackground {
    static let shared = HealthBackground()

    enum Observation: String, CaseIterable {
        case workout, sleep, heart

        var sampleType: HKSampleType {
            switch self {
            case .workout: HKObjectType.workoutType()
            case .sleep: HKCategoryType(.sleepAnalysis)
            case .heart: HKQuantityType(.heartRate)
            }
        }

        var enabled: Bool {
            #if DEBUG && !targetEnvironment(simulator)
            if self != .workout && HealthDeliveryDiagnostics.enabled { return true }
            #endif
            return switch self {
            case .workout: HealthSyncPreferences.origin(for: .run) != nil
            case .sleep: HealthSyncPreferences.origin(for: .sleep) != nil ||
                ActivityPreferences.origin(for: .sleepStage) != nil || ActivityPreferences.origin(for: .lastSleep) != nil
            case .heart: ActivityPreferences.origin(for: .heart) != nil
            }
        }

        var retryKey: String { "healthReadRetry.\(rawValue)" }
    }

    private let health = HealthReader.shared
    private let logger = Logger(subsystem: "io.github.thundermile.HealthPreview", category: "HealthKit")
    private var queries: [Observation: HKObserverQuery] = [:]
    private var reading: [Observation: Task<Void, Never>] = [:]
    private var recapture: Set<Observation> = []

    func installEnabledObservers() {
        #if !targetEnvironment(simulator)
        guard HKHealthStore.isHealthDataAvailable() else { return }
        for observation in Observation.allCases where observation.enabled && queries[observation] == nil {
            let predicate = observation == .workout ? HKQuery.predicateForWorkouts(with: .running) : nil
            let query = HKObserverQuery(sampleType: observation.sampleType, predicate: predicate) { _, completion, error in
                Task { @MainActor in
                    defer { completion() }
                    guard observation.enabled else { return }
                    await self.capture(observation, error: error)
                    await BackgroundRetry.schedule()
                    await BackgroundRetry.flush(maximumUploads: 1, preferredSource: observation == .heart ? .heart : nil)
                }
            }
            queries[observation] = query
            health.store.execute(query)
        }
        #endif
    }

    func updateRegistration() async throws {
        #if !targetEnvironment(simulator)
        guard HKHealthStore.isHealthDataAvailable() else { throw CocoaError(.featureUnsupported) }
        installEnabledObservers()
        var firstError: Error?
        for observation in Observation.allCases {
            do {
                if observation.enabled {
                    try await health.store.enableBackgroundDelivery(for: observation.sampleType, frequency: .immediate)
                } else if let query = queries.removeValue(forKey: observation) {
                    health.store.stop(query)
                    setRetry(nil, for: observation)
                    try await health.store.disableBackgroundDelivery(for: observation.sampleType)
                }
            } catch {
                if firstError == nil { firstError = error }
                logger.error("Background delivery registration for \(observation.rawValue, privacy: .public) failed (code \((error as NSError).code)).")
            }
        }
        if let firstError { throw firstError }
        #endif
    }

    func restoreRegistration() async {
        do { try await updateRegistration() }
        catch { logger.error("HealthKit background registration failed (code \((error as NSError).code)).") }
    }

    var nextAttempt: Date? {
        Observation.allCases.filter(\.enabled).compactMap { retry(for: $0)?.due }.min()
    }

    func retryDue(refreshHeart: Bool = false) async {
        for observation in [Observation.heart, .workout, .sleep] where observation.enabled {
            guard !Task.isCancelled else { return }
            if (observation == .heart && refreshHeart) || (retry(for: observation)?.due ?? .distantFuture) <= .now {
                await capture(observation)
            }
        }
    }

    func readOnForeground() async {
        #if !targetEnvironment(simulator)
        for observation in [Observation.heart, .sleep] where observation.enabled {
            await capture(observation)
        }
        #endif
    }

    func readAfterUnlock() async {
        await readOnForeground()
        await retryDue()
    }

    private func capture(_ observation: Observation, error: Error? = nil) async {
        if let inProgress = reading[observation] {
            recapture.insert(observation)
            await inProgress.value
            return
        }
        let work = Task { @MainActor in
            defer { reading[observation] = nil }
            await captureOnce(observation, error: error)
            while recapture.remove(observation) != nil && observation.enabled {
                await captureOnce(observation)
            }
        }
        reading[observation] = work
        await work.value
    }

    private func captureOnce(_ observation: Observation, error: Error? = nil) async {
        do {
            if let error { throw error }
            let at = Date.now
            #if DEBUG && !targetEnvironment(simulator)
            if HealthDeliveryDiagnostics.enabled && observation != .workout {
                do { try await HealthDeliveryDiagnostics.record(observation, through: at) }
                catch { logger.debug("Could not record Watch delivery timing (code \((error as NSError).code)).") }
            }
            #endif
            guard let origin = try await UploadService.shared.configuredOrigin() else {
                setRetry(nil, for: observation)
                return
            }
            let summaryKind: HealthSyncKind = observation == .workout ? .run : .sleep
            if observation != .heart, HealthSyncPreferences.isEnabled(summaryKind, for: origin),
               let summary = try await HealthSync.summary(summaryKind) {
                _ = try await UploadService.shared.queueHealth(summary, at: at, expectedOrigin: origin, automatic: true)
            }
            if observation == .heart, ActivityPreferences.isEnabled(.heart, for: origin),
               let heart = try await latestWatchHeart() {
                try await UploadService.shared.queueSignal(heart, for: origin)
            }
            if observation == .sleep, ActivityPreferences.isEnabled(.sleepStage, for: origin),
               let stage = try await latestSleepStage() {
                try await UploadService.shared.queueSignal(stage, for: origin)
            }
            var nextRead: Date?
            if observation == .sleep, ActivityPreferences.isEnabled(.lastSleep, for: origin) {
                let result = try await health.latestCompletedSleep()
                nextRead = result.nextReview
                if let sleep = result.summary {
                    var signal = ActivitySignal(source: .lastSleep, action: "reading", at: .now)
                    signal.startedAt = sleep.startedAt
                    signal.endedAt = sleep.endedAt
                    signal.durationSeconds = max(1, Int(sleep.seconds.rounded()))
                    try await UploadService.shared.queueSignal(signal, for: origin)
                }
            }
            setRetry(nextRead.map { RetryState(due: $0) }, for: observation)
        } catch {
            var state = retry(for: observation) ?? RetryState()
            state.failed(error)
            setRetry(state, for: observation)
        }
    }

    private func latestWatchHeart() async throws -> ActivitySignal? {
        let now = Date.now
        let cutoff = now.addingTimeInterval(-ActivitySignal.heartReadingLifetime)
        let samples = try await health.heartSamples(since: cutoff, through: now)
        let unit = HKUnit.count().unitDivided(by: .minute())
        for sample in samples where sample.endDate > cutoff && HealthReader.isWatchMeasurement(sample) {
            let bpm = sample.quantity.doubleValue(for: unit).rounded()
            guard bpm.isFinite && (1...300).contains(bpm) else { continue }
            var signal = ActivitySignal(source: .heart, action: "reading", at: .now)
            signal.bpm = Int(bpm)
            signal.measuredAt = sample.endDate
            return signal
        }
        return nil
    }

    private func latestSleepStage() async throws -> ActivitySignal? {
        let now = Date.now
        let stages: [HKCategoryValueSleepAnalysis: String] = [.asleepREM: "REM", .asleepCore: "Core", .asleepDeep: "Deep", .awake: "Awake"]
        for sample in try await health.watchSleepSamples(since: now.addingTimeInterval(-120), through: now) {
            guard let value = HKCategoryValueSleepAnalysis(rawValue: sample.value), let stage = stages[value] else { continue }
            var signal = ActivitySignal(source: .sleepStage, action: "reading", at: now)
            signal.stage = stage
            signal.startedAt = sample.startDate
            signal.endedAt = sample.endDate
            return signal
        }
        return nil
    }

    private func retry(for observation: Observation) -> RetryState? {
        guard let data = UserDefaults.standard.data(forKey: observation.retryKey) else { return nil }
        return try? JSONDecoder().decode(RetryState.self, from: data)
    }

    private func setRetry(_ state: RetryState?, for observation: Observation) {
        UserDefaults.standard.set(state.flatMap { try? JSONEncoder().encode($0) }, forKey: observation.retryKey)
    }
}

@MainActor
enum BackgroundRetry {
    private static let identifier = "io.github.thundermile.HealthPreview.retry"
    private static let heartRefreshInterval: TimeInterval = 15 * 60
    private static let logger = Logger(subsystem: "io.github.thundermile.HealthPreview", category: "BackgroundDelivery")
    private static var heartRefreshEnabled: Bool { ActivityPreferences.origin(for: .heart) != nil }

    #if DEBUG && !targetEnvironment(simulator)
    private static let lastRefreshKey = "lastBackgroundRefreshAttempt"
    static var lastRefreshAttempt: Date? { UserDefaults.standard.object(forKey: lastRefreshKey) as? Date }
    static func nextRefreshEligibility() async -> Date? { await pendingRefresh()?.earliestBeginDate }
    #endif

    static func register() {
        #if !targetEnvironment(simulator)
        let registered = BGTaskScheduler.shared.register(forTaskWithIdentifier: identifier, using: nil) { task in
            let work = Task { @MainActor in
                await runScheduledRefresh()
                task.setTaskCompleted(success: !Task.isCancelled)
            }
            task.expirationHandler = { work.cancel() }
        }
        if !registered { logger.error("Could not register the iOS background refresh task.") }
        #endif
    }

    static func retryPending() async {
        await HealthBackground.shared.retryDue()
        await flush()
    }

    #if !targetEnvironment(simulator)
    private static func runScheduledRefresh() async {
        #if DEBUG
        UserDefaults.standard.set(Date.now, forKey: lastRefreshKey)
        #endif
        let refreshHeart = heartRefreshEnabled
        if refreshHeart {
            // Schedule the next check before HealthKit and network work can use this launch's time budget.
            let pending = await pendingRefresh()
            if heartRefreshEnabled { submit(at: .now.addingTimeInterval(heartRefreshInterval), replacing: pending) }
        }
        await HealthBackground.shared.retryDue(refreshHeart: refreshHeart)
        guard !Task.isCancelled else { return }
        await flush(maximumUploads: 2, preferredSource: .heart)
    }
    #endif

    static func flush(maximumUploads: Int = .max, preferredSource: ActivitySource? = nil) async {
        do { try await UploadService.shared.flush(maximumUploads: maximumUploads, preferredSource: preferredSource) }
        catch { logger.error("Could not read or write the pending upload queue.") }
        await schedule()
    }

    static func schedule() async {
        #if !targetEnvironment(simulator)
        let pending = await pendingRefresh()
        let upload = try? await UploadService.shared.nextAttempt()
        let now = Date.now
        let heartRefresh = heartRefreshEnabled ? now.addingTimeInterval(heartRefreshInterval) : nil
        guard let due = [upload, HealthBackground.shared.nextAttempt, heartRefresh].compactMap({ $0 }).min() else {
            if pending != nil { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: identifier) }
            return
        }
        submit(at: max(due, now.addingTimeInterval(30)), replacing: pending)
        #endif
    }

    #if !targetEnvironment(simulator)
    private static func pendingRefresh() async -> BGTaskRequest? {
        await BGTaskScheduler.shared.pendingTaskRequests().first { $0.identifier == identifier }
    }

    private static func submit(at date: Date, replacing pending: BGTaskRequest?) {
        if let pending, (pending.earliestBeginDate ?? .distantPast) <= date { return }
        let request = BGAppRefreshTaskRequest(identifier: identifier)
        request.earliestBeginDate = date
        do { try BGTaskScheduler.shared.submit(request) }
        catch { logger.error("iOS did not accept background refresh (code \((error as NSError).code)).") }
    }
    #endif
}
