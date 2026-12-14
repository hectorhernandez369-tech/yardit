# Yardit Vendor · VR.E6

Internal Android companion for testing the home screen widget alongside Yardit. Android 8 or newer. No Play submission or production signing key. The same application ID and v0.1 test signing identity allow an in-place upgrade. Any previous sample stop is discarded.

## Phone test

Open Yardit in Chrome while signed in as an administrator. Open Settings, Vendor widget, download the package, and add the widget to the home screen. Select a duration or a closing time, tap Check in, grant location in the browser, and confirm the marker. Verify it on the Yardit map. Pause, resume, and end the stop through My stop. Verify a second account sees no test stop. Also check denied GPS, expired time, network interruption and login return.

The Android launcher only sends time preferences or a request to manage a stop. It never stores GPS, credentials, or stop state. The signed-in page resolves the latest stop. Private stops are isolated from the public vendor data, subject to a four-hour limit, and can be tested any day. Ending deletes the test record. Expired records disappear from the map and are cleaned up on the next request.

## Build and verify

Use JDK 21, zip, unzip, Android platform 36, Build Tools 36.0.0 and Maven 3.9. Set ANDROID_HOME and set WIDGET_BUILD_DIR to a private build directory outside git with the internal signing identity. A fresh build directory produces a new test key and cannot update previous installations. Run bash build.sh, then bash test.sh. After verifying the signed build, run python3 package-download.py "$WIDGET_BUILD_DIR/Yardit_Vendor_Widget_Test.apk". The generated file belongs to the backend only. Its SHA-256 digest is checked before each browser download.

The private test routes are /VendorWidget and /VendorQuickCheckIn. Unit tests run with node --test src/lib/__tests__/widgetTest.test.js from the repository root. For a Play release, integrate the widget provider into the production Android host and separately approve the public check-in workflow.
