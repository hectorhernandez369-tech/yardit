# Yardit Vendor · VR.E23

Internal Android companion for testing the home screen widget alongside Yardit. Android 8 or newer. Version 0.6 uses the same test signing identity as 0.5. This is a private admin trial with no Play submission, public check-in or plan usage.

## Phone test

Open https://yardit.app/VendorWidget in Chrome as a Yardit administrator. Install the signed update over the existing app. Confirm that your business selection and login survive the update. For a new installation, add Yardit Vendor to your home screen and use your Yardit login. Chrome approval lasts seven days and can be revoked on the download page.

On the home screen, tap the business name to switch businesses. Choose one to four hours or use Until for a custom closing time. Tap Check in. If prompted, allow precise location while using the app. The location service stops after a usable reading, cancellation or a 25-second timeout. The widget keeps that reading in memory pending confirmation. It requests no always-on access. Verify that Cancel creates no pin. Repeat and tap Confirm pin within 90 seconds. The widget should show Checked in only after Yardit responds.

Verify the private pin on your admin map. From the widget, pause, resume and end the stop. Verify the pin hides, returns and disappears respectively. Try turning off GPS, denying precision and testing offline. Sync after a lost connection to retrieve the actual stop before trying again. These everyday actions should never launch a Yardit page. Sign-in, Android permission settings and the optional Setup button are separate.

## Build and verify

Use JDK 21, zip, unzip, Android platform 36, Build Tools 36.0.0 and Maven 3.9. Set ANDROID_HOME and set WIDGET_BUILD_DIR to a private build directory outside git with the internal signing identity. A fresh build directory produces a new test key and cannot update previous installations. Run bash build.sh, then bash test.sh. After verifying the signed build, run python3 package-download.py "$WIDGET_BUILD_DIR/Yardit_Vendor_Widget_Test.apk". The generated file belongs to the backend only. Its SHA-256 digest is checked before each browser download.

The private test routes are /VendorWidget and /VendorQuickCheckIn. Unit tests run with node --test src/lib/__tests__/widgetTest.test.js from the repository root. For a Play release, integrate the widget provider into the production Android host and separately approve the public check-in workflow.
