package hu.eladasinaplo.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.DocumentsContract;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/** Amit a beágyazott böngésző nem tud: fájl mentése a felhasználó által választott helyre, és nyomtatás. */
@CapacitorPlugin(name = "Telefon")
public class TelefonPlugin extends Plugin {

    private File pending() {
        return new File(getContext().getCacheDir(), "mentendo");
    }

    @PluginMethod
    public void save(PluginCall call) {
        try (OutputStream out = new FileOutputStream(pending())) {
            out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
        } catch (IOException | IllegalArgumentException e) {
            call.reject("Nem sikerült előkészíteni a fájlt.", e);
            return;
        }
        // A rendszer a háttérbe kerülő app hívását eltárolja; egy képekkel teli mentés ott már összeomlást okozna.
        call.getData().remove("data");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type", "application/octet-stream"))
            .putExtra(Intent.EXTRA_TITLE, call.getString("name"));
        try {
            startActivityForResult(call, intent, "saved");
        } catch (ActivityNotFoundException e) {
            call.reject("Ezen a telefonon nincs fájlkezelő, ezért nem sikerült menteni.", e);
        }
    }

    @ActivityCallback
    private void saved(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
        getBridge().execute(() -> {
            try {
                if (uri != null) copy(uri);
                call.resolve(new JSObject().put("saved", uri != null));
            } catch (IOException | SecurityException e) {
                discard(uri);
                call.reject("Nem sikerült kiírni a fájlt. Válassz másik helyet, vagy szabadíts fel tárhelyet.", e);
            } finally {
                pending().delete();
            }
        });
    }

    private void copy(Uri uri) throws IOException {
        try (InputStream in = new FileInputStream(pending()); OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new IOException("Nem nyitható meg: " + uri);
            byte[] buffer = new byte[65536];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
        }
    }

    /** Félbemaradt mentés ne maradjon ott jó mentésnek látszó fájlként. */
    private void discard(Uri uri) {
        try {
            DocumentsContract.deleteDocument(getContext().getContentResolver(), uri);
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "Eladási napló");
        getBridge().executeOnMainThread(() -> {
            PrintManager manager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
            if (manager == null) {
                call.reject("Ezen a telefonon nem érhető el a nyomtatás.");
                return;
            }
            manager.print(
                name,
                getBridge().getWebView().createPrintDocumentAdapter(name),
                new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build()
            );
            call.resolve();
        });
    }
}
