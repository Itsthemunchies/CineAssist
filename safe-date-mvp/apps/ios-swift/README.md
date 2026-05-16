# Safe Date iOS (SwiftUI) Scaffold

This folder contains a native SwiftUI implementation for Safe Date phase 1.

## What is implemented

- Date session start/end
- Location + battery update posting to API
- Trigger event feed in-app
- Safe-word detector scaffold (in-memory only, no audio persistence)
- On-device privacy model notes and permission requirements

## Connects to API

By default, `API_BASE_URL` is set to:

- `http://localhost:4000` (simulator)

For physical iPhone testing, change to your Mac LAN IP:

- `http://192.168.x.x:4000`

Update in:

- `SafeDate/APIClient.swift`

## Xcode Setup (5 minutes)

1. Open Xcode.
2. Create new project:
   - iOS App
   - Name: `SafeDate`
   - Interface: `SwiftUI`
   - Language: `Swift`
3. Close Xcode.
4. Replace the generated app source files with files in `SafeDate/`.
5. Add this key to your app `Info.plist`:
   - `NSLocationWhenInUseUsageDescription`: "Safe Date uses location during active sessions to protect you."
   - `NSMicrophoneUsageDescription`: "Safe Date listens for your chosen safe phrase during active sessions."
   - `NSSpeechRecognitionUsageDescription`: "Safe Date detects your safe phrase locally to trigger safety actions."
6. In Signing & Capabilities:
   - Turn on `Background Modes` with `Location updates` and `Audio` for future phase hardening.
7. Build + run on simulator or iPhone.

## Notes

- iOS background speech detection has platform and policy constraints; this scaffold keeps safe-word detection opt-in and session-bound.
- Audio is processed in-memory and not stored by default.
