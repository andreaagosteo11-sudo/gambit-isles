# Gambit Isles

Chess pieces at war over islands. Every square you cross becomes yours.
Plain HTML/CSS/JavaScript (canvas), no engine. Android via Capacitor, Windows and Linux via Tauri.

## Layout
- `src/core.js` — rules, map generator, AI (no DOM)
- `src/art.js` — all sprites as vector shapes
- `src/app.js` — renderer, input, screens
- `src/platform.js` — Android/desktop bridge (saves, back button, exit, fullscreen)
- `src/shell.html` — page and styles
- `scripts/build.mjs` — bundles everything (and the fonts) into `dist/index.html`
- `test/sim.cjs` — rule checks + 72 AI-vs-AI games
- `capacitor.config.json` — Android app; `src-tauri/` — desktop app
- `.github/workflows/build.yml` — builds APK, Windows .exe/.msi, Linux AppImage/.deb

## From Termux (phone)
```sh
pkg update && pkg install git gh nodejs unzip
termux-setup-storage                     # lets Termux see your Downloads folder
cd ~ && unzip ~/storage/downloads/gambit-isles.zip && cd gambit-isles

npm test                                 # optional: engine tests
npm run fonts && npm run build           # optional: build the game
npm run serve                            # optional: open http://localhost:8080 in your phone browser

git init -b main && git add -A && git commit -m "Gambit Isles 0.1.0"
gh auth login                            # choose GitHub.com, HTTPS, log in with browser
gh repo create gambit-isles --private --source=. --push
```
GitHub Actions now builds everything (about 10–15 minutes). Then:
```sh
gh run watch                             # follow the build
gh run download -n android -D ~/storage/downloads/gambit-isles   # debug APK to Downloads
```
Open the APK from your Downloads to install it (allow "install unknown apps" for your file manager).
Windows/Linux files: `gh run download -n desktop-Windows` / `-n desktop-Linux`.

Don't run `npm install` in Termux: the Android and Tauri tools don't run on a phone, and you don't need them there.

## Releases
Bump `"version"` in `package.json`, then:
```sh
git commit -am "v0.2.0" && git tag v0.2.0 && git push && git push --tags
```
The workflow attaches the APK, Windows installer and portable .exe, AppImage and .deb to a GitHub Release.

## Signing the Android app (needed for the Play Store)
Create the key once, on a computer with Java (or in Termux: `pkg install openjdk-21`):
```sh
keytool -genkey -v -keystore release.jks -alias gambit -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 release.jks > release.b64
```
Keep `release.jks` and its passwords backed up somewhere safe: if you lose them you can never update the app on the Play Store.
Add repo secrets (GitHub → Settings → Secrets and variables → Actions):
`ANDROID_KEYSTORE_BASE64` (contents of release.b64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_PASSWORD`, `ANDROID_KEY_ALIAS` (`gambit`).
Next build also produces a signed `gambit-isles.apk` and `gambit-isles.aab` (upload the .aab to Play).

## App id
`com.gambitisles.app` (in `capacitor.config.json` and `src-tauri/tauri.conf.json`). Change it before the first Play Store upload — it can't change later.

## Windows note
Unsigned .exe files show a SmartScreen warning ("More info → Run anyway"). A code-signing certificate removes it.
