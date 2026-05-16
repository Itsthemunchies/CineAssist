import Foundation
import Speech
import AVFoundation

@MainActor
final class SafeWordDetector: NSObject, ObservableObject {
    @Published var isListening = false
    @Published var transcriptPreview = ""
    @Published var lastDetectionAt: Date?
    @Published var lastError: String?

    private let audioEngine = AVAudioEngine()
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    private(set) var safePhrase = "pineapple"
    var onSafePhraseDetected: (() -> Void)?

    func setSafePhrase(_ value: String) {
        let cleaned = value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !cleaned.isEmpty else { return }
        safePhrase = cleaned
    }

    func requestPermissions() async -> Bool {
        let speechGranted = await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { status in
                continuation.resume(returning: status == .authorized)
            }
        }

        let micGranted = await withCheckedContinuation { continuation in
            AVAudioSession.sharedInstance().requestRecordPermission { granted in
                continuation.resume(returning: granted)
            }
        }
        return speechGranted && micGranted
    }

    func startListening() {
        guard !isListening else { return }
        do {
            recognitionTask?.cancel()
            recognitionTask = nil
            recognitionRequest = SFSpeechAudioBufferRecognitionRequest()
            guard let request = recognitionRequest else {
                throw NSError(domain: "SafeWordDetector", code: -1, userInfo: [NSLocalizedDescriptionKey: "Unable to create speech request"])
            }
            request.shouldReportPartialResults = true
            request.requiresOnDeviceRecognition = false

            let audioSession = AVAudioSession.sharedInstance()
            try audioSession.setCategory(.record, mode: .measurement, options: [.duckOthers])
            try audioSession.setActive(true, options: .notifyOthersOnDeactivation)

            let inputNode = audioEngine.inputNode
            let format = inputNode.outputFormat(forBus: 0)
            inputNode.removeTap(onBus: 0)
            inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
                self?.recognitionRequest?.append(buffer)
            }

            audioEngine.prepare()
            try audioEngine.start()

            recognitionTask = recognizer?.recognitionTask(with: request) { [weak self] result, error in
                guard let self else { return }
                Task { @MainActor in
                    if let error {
                        self.lastError = error.localizedDescription
                        self.stopListening()
                        return
                    }
                    guard let result else { return }
                    let text = result.bestTranscription.formattedString.lowercased()
                    self.transcriptPreview = text
                    if text.contains(self.safePhrase) {
                        self.lastDetectionAt = Date()
                        self.onSafePhraseDetected?()
                    }
                    if result.isFinal {
                        // Speech tasks can end; restart while armed.
                        self.stopListening()
                        self.startListening()
                    }
                }
            }
            isListening = true
            lastError = nil
        } catch {
            lastError = error.localizedDescription
            stopListening()
        }
    }

    func stopListening() {
        guard isListening else { return }
        audioEngine.stop()
        audioEngine.inputNode.removeTap(onBus: 0)
        recognitionRequest?.endAudio()
        recognitionTask?.cancel()
        recognitionTask = nil
        recognitionRequest = nil
        isListening = false
    }
}
