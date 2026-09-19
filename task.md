# Task Checklist - LocalFlux Implementation

- [ ] 1. Project Initialization & Scaffolding <!-- id: 1 -->
  - [ ] 1.1 Create `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts` <!-- id: 1.1 -->
  - [ ] 1.2 Setup Tauri 2 configuration (`tauri.conf.json`, `Cargo.toml`, capabilities) <!-- id: 1.2 -->
  - [ ] 1.3 Initialize Tauri Android scaffolding <!-- id: 1.3 -->
  - [ ] 1.4 Stage and commit logical step <!-- id: 1.4 -->

- [ ] 2. Rust Backend Core Architecture <!-- id: 2 -->
  - [ ] 2.1 Structured Error Types (`errors.rs`) <!-- id: 2.1 -->
  - [ ] 2.2 Native Process Manager with Process Group & Cancellation (`process/`) <!-- id: 2.2 -->
  - [ ] 2.3 Storage Manager with Safe Path & Atomic Operations (`storage/`) <!-- id: 2.3 -->
  - [ ] 2.4 Android Lifecycle & Recent-Apps Termination Handler (`lifecycle/`) <!-- id: 2.4 -->
  - [ ] 2.5 Media Commands and Download Orchestrator (`commands/`, `media/`) <!-- id: 2.5 -->
  - [ ] 2.6 Rust Unit Tests (`cargo test`) <!-- id: 2.6 -->
  - [ ] 2.7 Stage and commit logical step <!-- id: 2.7 -->

- [ ] 3. TypeScript Provider Engine & Download Manager <!-- id: 3 -->
  - [ ] 3.1 Core Types & MediaProvider Interface (`src/providers/types.ts`) <!-- id: 3.1 -->
  - [ ] 3.2 Provider Registry (`src/providers/registry.ts`) <!-- id: 3.2 -->
  - [ ] 3.3 YouTube Provider Implementation (`src/providers/youtube/`) <!-- id: 3.3 -->
  - [ ] 3.4 Spotify Adapter Implementation (`src/providers/spotify/`) <!-- id: 3.4 -->
  - [ ] 3.5 Direct URL Provider (`src/providers/direct/`) <!-- id: 3.5 -->
  - [ ] 3.6 Download Manager & Zustand Stores (`src/stores/`) <!-- id: 3.6 -->
  - [ ] 3.7 Stage and commit logical step <!-- id: 3.7 -->

- [ ] 4. Responsive Mobile-First Frontend UI <!-- id: 4 -->
  - [ ] 4.1 UI Component Kit & Base Layout (`src/components/`) <!-- id: 4.1 -->
  - [ ] 4.2 Converter Screen (URL input, preview card, format selector) <!-- id: 4.2 -->
  - [ ] 4.3 Active Downloads & Queue View (progress, ETA, speed, cancel button) <!-- id: 4.3 -->
  - [ ] 4.4 History Screen with playback/open/remove <!-- id: 4.4 -->
  - [ ] 4.5 Settings Screen (storage directory, concurrency, logs) <!-- id: 4.5 -->
  - [ ] 4.6 Stage and commit logical step <!-- id: 4.6 -->

- [ ] 5. Comprehensive Testing & Verification <!-- id: 5 -->
  - [ ] 5.1 Unit Tests for TS providers, sanitization, queue <!-- id: 5.1 -->
  - [ ] 5.2 Integration Tests for end-to-end flow <!-- id: 5.2 -->
  - [ ] 5.3 Rust process lifecycle & cancellation tests <!-- id: 5.3 -->
  - [ ] 5.4 Build & Lint Verification (`npm run build`, `npm run typecheck`, `npm run test`) <!-- id: 5.4 -->
  - [ ] 5.5 Android Build Verification (`npm run android:build`) <!-- id: 5.5 -->
  - [ ] 5.6 Stage and commit logical step <!-- id: 5.6 -->
