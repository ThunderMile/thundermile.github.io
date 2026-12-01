import CoreLocation
import MapKit
import SwiftUI
import UIKit

enum PrivateRegion: String, CaseIterable, Identifiable, Codable {
    case home = "Home"
    case school = "School"

    var id: String { rawValue }
}

private struct RegionCenter: Codable {
    let latitude: Double
    let longitude: Double

    var coordinate: CLLocationCoordinate2D { .init(latitude: latitude, longitude: longitude) }
    var location: CLLocation { .init(latitude: latitude, longitude: longitude) }
}

@MainActor
final class CoarseLocation: NSObject, ObservableObject, @preconcurrency CLLocationManagerDelegate {
    static let shared = CoarseLocation()

    @Published private(set) var authorization: CLAuthorizationStatus = .notDetermined
    @Published private(set) var label = ""
    @Published private(set) var message = ""
    @Published private(set) var campus = CampusCoverage(rawValue: UserDefaults.standard.integer(forKey: "campusCoverage")) ?? .standard
    @Published private var regions: [PrivateRegion: RegionCenter] = [:]
    private var requestedRegion: PrivateRegion?
    private let manager = CLLocationManager()
    // Rounded public city center for the metro area, independent of the private pins.
    private let madisonCenter = CLLocation(latitude: 43.08, longitude: -89.39)
    private let classificationKey = "coarseLocationClassification"
    private var classification = LocationClassification()
    private var lookup: Task<Void, Never>?
    private var confirmation: Task<Void, Never>?
    private var nextAccuracyRequest = Date.distantPast

    private var folder: URL { URL.applicationSupportDirectory.appending(path: "PrivateRegions", directoryHint: .isDirectory) }
    private var file: URL { folder.appending(path: "regions.json") }

    private override init() {
        super.init()
        loadRegions()
        if let data = UserDefaults.standard.data(forKey: classificationKey),
           let saved = try? JSONDecoder().decode(LocationClassification.self, from: data),
           let lastFix = saved.lastFix, Date.now.timeIntervalSince(lastFix) < 24 * 60 * 60 {
            classification = saved
        }
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        authorization = manager.authorizationStatus
        manager.delegate = self
    }

    private func loadRegions() {
        if let data = try? Data(contentsOf: file),
           let saved = try? JSONDecoder().decode([PrivateRegion: RegionCenter].self, from: data) {
            regions = saved
        }
    }

    func isConfigured(_ region: PrivateRegion) -> Bool { regions[region] != nil }

    func setCampus(_ coverage: CampusCoverage) {
        guard coverage != campus else { return }
        campus = coverage
        UserDefaults.standard.set(coverage.rawValue, forKey: "campusCoverage")
        resetClassification()
        restoreMonitoring(refresh: true)
    }

    private func radius(for region: PrivateRegion) -> CLLocationDistance {
        region == .home ? LocationClassification.homeRadius : campus.meters
    }

    func setRegion(_ region: PrivateRegion) {
        requestedRegion = region
        requestFix()
    }

    func requestFix() {
        switch manager.authorizationStatus {
        case .notDetermined: manager.requestWhenInUseAuthorization()
        case .authorizedAlways, .authorizedWhenInUse:
            message = "Looking up your location…"
            manager.requestLocation()
        default:
            requestedRegion = nil
            message = "Allow location access in iPhone Settings to update the label."
        }
    }

    func requestBackgroundAccess() { manager.requestAlwaysAuthorization() }

    func restoreMonitoring(refresh: Bool = false) {
        if regions.isEmpty { loadRegions() }
        let enabled = ActivityPreferences.origin(for: .location) != nil
        let canMonitor = enabled && manager.authorizationStatus == .authorizedAlways
        if canMonitor && CLLocationManager.significantLocationChangeMonitoringAvailable() {
            manager.startMonitoringSignificantLocationChanges()
        } else {
            manager.stopMonitoringSignificantLocationChanges()
        }
        restoreRegions(enabled: canMonitor && CLLocationManager.isMonitoringAvailable(for: CLCircularRegion.self))
        if enabled && refresh && [.authorizedAlways, .authorizedWhenInUse].contains(manager.authorizationStatus) {
            manager.requestLocation()
        }
    }

    private func restoreRegions(enabled: Bool) {
        let local = "MadisonArea"
        let departure = "MadisonDeparture"
        let identifiers = Set(PrivateRegion.allCases.map(\.rawValue) + [local, departure])
        var wanted: [String: CLCircularRegion] = [:]
        if enabled {
            for (region, center) in regions {
                wanted[region.rawValue] = CLCircularRegion(center: center.coordinate, radius: radius(for: region), identifier: region.rawValue)
            }
            let radius = LocationClassification.madisonRadius
            wanted[local] = CLCircularRegion(center: madisonCenter.coordinate, radius: radius, identifier: local)
            wanted[departure] = CLCircularRegion(center: madisonCenter.coordinate, radius: radius + LocationClassification.departureMargin,
                                                 identifier: departure)
            wanted = wanted.filter { $0.value.radius <= manager.maximumRegionMonitoringDistance }
        }
        for monitored in manager.monitoredRegions where identifiers.contains(monitored.identifier) {
            if let existing = monitored as? CLCircularRegion, let replacement = wanted[existing.identifier],
               existing.center.latitude == replacement.center.latitude, existing.center.longitude == replacement.center.longitude,
               existing.radius == replacement.radius {
                wanted.removeValue(forKey: existing.identifier)
            } else {
                manager.stopMonitoring(for: monitored)
            }
        }
        for circle in wanted.values { manager.startMonitoring(for: circle) }
    }

    private func resetClassification() {
        classification = LocationClassification()
        UserDefaults.standard.removeObject(forKey: classificationKey)
        lookup?.cancel()
        confirmation?.cancel()
        confirmation = nil
    }

    func setSharing(_ enabled: Bool, origin: String) async {
        ActivityPreferences.set(enabled ? origin : nil, for: .location)
        restoreMonitoring()
        if enabled {
            requestFix()
        } else {
            resetClassification()
            label = ""
            message = ""
            do {
                try await UploadService.shared.clearSignal(.location, for: origin)
                await BackgroundRetry.flush()
            } catch { message = error.localizedDescription }
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        authorization = manager.authorizationStatus
        restoreMonitoring(refresh: requestedRegion == nil)
        if requestedRegion != nil && [.authorizedAlways, .authorizedWhenInUse].contains(authorization) {
            requestFix()
        }
        if authorization == .denied || authorization == .restricted {
            requestedRegion = nil
            if let origin = ActivityPreferences.origin(for: .location) {
                Task {
                    await setSharing(false, origin: origin)
                    message = "Location sharing is off because access is unavailable."
                }
            }
        }
    }

    func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) { manager.requestLocation() }
    func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) { manager.requestLocation() }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        requestedRegion = nil
        message = "Location is unavailable. Try again with the app open."
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let now = Date.now
        let fix = locations.filter {
            CLLocationCoordinate2DIsValid($0.coordinate) &&
                LocationClassification.accepts(timestamp: $0.timestamp, accuracy: $0.horizontalAccuracy, now: now)
        }.max { $0.timestamp < $1.timestamp }
        guard let fix else {
            if manager.accuracyAuthorization == .reducedAccuracy {
                requestedRegion = nil
                message = "Turn on Precise Location in iPhone Settings to update the label."
            } else if now >= nextAccuracyRequest && (requestedRegion != nil || ActivityPreferences.origin(for: .location) != nil) {
                nextAccuracyRequest = now.addingTimeInterval(60)
                manager.requestLocation()
            } else if requestedRegion != nil {
                requestedRegion = nil
                message = "A more accurate location is needed to save this region."
            }
            return
        }
        message = ""
        if let region = requestedRegion {
            requestedRegion = nil
            guard fix.horizontalAccuracy <= radius(for: region) / 2 else {
                message = "A more accurate location is needed to set \(region.rawValue)."
                return
            }
            do {
                var updated = regions
                updated[region] = RegionCenter(latitude: fix.coordinate.latitude, longitude: fix.coordinate.longitude)
                var directory = folder
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                var values = URLResourceValues()
                values.isExcludedFromBackup = true
                try directory.setResourceValues(values)
                try JSONEncoder().encode(updated).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                regions = updated
                resetClassification()
                restoreMonitoring()
                message = "\(region.rawValue) region saved on this iPhone."
            } catch {
                message = "Could not save the private region."
                return
            }
        }
        guard let origin = ActivityPreferences.origin(for: .location),
              classification.lastFix.map({ $0 < fix.timestamp }) ?? true else { return }
        lookup?.cancel()
        let evidence = LocationClassification.Fix(timestamp: fix.timestamp, accuracy: fix.horizontalAccuracy,
            homeDistance: regions[.home].map { fix.distance(from: $0.location) },
            schoolDistance: regions[.school].map { fix.distance(from: $0.location) },
            madisonDistance: fix.distance(from: madisonCenter))
        let place = classification.classify(evidence, campus: campus, now: now)
        UserDefaults.standard.set(try? JSONEncoder().encode(classification), forKey: classificationKey)
        requestDepartureConfirmation()
        if let place { lookup = Task { await publish(place, fix: fix, origin: origin) } }
    }

    private func requestDepartureConfirmation() {
        guard let since = classification.departureSince else {
            confirmation?.cancel()
            confirmation = nil
            return
        }
        // A short one-shot follow-up is possible while open. In the background, wait for Core Location.
        guard confirmation == nil, UIApplication.shared.applicationState == .active else { return }
        let delay = max(1, since.addingTimeInterval(LocationClassification.confirmationDelay).timeIntervalSinceNow)
        confirmation = Task {
            do { try await Task.sleep(for: .seconds(delay)) } catch { return }
            confirmation = nil
            if UIApplication.shared.applicationState == .active && classification.departureSince == since {
                manager.requestLocation()
            }
        }
    }

    private func publish(_ place: CoarsePlace, fix: CLLocation, origin: String) async {
        let city = place == .travel ? await cityName(for: fix) : nil
        guard (try? await UploadService.shared.configuredOrigin()) == origin,
              !Task.isCancelled, ActivityPreferences.isEnabled(.location, for: origin) else { return }
        guard place != .travel || city != nil else {
            message = "Waiting for a city name for the travel label."
            return
        }
        var signal = ActivitySignal(source: .location, action: "reading", at: fix.timestamp)
        signal.place = place.rawValue
        signal.city = city
        label = city.map { $0.caseInsensitiveCompare("Madison") == .orderedSame ? "Madison" : "Travel · " + $0 } ?? place.rawValue
        do {
            try await UploadService.shared.queueSignal(signal, for: origin)
            await BackgroundRetry.flush()
        } catch { message = error.localizedDescription }
    }

    private func cityName(for fix: CLLocation) async -> String? {
        let approximate = CLLocation(latitude: (fix.coordinate.latitude * 100).rounded() / 100,
                                     longitude: (fix.coordinate.longitude * 100).rounded() / 100)
        if #available(iOS 26, *) {
            guard let request = MKReverseGeocodingRequest(location: approximate) else { return nil }
            return try? await request.mapItems.first?.addressRepresentations?.cityName
        }
        return try? await CLGeocoder().reverseGeocodeLocation(approximate).first?.locality
    }
}

struct LocationSharingView: View {
    let origin: String?
    @ObservedObject private var location = CoarseLocation.shared
    @State private var sharing = false

    var body: some View {
        Form {
            Section("Private regions") {
                ForEach(PrivateRegion.allCases) { region in
                    Button("Set \(region.rawValue) Here") { location.setRegion(region) }
                    if location.isConfigured(region) { Text("\(region.rawValue) region set").font(.footnote) }
                }
                Picker("School coverage", selection: Binding(get: { location.campus }, set: location.setCampus)) {
                    ForEach(CampusCoverage.allCases) { coverage in Text(coverage.label).tag(coverage) }
                }
            }
            Section {
                Toggle("Share coarse location", isOn: Binding(get: { sharing }, set: { enabled in
                    guard let origin else { return }
                    sharing = enabled
                    Task { await location.setSharing(enabled, origin: origin) }
                })).disabled(origin == nil || location.authorization == .denied || location.authorization == .restricted)
                Button("Update Location Now") { location.requestFix() }.disabled(!sharing)
                if sharing && location.authorization == .authorizedWhenInUse {
                    Button("Allow Background Updates") { location.requestBackgroundAccess() }
                }
                if !location.label.isEmpty { LabeledContent("Label", value: location.label) }
                if !location.message.isEmpty { Text(location.message) }
            } footer: {
                Text("The backend receives Home, School, Madison, or a travel city. Private zone centers stay on this iPhone.")
            }
        }
        .navigationTitle("Location Sharing")
        .task { sharing = origin.map { ActivityPreferences.isEnabled(.location, for: $0) } ?? false }
        .onChange(of: location.authorization) {
            if location.authorization == .denied || location.authorization == .restricted { sharing = false }
        }
    }
}
