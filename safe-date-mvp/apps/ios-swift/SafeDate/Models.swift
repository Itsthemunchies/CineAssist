import Foundation
import CoreLocation

struct TriggerConfig: Codable {
    let stationaryMinutes: Int
    let movementMetersAfterStop: Int
    let lowBatteryPercent: Int
    let requestProofOfLifeOnLowBattery: Bool
}

struct PortalLink: Codable, Identifiable {
    let token: String
    let url: String
    var id: String { token }
}

struct StartSessionRequest: Codable {
    let userId: String
    let contactNames: [String]
}

struct StartSessionResponse: Codable {
    let sessionId: String
    let triggerConfig: TriggerConfig
    let portalLinks: [PortalLink]
}

struct CoordinatesPayload: Codable {
    let lat: Double
    let lng: Double
    let capturedAtIso: String
}

struct SessionUpdateRequest: Codable {
    let coords: CoordinatesPayload
    let batteryPercent: Int
    let timestampIso: String
}

struct SafetyEvent: Codable, Identifiable {
    let id: String
    let type: String
    let createdAtIso: String
    let message: String
}

struct SessionUpdateResponse: Codable {
    let newEvents: [SafetyEvent]
}

struct BasicAPIResponse: Codable {
    let ok: Bool
}

struct SessionStatus: Codable {
    let sessionId: String
    let userId: String
    let isActive: Bool
    let proofOfLifeStatus: String
    let lastBatteryPercent: Int?
}

extension CLLocationCoordinate2D {
    var asPayload: CoordinatesPayload {
        CoordinatesPayload(
            lat: latitude,
            lng: longitude,
            capturedAtIso: ISO8601DateFormatter().string(from: Date())
        )
    }
}
