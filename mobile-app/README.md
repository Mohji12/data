# CCC Learn (Expo — Android first)

Student mobile app: sign in, 3-step registration, Razorpay payment, dashboard shell. **Staff** can use **Admin sign in** for a lightweight admin area (dashboard, user search).

## Prerequisites

- Node 20+
- [Expo CLI](https://docs.expo.dev/) / `npx expo`
- For **payments**: [EAS](https://expo.dev/eas) **development build** (Razorpay does not run in Expo Go)

## Setup

```bash
cd mobile-app
cp .env.example .env   # edit EXPO_PUBLIC_API_URL if needed
npm install
npx expo start
```

## API

Default production API: `https://api.harishcriticalcareclasses.com` (override with `EXPO_PUBLIC_API_URL`).

## Manual QA

1. Register → personal → professional → pay (dev build) → success → sign in  
2. Dashboard home shows summary  
3. Profile → sign out → sign in again  
4. Open app on second device with same account → first device should sign out within ~45s (session check)

## Android development build (Razorpay)

1. Install EAS CLI: `npm i -g eas-cli`  
2. Log in: `eas login`  
3. Link project: `eas init` (updates `app.config.ts` `extra.eas.projectId`)  
4. Build APK: `eas build --profile development --platform android`  
5. Install APK on device and run with `npx expo start --dev-client`

### APK install: “problem parsing the package”

That message usually means the phone did **not** get a complete, valid `.apk` (not a bad EAS build).

1. Use a file that ends in **`.apk`** (e.g. `CCC-Learn-dev-client.apk`), not `application-…` with no extension.
2. Prefer **USB**: copy `e:\data-main\CCC-Learn-dev-client.apk` from your PC, or install with USB debugging:  
   `adb install -r CCC-Learn-dev-client.apk` (shows the real error if install fails).
3. Or on the phone: open the [Expo build page](https://expo.dev/accounts/mohji/projects/ccc-learn/builds) → **Install** (Chrome). Wait until **~270 MB** finishes; do not open a partial download.
4. Phone needs **Android 7+** (app `minSdkVersion` 24) and **~600 MB** free storage.
5. **Install unknown apps**: allow your Files app or Chrome to install APKs (Settings → Apps → Special access).

We ship `expo-build-properties` with `useLegacyPackaging: true` on Android to reduce OEM sideload issues; rebuild with `eas build` after changing `app.config.ts`.

### Other ways to install (if the phone still says “parsing package”)

Phone browsers often save a **broken** file. Prefer one of these:

| Method | What to do |
|--------|------------|
| **USB + adb (best)** | Copy APK from PC with USB **File transfer**, or run `mobile-app\scripts\install-dev-apk.ps1` with USB debugging on. |
| **Smaller APK** | `eas build --profile development-phone --platform android` (arm64-only, ~40–50 MB). |
| **Google Play internal** | `eas build --profile production --platform android` → upload `.aab` in [Play Console](https://play.google.com/console) → **Internal testing** → testers install from Play Store (no sideload). |
| **Build + install from PC** | JDK 17+, USB debugging: `npx expo prebuild` then `npx expo run:android --device` (no manual APK). |

On the phone, check downloaded file **Properties / Details**: size should be **~97 MB** (latest build) or match the Expo build page. A few MB means a failed download.

### Razorpay dashboard

- Create / use Android app with package name `com.harishcriticalcare.classes`  
- Ensure server `PAYMENT_KEY_ID` / secret match the environment you test against  
- Use test mode keys until go-live

## Scripts

| Command | Purpose |
|---------|---------|
| `npm start` | Metro + Expo dev server |
| `npm run android` | Open on Android emulator (Expo Go or dev client) |

## Admin (full web parity in app)

After **Admin sign in**, the app loads the **same React admin panel** as the website inside a secure WebView (dashboard, users, videos, exams, mail, payments, settings, etc.). Use the **Menu** button in the panel to navigate — same as mobile browser.

1. Student login → **Admin sign in** → username + password (not student email).
2. Set `EXPO_PUBLIC_WEB_URL` if the public site is not `https://harishcriticalcareclasses.com` (e.g. local Vite: `http://10.0.2.2:8080` on Android emulator).
3. `EXPO_PUBLIC_API_URL` must match what that web build uses (`VITE_API_URL`).

CSV/PDF exports use the system share sheet (requires a recent deploy of the web app with mobile download bridge).

Sign out from the admin sidebar, or you will return to the app admin login screen.

## Student features (in app)

- **Home** — summary, extension banner, quick links  
- **Videos** — folders, search, WebView player (Vimeo/YouTube embed)  
- **Mock tests** — start / resume / finish, results  
- **Profile** — payments, extend, certificate, sign out  
- **Forgot password** — OTP request + reset  

Razorpay (registration + extension) requires a **development build**, not Expo Go.