# Should-Be-Free Beta Testing Guide (v0.1.0)

Welcome to the v1 beta of **Should-Be-Free Expense Tracker** — a free, privacy-first, 100% offline voice & text expense tracker powered by on-device AI (`@should-be-free/local-action-engine`).

---

## 1. Installing on Android (`arm64-v8a`)

1. Download the beta APK (`should-be-free-beta-arm64-v8a-release.apk`) from:
   - The local build output (`dist/`), **or**
   - GitHub Actions → **Android Beta APK Build** → **Artifacts** → `should-be-free-android-arm64-v8a-apk`.
2. On your Android phone, open the downloaded `.apk` file.
3. If prompted, allow **Install unknown apps** for your browser or file manager.
4. Open **Should-Be-Free** and grant **Microphone** permission when asked (used solely for on-device speech recognition).

### Building the Android APK yourself
```bash
./scripts/build-android-apk.sh release
```

---

## 2. Installing on iPhone (iOS)

Because iOS apps must be compiled with Xcode on macOS and signed with an Apple Developer certificate, choose one of these two paths:

### Option A: Build with Xcode on a Mac (Free Apple ID)
```bash
npm ci
cd apps/expense-tracker
npx expo prebuild --platform ios --clean
cd ios
pod install
open ShouldBeFree.xcworkspace
```
Select your iPhone in Xcode, choose your Personal Team under **Signing & Capabilities**, and press **Run**.

### Option B: EAS Build / TestFlight or GitHub Actions
- Trigger **GitHub Actions → iOS Beta Build** (`ios-build.yml`) on `macos-15` to verify `expo prebuild --platform ios`, `pod install`, and `xcodebuild`.
- Or build a signed preview/TestFlight build via EAS:
  ```bash
  cd apps/expense-tracker
  eas build --platform ios --profile preview
  ```

---

## 3. On-Device AI Models & RAM Profiles

After launching the app, go to **Settings → AI & Voice**:

| Profile | Target Phone RAM | Model | Approx. Active RAM | Behavior |
|---|---|---|---|---|
| **Rule-Only** | Any phone (<4 GB) | Deterministic Tier 2 parser | ~0 MB extra | Instant (<10 ms), zero download |
| **Light** | **4 GB RAM** phones | Qwen3.5-0.8B / FunctionGemma 270M (Q4) | ~250–900 MB | Fast offline parsing; recommended fallback on 4 GB devices |
| **Smart** | **6 GB+ RAM** phones | Qwen3-1.7B / Qwen3.5-2B (Q4) | ~1.2–1.5 GB | Best accuracy on Indian English & multi-item sentences |

- On supported newer iPhones (iOS 26+ with Apple Intelligence), **Tier 0 (Apple Foundation Models)** runs automatically with **0 MB download and 0 MB app RAM**.
- Download models over Wi-Fi once; after that, **no internet connection is ever required**.

---

## 4. Offline Speech & Whisper Fallback

- **Primary (default):** Free OS offline speech recognition (`SpeechAnalyzer` on iOS 26+, offline `SpeechRecognizer` on Android).
- **Fallback:** Enable **Offline Whisper Fallback** in **Settings → AI & Voice** to download `whisper-tiny.en` (~75 MB) via `whisper.rn` so older phones stay 100% offline.

---

## 5. Airplane Mode Verification & Troubleshooting

To verify true zero-network behavior:
1. Turn **Airplane Mode ON** (Wi-Fi and mobile data off).
2. Tap the **Mic** or **Type** dock on the Home screen and try:
   - `"Paid 120 for chai and 350 for lunch via UPI"`
   - `"Spent $5 on coffee via Credit Card yesterday"`
   - `"Change last to 400"` / `"Delete last"`
3. Confirm the **Confirm-and-Save** card appears immediately with editable chips and saves to SQLite.

### Troubleshooting
- **App feels slow or reloads on a 4 GB Android phone:** Switch **Settings → AI & Voice → Model Profile** to **Light** (or **Rule-Only** when battery is below 15%).
- **Voice capture says offline STT unavailable:** Download the **whisper.rn** fallback model in **Settings → AI & Voice** while on Wi-Fi, then retry in Airplane Mode.
- **Model download interrupted:** Reopen **Settings → AI & Voice** and tap **Resume**; SHA-256 / GGUF header checks prevent corrupt files from activating.
- **Backup your data:** Use **Settings → Data & Backup** to export CSV (RFC-4180) or full versioned JSON backup before installing newer beta builds.
