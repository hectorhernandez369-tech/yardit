import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.*;
import javax.imageio.ImageIO;
import static java.nio.charset.StandardCharsets.US_ASCII;

/**
 * Run from the repo root with JDK 17+ on the NEXT Base44 Android export,
 * before signing with the Play upload key. The output is intentionally unsigned.
 * java android/release/YarditNotificationIcon.java fresh.aab branded-unsigned.aab
 * java android/release/YarditNotificationIcon.java --check branded-signed.aab
 * Check verifies icons only. Verify the signature separately with jarsigner.
 */
class YarditNotificationIcon {
    static final String APP = "com.base690f554506edf795e5d84121.app";
    static final String PREFIX = "base/res/drawable";
    static final String FILE = "/notification.png";
    static final Map<String,Integer> SIZES = Map.of(
        "",36, "-mdpi",24, "-hdpi",36, "-xhdpi",48, "-xxhdpi",72, "-xxxhdpi",96);
    // Fail on an unfamiliar export rather than replace another brand or a new custom icon.
    static final Map<Integer,String> BELLS = Map.of(
        24,"e8cd1a6b270ef69d297569d00f079ee394cd10049d906d9df77d4836556c7715",
        36,"e70ac668bfd45a6c4a064f98e2dd54415b663494c4ee2901279f63b51059f86e",
        48,"2b9008fd20599f55b838c4ab8930092f4578b2c4438d3e458a15eb7a04b66734",
        72,"3105d740e1853cd70d4b81aed0b3e3432f7b6225a1a572916e7f4efdb031a205",
        96,"25605dffa454c34777e9681f41ad3d2ead8c4e4be7e49f4e378e8bf12489633e");

    static byte[] read(ZipFile z, String name) throws IOException {
        var entry = z.getEntry(name);
        if (entry == null) throw new IOException("Missing " + name);
        try (var in = z.getInputStream(entry)) { return in.readAllBytes(); }
    }

    static Map<String,byte[]> resources() throws IOException {
        var badge = Files.readAllBytes(Path.of("public/yardit-notification-badge-72.png"));
        var image = ImageIO.read(new ByteArrayInputStream(badge));
        if (image == null || image.getWidth()!=72 || image.getHeight()!=72 || !image.getColorModel().hasAlpha())
            throw new IOException("Expected Yardit 72px transparent badge");
        var files = new HashMap<String,byte[]>();
        for (var size : SIZES.entrySet()) {
            int n = size.getValue();
            String name = PREFIX + size.getKey() + FILE;
            if (n == 72) { files.put(name, badge); continue; }
            var bitmap = new BufferedImage(n,n,BufferedImage.TYPE_INT_ARGB);
            var g = bitmap.createGraphics();
            try {
                g.setRenderingHint(RenderingHints.KEY_INTERPOLATION,RenderingHints.VALUE_INTERPOLATION_BICUBIC);
                g.drawImage(image,0,0,n,n,null);
            } finally { g.dispose(); }
            var out = new ByteArrayOutputStream();
            ImageIO.write(bitmap,"png",out);
            files.put(name,out.toByteArray());
        }
        return files;
    }

    static void check(ZipFile z, Map<String,byte[]> images, boolean branded) throws Exception {
        var manifest = new String(read(z,"base/manifest/AndroidManifest.xml"),US_ASCII);
        if (!manifest.contains(APP) || !manifest.contains("com.google.firebase.messaging.default_notification_icon"))
            throw new IOException("Expected the Yardit Android app with FCM notification metadata");
        Set<String> paths = new HashSet<>();
        for (var entry : Collections.list(z.entries())) {
            String name = entry.getName();
            if (name.startsWith(PREFIX) && name.endsWith(FILE)) paths.add(name);
        }
        if (!paths.equals(images.keySet())) throw new IOException("Unexpected icon layout. Review the new export.");
        for (var size : SIZES.entrySet()) {
            String name = PREFIX + size.getKey() + FILE;
            var bytes = read(z,name);
            if (branded) {
                if (!Arrays.equals(bytes,images.get(name))) throw new IOException("Incorrect Yardit icon at "+name);
            } else {
                var hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
                if (!hash.equals(BELLS.get(size.getValue()))) throw new IOException("Unknown input icon at "+name);
            }
        }
    }

    public static void main(String[] args) throws Exception {
        if (args.length!=2) throw new IllegalArgumentException("Supply input.aab output-unsigned.aab or --check signed.aab");
        boolean verify = args[0].equals("--check");
        var images = resources();
        var target = Path.of(args[1]).toAbsolutePath();
        try (var input = new ZipFile(verify ? args[1] : args[0])) {
            check(input,images,verify);
            if (verify) { System.out.println("Verified all six Yardit notification icons."); return; }
            if (Files.exists(target)) throw new IOException("Choose a new output file.");
            var temp = Files.createTempFile(target.getParent(),"yardit-", ".aab");
            try {
                try (var output = new ZipOutputStream(new BufferedOutputStream(Files.newOutputStream(temp)))) {
                    for (var entry : Collections.list(input.entries())) {
                        String name = entry.getName();
                        // The previous JAR signature does not cover the new resources.
                        if (name.matches("(?i)META-INF/(MANIFEST[.]MF|[^/]+[.](SF|RSA|DSA|EC)|SIG-[^/]+)")) continue;
                        var copy = new ZipEntry(name);
                        copy.setTime(entry.getTime());
                        copy.setMethod(entry.getMethod());
                        byte[] replacement = images.get(name);
                        if (entry.getMethod()==ZipEntry.STORED) {
                            var crc = new CRC32();
                            if (replacement!=null) crc.update(replacement);
                            copy.setCrc(replacement==null ? entry.getCrc() : crc.getValue());
                            copy.setSize(replacement==null ? entry.getSize() : replacement.length);
                        }
                        output.putNextEntry(copy);
                        if (replacement!=null) output.write(replacement);
                        else try (var in = input.getInputStream(entry)) { in.transferTo(output); }
                        output.closeEntry();
                    }
                }
                try (var result = new ZipFile(temp.toFile())) { check(result,images,true); }
                Files.move(temp,target);
            } finally { Files.deleteIfExists(temp); }
            System.out.println("Six Yardit icons verified. Sign this new bundle with the upload key before submission.");
        }
    }
}
