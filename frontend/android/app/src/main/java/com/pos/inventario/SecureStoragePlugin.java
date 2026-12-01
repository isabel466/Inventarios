
package com.pos.inventario;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.AtomicFile;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.security.KeyStore;
import java.nio.charset.StandardCharsets;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

import org.json.JSONObject;

@CapacitorPlugin(name = "SecureStorage")
public class SecureStoragePlugin extends Plugin {

    private static final String KEY_ALIAS =
        "inventarios_session_key_v1";

    private static final String TRANSFORMATION =
        "AES/GCM/NoPadding";

    private AtomicFile vault() {
        return new AtomicFile(
            new File(
                getContext().getNoBackupFilesDir(),
                "inventarios_session_v1"
            )
        );
    }

    private SecretKey getKey(boolean create)
        throws Exception {

        KeyStore store =
            KeyStore.getInstance("AndroidKeyStore");

        store.load(null);

        if (store.containsAlias(KEY_ALIAS)) {
            return (SecretKey)
                store.getKey(KEY_ALIAS, null);
        }

        if (!create) {
            throw new IllegalStateException(
                "Session key unavailable"
            );
        }

        KeyGenerator generator =
            KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES,
                "AndroidKeyStore"
            );

        generator.init(
            new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT |
                KeyProperties.PURPOSE_DECRYPT
            )
            .setBlockModes(
                KeyProperties.BLOCK_MODE_GCM
            )
            .setEncryptionPaddings(
                KeyProperties.ENCRYPTION_PADDING_NONE
            )
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        );

        return generator.generateKey();
    }

    @PluginMethod
    public synchronized void save(PluginCall call) {

        String value = call.getString("value");

        if (
            value == null ||
            value.isEmpty() ||
            value.length() > 65536
        ) {
            call.reject("Invalid session");
            return;
        }

        AtomicFile file = vault();
        FileOutputStream output = null;

        try {
            Cipher cipher =
                Cipher.getInstance(TRANSFORMATION);

            cipher.init(
                Cipher.ENCRYPT_MODE,
                getKey(true)
            );

            byte[] encrypted = cipher.doFinal(
                value.getBytes(StandardCharsets.UTF_8)
            );

            JSONObject payload = new JSONObject();

            payload.put(
                "iv",
                Base64.encodeToString(
                    cipher.getIV(),
                    Base64.NO_WRAP
                )
            );

            payload.put(
                "data",
                Base64.encodeToString(
                    encrypted,
                    Base64.NO_WRAP
                )
            );

            output = file.startWrite();

            output.write(
                payload.toString().getBytes(
                    StandardCharsets.UTF_8
                )
            );

            file.finishWrite(output);
            output = null;

            call.resolve();

        } catch (Exception error) {

            if (output != null) {
                file.failWrite(output);
            }

            call.reject("Secure storage write failed");
        }
    }

    @PluginMethod
    public synchronized void load(PluginCall call) {

        try {
            AtomicFile file = vault();

            JSObject result = new JSObject();

            if (!file.getBaseFile().exists()) {
                result.put("found", false);
                call.resolve(result);
                return;
            }

            JSONObject payload = new JSONObject(
                new String(
                    file.readFully(),
                    StandardCharsets.UTF_8
                )
            );

            byte[] iv = Base64.decode(
                payload.getString("iv"),
                Base64.NO_WRAP
            );

            byte[] encrypted = Base64.decode(
                payload.getString("data"),
                Base64.NO_WRAP
            );

            Cipher cipher =
                Cipher.getInstance(TRANSFORMATION);

            cipher.init(
                Cipher.DECRYPT_MODE,
                getKey(false),
                new GCMParameterSpec(128, iv)
            );

            String value = new String(
                cipher.doFinal(encrypted),
                StandardCharsets.UTF_8
            );

            result.put("found", true);
            result.put("value", value);

            call.resolve(result);

        } catch (Exception error) {
            call.reject("Secure storage read failed");
        }
    }

    @PluginMethod
    public synchronized void clear(PluginCall call) {

        try {
            vault().delete();

            KeyStore store =
                KeyStore.getInstance("AndroidKeyStore");

            store.load(null);

            if (store.containsAlias(KEY_ALIAS)) {
                store.deleteEntry(KEY_ALIAS);
            }

            call.resolve();

        } catch (Exception error) {
            call.reject("Secure storage cleanup failed");
        }
    }
}
