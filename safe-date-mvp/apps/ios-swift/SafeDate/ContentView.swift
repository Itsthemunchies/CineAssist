import SwiftUI

struct ContentView: View {
    @StateObject private var vm = SessionViewModel()

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    headerCard
                    sessionCard
                    safeWordCard
                    linksCard
                    eventsCard
                }
                .padding()
            }
            .navigationTitle("Safe Date")
            .task {
                vm.configureManagers()
            }
            .alert("Error", isPresented: Binding(get: { vm.errorText != nil }, set: { _ in vm.errorText = nil })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(vm.errorText ?? "Unknown error")
            }
        }
    }

    private var headerCard: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Status")
                .font(.caption)
                .foregroundStyle(.secondary)
            Text(vm.statusText)
                .font(.headline)
            if vm.emergencyTriggered {
                Label("Emergency workflow triggered from safe phrase", systemImage: "exclamationmark.triangle.fill")
                    .foregroundStyle(.red)
                    .font(.subheadline)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(.ultraThinMaterial)
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }

    private var sessionCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Date Session")
                .font(.headline)
            TextField("User ID", text: $vm.userId)
                .textFieldStyle(.roundedBorder)
            TextField("Contacts (comma-separated)", text: $vm.contactsText)
                .textFieldStyle(.roundedBorder)

            HStack {
                Button("Start Session") {
                    Task { await vm.startSession() }
                }
                .buttonStyle(.borderedProminent)
                .disabled(vm.sessionId != nil || vm.isBusy)

                Button("End Session", role: .destructive) {
                    Task { await vm.endSession() }
                }
                .buttonStyle(.bordered)
                .disabled(vm.sessionId == nil || vm.isBusy)
            }

            HStack {
                Button("Send Update Now") {
                    Task { await vm.pushOneUpdate() }
                }
                .buttonStyle(.bordered)
                .disabled(vm.sessionId == nil || vm.isBusy)

                Button("Proof of Life Passed") {
                    Task { await vm.passProofOfLife() }
                }
                .buttonStyle(.bordered)
                .disabled(vm.sessionId == nil || vm.isBusy)
            }

            if let sessionId = vm.sessionId {
                Text("Session ID: \(sessionId)")
                    .font(.caption.monospaced())
                    .foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(.ultraThinMaterial)
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }

    private var safeWordCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Natural Language Safety Assistant")
                .font(.headline)
            TextField("Safe phrase", text: $vm.safePhraseText)
                .textFieldStyle(.roundedBorder)
            Text("Audio is analyzed in-memory and not saved by default.")
                .font(.caption)
                .foregroundStyle(.secondary)

            HStack {
                Button(vm.safeWordArmed ? "Disarm Listening" : "Arm Listening") {
                    Task { await vm.toggleSafeWordMonitoring() }
                }
                .buttonStyle(.borderedProminent)

                if vm.safeWordDetector.isListening {
                    Label("Listening", systemImage: "waveform")
                        .foregroundStyle(.green)
                        .font(.caption)
                }
            }

            if !vm.safeWordDetector.transcriptPreview.isEmpty {
                Text("Live transcript: \(vm.safeWordDetector.transcriptPreview)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(.ultraThinMaterial)
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }

    private var linksCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Contact Portal Links")
                .font(.headline)
            if vm.portalLinks.isEmpty {
                Text("Start a session to generate links.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            } else {
                ForEach(vm.portalLinks) { link in
                    Link(link.url, destination: URL(string: link.url)!)
                        .font(.caption.monospaced())
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(.ultraThinMaterial)
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }

    private var eventsCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Event Feed")
                .font(.headline)
            if vm.events.isEmpty {
                Text("No events yet.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            } else {
                ForEach(vm.events.prefix(20)) { event in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(event.type)
                            .font(.subheadline.bold())
                        Text(event.message)
                            .font(.caption)
                        Text(event.createdAtIso)
                            .font(.caption2.monospaced())
                            .foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(8)
                    .background(Color.blue.opacity(0.08))
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(.ultraThinMaterial)
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }
}
