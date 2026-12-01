import Foundation

enum CoarsePlace: String, Codable {
    case home = "Home"
    case school = "School"
    case madison = "Madison"
    case travel = "Travel"
}

enum CampusCoverage: Int, CaseIterable, Identifiable {
    case compact = 1_200
    case standard = 1_600
    case extended = 2_000

    var id: Int { rawValue }
    var meters: Double { Double(rawValue) }
    var label: String { (meters / 1_000).formatted() + " km" }
}

struct LocationClassification: Codable {
    static let homeRadius = 180.0
    static let madisonRadius = 18_000.0
    static let departureMargin = 2_000.0
    static let confirmationDelay: TimeInterval = 45
    private static let confirmationWindow: TimeInterval = 30 * 60
    private static let maximumAccuracy = 250.0
    private static let maximumAge: TimeInterval = 120

    struct Fix {
        let timestamp: Date
        let accuracy: Double
        let homeDistance: Double?
        let schoolDistance: Double?
        let madisonDistance: Double
    }

    private(set) var place: CoarsePlace?
    private(set) var lastFix: Date?
    private(set) var departureSince: Date?

    static func accepts(timestamp: Date, accuracy: Double, now: Date) -> Bool {
        let age = now.timeIntervalSince(timestamp)
        return age >= -5 && age <= maximumAge && accuracy >= 0 && accuracy <= maximumAccuracy
    }

    mutating func classify(_ fix: Fix, campus: CampusCoverage, now: Date) -> CoarsePlace? {
        guard Self.accepts(timestamp: fix.timestamp, accuracy: fix.accuracy, now: now),
              lastFix.map({ $0 < fix.timestamp }) ?? true else { return nil }
        lastFix = fix.timestamp

        if matches(fix.homeDistance, radius: Self.homeRadius, margin: 75, keeping: .home, accuracy: fix.accuracy) {
            return confirm(.home)
        }
        if matches(fix.schoolDistance, radius: campus.meters, margin: 175, keeping: .school, accuracy: fix.accuracy) {
            return confirm(.school)
        }

        if fix.madisonDistance - fix.accuracy > Self.madisonRadius + Self.departureMargin {
            if place == .travel { return .travel }
            if let departureSince {
                let elapsed = fix.timestamp.timeIntervalSince(departureSince)
                if elapsed < Self.confirmationDelay { return nil }
                if elapsed <= Self.confirmationWindow { return confirm(.travel) }
            }
            departureSince = fix.timestamp
            return nil
        }

        departureSince = nil
        let confidentlyLocal = fix.madisonDistance + fix.accuracy <= Self.madisonRadius
        if confidentlyLocal || (place != nil && place != .travel) { return confirm(.madison) }
        return nil
    }

    private func matches(_ distance: Double?, radius: Double, margin: Double, keeping: CoarsePlace, accuracy: Double) -> Bool {
        guard let distance else { return false }
        if place == keeping { return distance - accuracy <= radius + margin }
        return distance + accuracy <= radius
    }

    private mutating func confirm(_ place: CoarsePlace) -> CoarsePlace {
        departureSince = nil
        self.place = place
        return place
    }
}
