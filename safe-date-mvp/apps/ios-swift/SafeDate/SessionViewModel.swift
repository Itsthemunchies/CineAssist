import Foundation
import CoreLocation
import UIKit

@MainActor
final class SessionViewModel: ObservableObject {
    @Published var userId = "user-001"
    @Published var contactsText = "Alex,Jamie"
    @Published var safePhraseText = "pineapple"

    @Published var isBusy = false
    @Published var sessionId: String?
    @Published var triggerConfig: TriggerConfig?
    @Published var portalLinks: [PortalLink] = []
    @Published var events: [SafetyEvent] = []
    @Published var statusText = "Session not started"
    @Published var errorText: String?
    @Published var safeWordArmed = false
    @Published var emergencyTriggered = false

    let api = APIClient()
    let location = LocationManager()
    let safeWordDetector = SafeWordDetector()

    private var updateTask: Task<Void, Never>?

    init() {
        UIDevice.current.isBatteryMonitoringEnabled = true
        safeWordDetector.onSafePhraseDetected = { [weak self] in
            Task { @MainActor in
                self?.statusText = "Safe phrase detected. Escalation workflow triggered."
                self?.emergencyTriggered = true
            }
        }
    }

    func configureManagers() {
        location.requestPermissions()
        location.start()
    }

    var contactNames: [String] {
        contactsText
            .split(separator: ",")
            .map { String($0).trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
    }

    func startSession() async {
        guard !isBusy else { return }
        guard !contactNames.isEmpty else {
            errorText = "Add at least one contact."
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let response = try await api.startSession(userId: userId, contactNames: contactNames)
            sessionId = response.sessionId
            triggerConfig = response.triggerConfig
            portalLinks = response.portalLinks
            statusText = "Date session active"
            errorText = nil
            startUpdateLoop()
        } catch {
            errorText = error.localizedDescription
        }
    }

    func endSession() async {
        guard let sessionId else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            _ = try await api.endSession(sessionId: sessionId)
            self.sessionId = nil
            statusText = "Date session ended"
            stopUpdateLoop()
            stopSafeWordMonitoring()
        } catch {
            errorText = error.localizedDescription
        }
    }

    func passProofOfLife() async {
        guard let sessionId else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            _ = try await api.passProofOfLife(sessionId: sessionId)
            statusText = "Proof of life marked passed."
        } catch {
            errorText = error.localizedDescription
        }
    }

    func toggleSafeWordMonitoring() async {
        if safeWordArmed {
            stopSafeWordMonitoring()
            return
        }
        safeWordDetector.setSafePhrase(safePhraseText)
        let granted = await safeWordDetector.requestPermissions()
        guard granted else {
            errorText = "Speech or microphone permission denied."
            return
        }
        safeWordDetector.startListening()
        safeWordArmed = true
    }

    func stopSafeWordMonitoring() {
        safeWordDetector.stopListening()
        safeWordArmed = false
    }

    private func startUpdateLoop() {
        stopUpdateLoop()
        updateTask = Task { [weak self] in
            guard let self else { return }
            while !Task.isCancelled {
                await self.pushOneUpdate()
                try? await Task.sleep(for: .seconds(15))
            }
        }
    }

    private func stopUpdateLoop() {
        updateTask?.cancel()
        updateTask = nil
    }

    func pushOneUpdate() async {
        guard let sessionId else { return }
        guard let coord = location.currentLocation else {
            statusText = "Waiting for location..."
            return
        }
        let rawLevel = UIDevice.current.batteryLevel
        let batteryPercent = rawLevel < 0 ? 100 : Int((rawLevel * 100).rounded())
        let req = SessionUpdateRequest(
            coords: coord.asPayload,
            batteryPercent: batteryPercent,
            timestampIso: ISO8601DateFormatter().string(from: Date())
        )
        do {
            let response = try await api.sendUpdate(sessionId: sessionId, update: req)
            if !response.newEvents.isEmpty {
                events.insert(contentsOf: response.newEvents.reversed(), at: 0)
            }
            if emergencyTriggered {
                statusText = "Emergency phrase detected. Keep app open while contacts are notified."
            } else {
                statusText = "Last update sent at \(Date().formatted(date: .omitted, time: .standard))"
            }
        } catch {
            errorText = error.localizedDescription
        }
    }
}
