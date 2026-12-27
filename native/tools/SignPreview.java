import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.File;
import java.io.FileInputStream;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;

// Local preview only. The key is never packaged with the application.
public final class SignPreview {
    public static void main(String[] args) throws Exception {
        final File output=new File(args[1]);
        final KeyStore store=KeyStore.getInstance("PKCS12");
        char[] pass=System.getenv("DIEJI_PREVIEW_KEY").toCharArray();
        try(FileInputStream f=new FileInputStream(args[2])) {
            store.load(f,pass);
        }
        String alias="dieji-local-preview";
        X509Certificate cert=(X509Certificate)store.getCertificate(alias);
        PrivateKey key=(PrivateKey)store.getKey(alias,pass);
        Arrays.fill(pass,'\0');
        var signer = new ApkSigner.SignerConfig.Builder(alias,key,List.of(cert)).build();
        new ApkSigner.Builder(List.of(signer))
            .setInputApk(new File(args[0])).setOutputApk(output)
            .setMinSdkVersion(28).setV1SigningEnabled(false)
            .setV2SigningEnabled(true).setV3SigningEnabled(true).setV4SigningEnabled(false)
            .setAlignmentPreserved(false).setDebuggableApkPermitted(false)
            .build().sign();
        var result = new ApkVerifier.Builder(output).build().verify();
        // The minimum supported OS uses v3. A verifier at API 27 selects v2,
        // so verify that signing block separately without changing minSdk.
        var v2 = new ApkVerifier.Builder(output).setMinCheckedPlatformVersion(27)
            .setMaxCheckedPlatformVersion(27).build().verify();
        if (!result.isVerified() || !result.isVerifiedUsingV3Scheme()
                || !result.getSignerCertificates().equals(List.of(cert))
                || !v2.isVerified() || !v2.isVerifiedUsingV2Scheme()
                || !v2.getSignerCertificates().equals(List.of(cert)))
            throw new IllegalStateException("APK verification failed: " + result.getErrors() + v2.getErrors());
        for (var warning:result.getWarnings()) System.err.println(warning);
        System.out.println("PASS APK v2 and v3 signatures, SHA-256 certificate " +
            HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded())));
    }
}
