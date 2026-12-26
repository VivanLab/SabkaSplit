# Travel Khata Android (TWA wrap)

- Method: Trusted Web Activity (Bubblewrap-generated project), live PWA
  https://travel-khata.wingames.workers.dev kholta hai. Web update = app update,
  naya APK sirf icon/naam/package badalne par chahiye.
- Package `com.travelkhata.app`, version 1.0.0 (1), minSdk 24, targetSdk 36, portrait.
- Digital Asset Links live: https://travel-khata.wingames.workers.dev/.well-known/assetlinks.json
  (Worker route in src/worker.js + public/.well-known/assetlinks.json;
  run_worker_first me /.well-known/* joda gaya. Sirf travel-khata Worker deploy hua.)
- Build is VM me Gradle se nahi ho paya (Gradle daemon ka network is VM me
  reset hota hai), isliye `manual/build-manual.sh` se bana: Bubblewrap project +
  androidbrowserhelper 2.5.0 AARs (curl se download, manual/deps/) +
  aapt2/javac/d8/zipalign/apksigner, AAB bundletool se.
  Toolchain: ~/workspace/tools/android/ (JDK 17, SDK, Gradle, proxy-relay.py).
  Dobara build: `cd manual && ./build-manual.sh` (version badalna ho to
  script me --version-code/--version-name aur twa-manifest.json dono badlo).
- Signing: signing/ folder dekho — chaabi khoi to update band.
- Output: ~/workspace/your_files/travel-khata-android/Travel-Khata.apk (+ .aab)
- Play Store: developer account $25 one-time (alag faisla), AAB upload,
  Play App Signing on karne par Google ki chaabi ka fingerprint bhi
  assetlinks.json me jodna padega warna app me URL bar dikhega.
