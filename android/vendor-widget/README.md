# Yardit vendor widget · VR.E4

This internal Android package runs alongside Yardit. The app opens in Practice. Try a duration or an exact closing time, then Check in. Pause, resume and end affect the local sample only. The phone shares one preference across widget copies. Tap the heading to reopen setup and switch modes.

**Use Yardit test data** opens the private VR.E4 checkpoint in the browser. Sign in to Base44 and Yardit. Check for the vendor test data banner. Only a relative duration or absolute closing time goes into the link. The browser requests GPS and the vendor confirms the pin. My stop opens the authenticated controls. No browser login, GPS, access token or stop record is copied back to Android. The home screen in this mode always offers Check in and My stop. The signed-in page resolves the current stop whenever opened.

The widget supports Android 8+ and uses no Android permissions. The APK's temporary signing identity and application ID are for testing. Nothing here replaces the Play version.

## Build and verify

Use JDK 21, zip, unzip, Android platform 36, Build Tools 36.0.0 and Maven 3.9. Set ANDROID_HOME and run from this directory.

```sh
export WIDGET_BUILD_DIR="$(mktemp -d)"
bash build.sh
bash test.sh
```

The output directory contains the signed test APK, test key and intermediate files. Keep the key private and out of Git. The Android tests run on Robolectric API 35 and render the actual layouts at two widget widths. Web tests run from the app root.

```sh
node --test src/lib/__tests__/vendorQuickCheckIn.test.js src/lib/__tests__/vendorPilot.test.js
```

## Before distributing through the existing app

Integrate the provider, resources and action activity into Yardit's Android host. Use the host package's resources, existing launcher and signing configuration. Replace the pilot browser destination with the approved authenticated Yardit route. Keep the time parsing, server limits and confirmation. Remove the pilot launcher and practice-only logic for a public build. Test sign-in return, denied and allowed GPS, multiple businesses, midnight, pause, resume and expiration on devices before any Play release.
