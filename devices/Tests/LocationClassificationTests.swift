import Foundation

@main
struct LocationClassificationTests {
    static func main() throws {
        let start = Date(timeIntervalSince1970: 1_800_000_000)
        var classifier = LocationClassification()

        func expect(_ expected: CoarsePlace?, at seconds: TimeInterval, accuracy: Double = 30,
                    home: Double? = nil, school: Double? = nil, madison: Double = 4_000,
                    delay: TimeInterval = 0, campus: CampusCoverage = .standard, _ scenario: String) {
            let date = start.addingTimeInterval(seconds)
            let fix = LocationClassification.Fix(timestamp: date, accuracy: accuracy, homeDistance: home,
                                                 schoolDistance: school, madisonDistance: madison)
            let result = classifier.classify(fix, campus: campus, now: date.addingTimeInterval(delay))
            precondition(result == expected, "\(scenario): got \(String(describing: result))")
        }

        expect(.school, at: 0, school: 170, "Arriving at the first campus stop")
        expect(.school, at: 12, school: 680, "Walking past the old 600 m school boundary")
        expect(.school, at: 25, school: 1_250, "Arriving at another campus stop")
        expect(.school, at: 38, accuracy: 110, school: 1_770, "Brief noisy campus edge")
        expect(.home, at: 52, home: 80, school: 40, "Home wins inside both zones")
        expect(.home, at: 58, accuracy: 90, home: 264, school: 80, "Home is retained through GPS jitter")
        expect(.school, at: 70, home: 500, school: 830, "Back on campus after leaving Home")
        expect(.madison, at: 90, home: 3_200, school: 3_000, "Elsewhere in Madison")
        expect(nil, at: 95, accuracy: 1_300, madison: 41_000, "Approximate fix cannot trigger Travel")
        expect(nil, at: 99, madison: 52_000, delay: 140, "Stale fix cannot trigger Travel")
        expect(nil, at: 107, madison: 20_100, "A single fix outside Madison")
        expect(.madison, at: 125, madison: 19_700, "Short boundary crossing is cleared")
        expect(nil, at: 135, madison: 30_000, "Begin confirming a real departure")
        expect(nil, at: 135, madison: 31_000, "Duplicate timestamp is ignored")
        let saved = try JSONEncoder().encode(classifier)
        classifier = try JSONDecoder().decode(LocationClassification.self, from: saved)
        expect(nil, at: 152, madison: 42_000, "A second fix too soon after departure")
        expect(.travel, at: 185, madison: 122_000, "Confirmed arrival in another city")
        expect(nil, at: 175, madison: 2_000, "A delayed local fix does not undo Travel")
        expect(nil, at: 203, madison: 18_700, "Travel holds through the return boundary buffer")
        expect(.madison, at: 215, madison: 17_500, "Confirmed return to Madison")
        expect(.school, at: 230, school: 1_780, campus: .extended, "Phone-configured wider campus")
        print("Representative location transitions passed")
    }
}
