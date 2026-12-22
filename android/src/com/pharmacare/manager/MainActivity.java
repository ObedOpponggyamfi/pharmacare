package com.pharmacare.manager;
import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.print.*;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.util.*;

public class MainActivity extends Activity {
  private static final String HOST = "appassets.androidplatform.net";
  private static final int SAVE = 1, PICK = 2, CAM = 3;
  private WebView web;
  private byte[] pending;
  private ValueCallback<Uri[]> picker;
  private PermissionRequest camera;
  private File shot;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    web = new WebView(this);
    web.setBackgroundColor(Color.rgb(15, 33, 71));
    setContentView(web);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(true); // chosen files arrive as content links
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setTextZoom(100);
    web.addJavascriptInterface(new Bridge(this), "Native");
    web.setWebViewClient(new WebViewClient() {
      // Serve the bundled files from a secure origin (the camera needs one). The app has no internet permission.
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if (!HOST.equals(u.getHost())) return null;
        String p = u.getPath();
        String m = p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "application/javascript" : p.endsWith(".css") ? "text/css"
            : p.endsWith(".wasm") ? "application/wasm" : p.endsWith(".woff2") ? "font/woff2" : p.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream";
        boolean text = m.startsWith("text/") || m.endsWith("javascript");
        try { return new WebResourceResponse(m, text ? "utf-8" : null, getAssets().open("www" + p)); }
        catch (IOException e) {
          return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
        }
      }
      public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if ("tel".equals(u.getScheme())) { try { startActivity(new Intent(Intent.ACTION_DIAL, u)); } catch (ActivityNotFoundException e) { } }
        return !HOST.equals(u.getHost());
      }
      // API 26+: overrides the platform method when the page process dies; restart rather than show a blank screen.
      public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { recreate(); return true; }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public void onPermissionRequest(final PermissionRequest r) {
        if (!HOST.equals(r.getOrigin().getHost()) || !Arrays.asList(r.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) { r.deny(); return; }
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) r.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        else { camera = r; requestPermissions(new String[]{Manifest.permission.CAMERA}, CAM); }
      }
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (picker != null) picker.onReceiveValue(null);
        picker = cb; shot = null;
        if (p.isCaptureEnabled()) { // a still photo through the phone's own camera app, which has full focus and flash
          File f = new File(ShareProvider.dir(MainActivity.this), ShareProvider.PHOTO); f.delete();
          Uri u = new Uri.Builder().scheme("content").authority("com.pharmacare.manager.share").appendPath(ShareProvider.PHOTO).build();
          Intent i = new Intent("android.media.action.IMAGE_CAPTURE").putExtra("output", u)
              .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
          i.setClipData(ClipData.newRawUri("photo", u));
          try { startActivityForResult(i, PICK); shot = f; return true; }
          catch (ActivityNotFoundException e) { /* no camera app: choose a picture instead */ }
          catch (SecurityException e) { /* camera permission refused: choose a picture instead */ }
        }
        try { startActivityForResult(new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), PICK); }
        catch (ActivityNotFoundException e) { picker = null; return false; }
        return true;
      }
    });
    web.loadUrl("https://" + HOST + "/index.html");
  }

  @Override public void onRequestPermissionsResult(int code, String[] p, int[] g) {
    if (code != CAM || camera == null) return;
    if (g.length > 0 && g[0] == PackageManager.PERMISSION_GRANTED) camera.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
    else camera.deny();
    camera = null;
  }

  void saveAs(String name, byte[] data) {
    pending = data;
    try {
      startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
          .setType(ShareProvider.mime(name)).putExtra(Intent.EXTRA_TITLE, name), SAVE);
    } catch (ActivityNotFoundException e) { js("App.onSaved(false)"); }
  }
  @Override protected void onActivityResult(int req, int res, Intent d) {
    Uri u = res == RESULT_OK && d != null ? d.getData() : null;
    if (req == PICK && shot != null) {
      u = res == RESULT_OK && shot.length() > 0 ? new Uri.Builder().scheme("content").authority("com.pharmacare.manager.share").appendPath(ShareProvider.PHOTO).build() : null;
      shot = null;
    }
    if (req == PICK && picker != null) { picker.onReceiveValue(u == null ? null : new Uri[]{u}); picker = null; }
    if (req == SAVE) {
      boolean ok = false;
      if (u != null && pending != null) {
        try { OutputStream o = getContentResolver().openOutputStream(u, "w"); try { o.write(pending); ok = true; } finally { o.close(); } }
        catch (Exception e) { Toast.makeText(this, "Could not save the file", Toast.LENGTH_LONG).show(); }
      }
      pending = null;
      js("App.onSaved(" + ok + ")");
    }
  }

  void print(final String name, final byte[] data) {
    ((PrintManager) getSystemService(PRINT_SERVICE)).print(name, new PrintDocumentAdapter() {
      @Override public void onLayout(PrintAttributes a, PrintAttributes n, CancellationSignal c, LayoutResultCallback cb, Bundle x) {
        if (c.isCanceled()) cb.onLayoutCancelled();
        else cb.onLayoutFinished(new PrintDocumentInfo.Builder(name).setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).build(), false);
      }
      @Override public void onWrite(PageRange[] p, ParcelFileDescriptor fd, CancellationSignal c, WriteResultCallback cb) {
        try { FileOutputStream o = new FileOutputStream(fd.getFileDescriptor()); o.write(data); o.flush(); cb.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES}); }
        catch (IOException e) { cb.onWriteFailed(e.getMessage()); }
      }
    }, null);
  }

  private void js(String code) { web.evaluateJavascript(code, null); }
  @Override public void onBackPressed() {
    web.evaluateJavascript("window.App&&App.back()", new ValueCallback<String>() {
      @Override public void onReceiveValue(String v) { if (!"true".equals(v)) moveTaskToBack(true); }
    });
  }
  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
