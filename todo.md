markdown
# CineAssist - Filmmaker's AI Assistant

## Project Overview

CineAssist is a mobile-first web app for filmmakers and cinematographers. It provides real-time tools for location scouting, sun tracking, light metering, and AI-powered analysis.

### Core Features
- **Chat**: AI assistant for filmmaking questions and advice
- **Location Scout**: AI vision analysis of locations, save projects with photos
- **Sun Tracker**: Real-time AR sun position, golden hour timing, device orientation calibration
- **Viewfinder**: Composition overlays (rule of thirds, golden ratio, diagonal, etc.)
- **Light Meter**: Real-time exposure, color temperature, contrast ratio measurement
- **Settings**: Voice preferences, accent color, wallpaper, AI name, profile

---

## Update v1 - Initial Scaffold

- [x] Create React 19 + Tailwind 4 + Express + tRPC + Manus Auth template
- [x] Setup database schema with users, chat_messages, location_projects, location_photos tables
- [x] Implement Manus OAuth login flow
- [x] Create Chat page with AI message history
- [x] Create Viewfinder page with camera feed and composition overlays
- [x] Create Light Meter page with exposure and color temperature measurement
- [x] Create Sun Tracker page with sun position and AR overlay
- [x] Create Settings page with voice and preference options
- [x] Deploy initial version

## Update v2 - Location Scout

- [x] Create LocationScout page with camera feed and photo capture
- [x] Add location detection (geolocation API)
- [x] Add AI analysis of location photos (analyzeLocation procedure)
- [x] Add location project creation and photo storage
- [x] Add photo gallery in project detail view
- [x] Create LocationProjects page to list and view saved projects
- [x] Add project deletion
- [x] Deploy updated version

## Update v3 - Location Scout Map

- [x] Add Leaflet map to LocationScout showing current location
- [x] Add map pin for current location
- [x] Add "Save Location" button to save GPS coordinates to project
- [x] Add location list in project detail view
- [x] Display saved locations on map with pins
- [x] Add location detail card with GPS coordinates and photos
- [x] Deploy updated version

## Update v4 - Image Generation

- [x] Add image generation to Chat (generateImage procedure)
- [x] Add image generation to LocationScout (generateLocationImage for concept art)
- [x] Display generated images in chat and scout results
- [x] Add image download button
- [x] Deploy updated version

## Update v5 - Voice & TTS

- [x] Settings: Add TTS voice selection dropdown
- [x] Settings: Detect available voices via speechSynthesis.getVoices()
- [x] Settings: Add speech rate slider (0.5x - 2.0x)
- [x] Chat: Add voice toggle button in header
- [x] Chat: Speak AI responses using selected voice and rate
- [x] Chat: Add stop button while speaking
- [x] Deploy updated version

## Update v6 - Mic Input & Push-to-Talk

- [x] Chat: Add microphone permission request
- [x] Chat: Add push-to-talk button (hold to record, release to send)
- [x] Chat: Use Web Speech API (SpeechRecognition) for voice input
- [x] Chat: Display recognized text in real-time while recording
- [x] Chat: Send recognized text as chat message
- [x] Chat: Handle speech recognition errors gracefully
- [x] Deploy updated version

## Update v7 - Composition Overlays

- [x] Viewfinder: Add Rule of Thirds overlay toggle
- [x] Viewfinder: Add Golden Ratio overlay toggle
- [x] Viewfinder: Add Diagonal overlay toggle
- [x] Viewfinder: Add Triangle overlay toggle
- [x] Viewfinder: Add Center Cross overlay toggle
- [x] Viewfinder: Add Phi Grid overlay toggle
- [x] Viewfinder: Persist overlay preferences to localStorage
- [x] Deploy updated version

## Update v8 - Location Projects & Scout Results

- [x] LocationScout: Add "Save as Project" button to analysis results
- [x] LocationScout: Create project with AI analysis summary
- [x] LocationScout: Store analysis text and generated images with project
- [x] LocationProjects: Display project analysis summary in detail view
- [x] LocationProjects: Show analysis images in gallery
- [x] LocationProjects: Add "Add your OpenAI key to analyze" prompt (removed in v13)
- [x] Add "Save as Project" button to LocationScout results
- [x] Add FolderOpen button in LocationScout header to navigate to /projects
- [x] Add /projects route to App.tsx
- [x] Hide bottom nav on /projects page
- [x] Add Leaflet CSS to index.html
- [x] 13 tests passing
- [x] 0 TypeScript errors
- [x] Deploy updated version

## Update v9 - Referral Sign-Up Gate

- [x] Create AuthGate component: shown when unauthenticated user tries AI features
- [x] AuthGate shows app description, "Sign up for Manus" button linking to referral URL
- [x] AuthGate also shows "Log in" button for existing users
- [x] Apply AuthGate to Chat page (AI chat)
- [x] Apply AuthGate to Location Scout page (AI vision + image generation)
- [x] Referral URL: https://manus.im/invitation/Q123Y5EWI013XF?utm_source=invitation&utm_medium=social&utm_campaign=copy_link
- [x] Non-AI pages (Viewfinder, Light Meter, Sun Tracker) remain freely accessible
- [x] Deploy updated version

## Update v10 - Feature Batch

### Quick Wins
- [x] Viewfinder: Remove 14mm focal length
- [x] Viewfinder: Add Golden Ratio, Diagonal, Triangle, Center Cross, Phi Grid composition overlays
- [x] Chat: Replace mic icon with large push-to-talk button (hold to record, release to send)
- [x] Light Meter: Add false color exposure overlay toggle (zebra/false color on camera feed)
- [x] App: Add in-app Features page listing all available tools and capabilities
- [x] App: Add update changelog/what's new section accessible from Settings or Features page

### Medium
- [x] Settings: Chat background — allow image or video upload (stored in S3/CDN)
- [x] Settings: Add Thai women voice options (th-TH voices via Web Speech API)
- [x] Scout: Allow unauthenticated users to take/upload location photos and save projects (only AI analysis requires login)

### Advanced
- [x] Scout: Photogrammetry/LiDAR 3D scan option — research WebXR/device LiDAR API feasibility
- [x] Scout: Build 3D representation viewer for scanned locations
- [x] Scout: Store 3D scan data to location project in IndexedDB

## Update v11 - Voice & Features UX

- [x] Settings: Replace static Thai voice list with dynamic speechSynthesis.getVoices() detection
- [x] Settings: Show all available Asian female voices (Thai, Japanese, Korean, Chinese, Vietnamese)
- [x] Settings: Add voice preview button (plays sample sentence in selected voice)
- [x] Settings: Group voices by language with clear labels
- [x] Chat: Add info/sparkle icon button in header to open Features & What's New modal
- [x] Chat: Features modal shows full feature list and changelog content
- [x] Settings: Remove Features & Updates link from Settings page
- [x] App: Remove /features route (or keep as fallback, hidden from nav)
- [x] Test and redeploy

## Update v12 - User Isolation & Per-User Tokens

- [ ] Database: Add user_api_token column to users table (encrypted, unique)
- [ ] Database: Create migration to add user_api_token column
- [ ] Backend: Generate unique JWT token on user login/signup (include user ID, exp)
- [ ] Backend: Store encrypted token in database for audit/revocation
- [ ] Backend: Add token validation middleware for AI procedures
- [ ] Backend: Modify all AI procedures (chat, analyzeLocation, generateImage, etc.) to require valid user token
- [ ] Backend: Return 401 Unauthorized if token is missing or invalid
- [ ] Frontend: Store user token in localStorage after login
- [ ] Frontend: Send token in Authorization header (Bearer) with all AI requests
- [ ] Frontend: Handle 401 errors by clearing token and prompting re-login
- [ ] Test: Verify one user's token doesn't work for another user's requests
- [ ] Test: Verify AI calls without token are rejected
- [ ] Deploy updated version

## Update v13 - BYOK (Bring Your Own OpenAI Key)

- [x] Revert Option B: remove userApiToken from schema, remove generateUserApiToken/verifyUserApiToken from db.ts
- [x] Revert Option B: remove jwtSecret from env.ts (keep cookieSecret)
- [x] Settings: Add OpenAI API key input field with show/hide toggle
- [x] Settings: Add instructions and link to https://platform.openai.com/api-keys
- [x] Settings: Validate key on entry with a test call, show green checkmark or error
- [x] Settings: Store key in localStorage under "openai_api_key"
- [x] Backend: All AI procedures accept optional apiKey in input
- [x] Backend: Use user-provided apiKey if present, otherwise return error (no fallback to owner key)
- [x] Frontend: Read key from localStorage and send with every AI request
- [x] Frontend: If no key set, show friendly prompt directing user to Settings
- [x] Test and redeploy (16 tests passing)

## Update v14 - Scout & Light Meter Overhaul

### Scout - Open to All Users
- [ ] Remove NoApiKeyPrompt gate from LocationScout — all users can use Scout
- [ ] Allow creating projects, pinning locations, adding photos without API key
- [ ] Show "Analyze with AI" button only when API key is set; otherwise show "Add API key to analyze"
- [ ] Unauthenticated users can still take/save photos and create location projects

### Scout Map - Street View & Navigation
- [ ] On map pin tap: open Street View modal for that GPS location (Google Maps JS API)
- [ ] Street View modal: full-screen panorama viewer, close button
- [ ] Route navigation: "Plan Route" button in LocationProjects to string locations together
- [ ] Route view: ordered list of locations with drag-to-reorder
- [ ] Route map: draw directions between locations using Google Maps Directions API
- [ ] Route: show total distance and estimated drive time

### Light Meter - ARRI False Color
- [ ] Replace current false color with ARRI-standard false color scale
- [ ] ARRI false color: Purple (0-4 IRE), Blue (5-10), Grey (10-40), Green (40-50), Pink (50-70), Yellow (80-95), Red (95-100)
- [ ] Show false color legend/key overlay on screen

### Light Meter - Stabilized Values
- [ ] Color temperature: use exponential moving average (EMA alpha=0.05) to smooth values
- [ ] Contrast ratio: use 5th/95th percentile luminance (not min/max) to avoid spike noise
- [ ] Contrast ratio: display as both ratio (4:1) AND stops (2 stops)
- [ ] EV: rolling average over ~30 frames
- [ ] All values: update at most every 500ms to avoid visual noise

### Light Meter - Camera Selection
- [ ] Add front/rear camera toggle to Light Meter
- [ ] Add front/rear camera toggle to Color Temperature tool
- [ ] Add front/rear camera toggle to Sun Tracker (AR mode)
- [ ] Persist camera preference per tool in localStorage

- [ ] Test and deploy

## Update v15 - Error Messaging & Scout New Project

- [ ] Improve all AI error messages to be plain-English with clear fix instructions
- [ ] QUOTA_EXCEEDED: explain OpenAI billing limit, link to platform.openai.com/account/billing
- [ ] INVALID_API_KEY: explain key is wrong/revoked, direct to Settings to re-enter
- [ ] NO_API_KEY: explain no key set, direct to Settings
- [ ] Rate limit (429): explain too many requests, suggest waiting 60 seconds
- [ ] Network errors: explain connectivity issue, suggest retry
- [ ] Generic server errors: plain-English fallback message
- [ ] Scout: Add "New Project" button visible on Scout page at all times
- [ ] Scout: New project form with name field, optional notes, GPS auto-fill
- [ ] Scout: Created project opens in detail view ready to add photos
- [ ] Deploy updated version

## Update v16 - Manus API Key BYOK

- [ ] Backend: Switch AI calls from OpenAI endpoint to Manus API endpoint (VITE_FRONTEND_FORGE_API_URL compatible)
- [ ] Backend: Use user-provided Manus API key (x-user-api-key header) for all AI calls
- [ ] Backend: Update error detection for Manus API responses (401, 429, quota errors)
- [ ] Settings: Rename "OpenAI API Key" to "Manus API Key"
- [ ] Settings: Update instructions to explain how to find Manus API key in Manus account
- [ ] Settings: Update validation call to use Manus API endpoint
- [ ] Settings: Update link from platform.openai.com to manus.im account settings
- [ ] Chat: Update all error messages to reference Manus instead of OpenAI
- [ ] Chat: QUOTA_EXCEEDED message links to Manus account billing page
- [ ] Chat: INVALID_API_KEY message directs to Manus API key settings
- [ ] NoApiKeyPrompt: Update copy to say "Manus API Key" and link to Manus
- [ ] Deploy updated version

## Update v17 - Manus Login Gate & New Project

- [x] routers.ts: Switch all AI procedures to protectedProcedure (requires Manus login)
- [x] routers.ts: Use invokeLLM and generateImage helpers (built-in Forge API key)
- [x] SettingsPage: Remove BYOK/OpenAI API key section entirely
- [x] NoApiKeyPrompt: Rewrite as Manus login prompt with referral link
- [x] LocationScout: Update analyze button to check isAuthenticated instead of hasApiKey
- [x] LocationScout: Update "Sign in to Analyze" button to redirect to Manus login
- [x] LocationScout: Fix "Photos saved locally" text to mention Manus login
- [x] LocationScout: Add New Blank Project button and modal (name input, GPS auto-fill, navigate to /projects)
- [x] Chat: Update error messages to reflect Manus login flow
- [x] Update ai-chat.test.ts for protectedProcedure architecture (16 tests passing)
- [ ] Deploy updated version

## Update v18 - OAuth Login Fix

- [ ] Diagnose: check getLoginUrl() generates correct redirect URL with origin
- [ ] Diagnose: check /api/oauth/callback handler completes and sets session cookie
- [ ] Diagnose: check trpc.auth.me.useQuery() returns user after login
- [ ] Diagnose: check useAuth() hook reflects authenticated state in UI
- [ ] Fix: ensure login button redirects to correct OAuth URL
- [ ] Fix: ensure callback sets cookie and redirects back to app
- [ ] Fix: ensure auth state is re-fetched after redirect back to app
- [ ] Test login flow end-to-end
- [ ] Deploy updated version

## Update v19 - OAuth Login Deep Fix

- [ ] Check cookie SameSite/Secure settings in production (cross-origin issues)
- [ ] Check OAuth callback redirect URL matches registered app URL exactly
- [ ] Add debug logging to /api/oauth/callback to trace token exchange
- [ ] Verify session cookie is being set and read correctly after redirect
- [ ] Check if trpc.auth.me returns user after login in production
- [ ] Fix identified issue and verify login works end-to-end
- [ ] Deploy updated version

## Update v20 - Scout Features, OAuth Fix, Sun Tracker, Thai Voices

### Scout Feature Additions
- [x] Add ability to upload photos to existing location projects
- [x] Make project names editable with Edit button and dialog
- [x] Make GPS coordinates clickable to open Google Maps navigation
- [x] Add "Add Photos" button to detail view
- [x] Show dashed upload area when no photos exist

### OAuth Login Fix
- [x] Add debug logging to OAuth callback handler
- [x] Add debug logging to authenticateRequest
- [x] Fix cookie domain handling for cross-subdomain cookies in production
- [x] Ensure session cookie is set with proper domain for manus.space
- [x] Add frontend refetch trigger after OAuth redirect

### Sun Tracker Device Orientation Calibration
- [x] Verify DeviceOrientation API: sun and arc stay locked in sky (already implemented)
- [x] Sun position calibrated to phone's actual heading/tilt (already working)
- [x] Drag-to-rotate time slider already shows sun position relative to user's location
- [x] Time scrubbing updates sun position correctly

### More Thai Voice Options
- [x] Add 5+ additional Thai female voice options to ASIAN_PRESETS
- [x] Added: Premwadee (Warm), Achara (Clear), Niwat (Deep), Mon (Soft), Somsi (Bright), Komsi (Gentle)
- [x] Voice preview functionality already available
- [x] Persist selected Thai voice preference to localStorage (already working)

### Testing & Deployment
- [x] All 16 tests passing
- [x] 0 TypeScript errors
- [x] Create checkpoint
- [x] Deploy updated version