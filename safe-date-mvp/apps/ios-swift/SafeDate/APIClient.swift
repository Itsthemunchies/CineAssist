import Foundation

enum APIClientError: LocalizedError {
    case invalidURL
    case badResponse(Int, String)
    case decodingFailed

    var errorDescription: String? {
        switch self {
        case .invalidURL:
            return "Invalid API URL."
        case let .badResponse(status, body):
            return "API error \(status): \(body)"
        case .decodingFailed:
            return "Failed to decode API response."
        }
    }
}

final class APIClient {
    // For physical device testing, set this to your Mac's LAN IP (e.g. http://192.168.1.25:4000).
    private let baseURL = "http://localhost:4000"
    private let session = URLSession.shared
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    private func request<T: Decodable, Body: Encodable>(
        path: String,
        method: String,
        body: Body? = nil
    ) async throws -> T {
        guard let url = URL(string: baseURL + path) else {
            throw APIClientError.invalidURL
        }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let body {
            req.httpBody = try encoder.encode(body)
        }

        let (data, resp) = try await session.data(for: req)
        guard let http = resp as? HTTPURLResponse else {
            throw APIClientError.badResponse(-1, "Non-HTTP response")
        }
        guard (200...299).contains(http.statusCode) else {
            let body = String(data: data, encoding: .utf8) ?? "<empty>"
            throw APIClientError.badResponse(http.statusCode, body)
        }
        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            throw APIClientError.decodingFailed
        }
    }

    func startSession(userId: String, contactNames: [String]) async throws -> StartSessionResponse {
        try await request(
            path: "/sessions/start",
            method: "POST",
            body: StartSessionRequest(userId: userId, contactNames: contactNames)
        )
    }

    func sendUpdate(sessionId: String, update: SessionUpdateRequest) async throws -> SessionUpdateResponse {
        try await request(
            path: "/sessions/\(sessionId)/update",
            method: "POST",
            body: update
        )
    }

    func endSession(sessionId: String) async throws -> BasicAPIResponse {
        struct Empty: Codable {}
        return try await request(path: "/sessions/\(sessionId)/end", method: "POST", body: Empty())
    }

    func passProofOfLife(sessionId: String) async throws -> BasicAPIResponse {
        struct Empty: Codable {}
        return try await request(path: "/sessions/\(sessionId)/proof-of-life/pass", method: "POST", body: Empty())
    }
}
