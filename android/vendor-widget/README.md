# Yardit Vendor · VR.E13

Internal Android companion for testing the home screen widget alongside Yardit. Android 8 or newer. No Play submission or production signing key. Version 0.3 uses a new internal signing identity. Remove only the earlier Yardit Vendor test app before installing.

## Phone test

Open /VendorWidget in Chrome as a Yardit administrator. Install the signed package. In Yardit Vendor choose Connect to Yardit. Enter the six characters on the phone's approval page in Chrome. A connection lasts seven days and can be revoked at /VendorWidget. Choose your business, add the widget and select your hours. Check in should open a private GPS confirmation over the launcher. My stop controls the single active private stop. Verify the pin on the admin map and confirm it vanishes after ending. No public posting or plan usage.

## Build and verify

Use JDK 21, zip, unzip, Android platform 36, Build Tools 36.0.0 and Maven 3.9. Set ANDROID_HOME and set WIDGET_BUILD_DIR to a private build directory outside git with the internal signing identity. A fresh build directory produces a new test key and cannot update previous installations. Run bash build.sh, then bash test.sh. After verifying the signed build, run python3 package-download.py "$WIDGET_BUILD_DIR/Yardit_Vendor_Widget_Test.apk". The generated file belongs to the backend only. Its SHA-256 digest is checked before each browser download.

The private test routes are /VendorWidget and /VendorQuickCheckIn. Unit tests run with node --test src/lib/__tests__/widgetTest.test.js from the repository root. For a Play release, integrate the widget provider into the production Android host and separately approve the public check-in workflow.
