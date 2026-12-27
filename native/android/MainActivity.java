package io.github.laincoder.dieji.preview;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.Insets;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String PAGE = ORIGIN + "/index.html";
    private static final int OPEN = 1;
    private static final int SAVE = 2;
    private static final String POLICY = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            + "img-src 'self' data:; connect-src 'self' blob: data:; base-uri 'none'; frame-src 'none'; "
            + "form-action 'none'; object-src 'none'";
    private WebView view;
    private ValueCallback<Uri[]> selecting;
    private Exports exports;

    @Override @SuppressLint("SetJavaScriptEnabled")
    public void onCreate(Bundle state) {
        super.onCreate(state);
        PackageInfo engine = WebView.getCurrentWebViewPackage();
        if (engine == null || engine.versionName == null || !engine.versionName.matches("[0-9]+\\..*")
                || Integer.parseInt(engine.versionName.split("\\.")[0]) < 110) {
            new AlertDialog.Builder(this).setTitle("需要更新系统组件")
                    .setMessage("请先更新 Android System WebView 或 Chrome，再重新打开迭记。")
                    .setCancelable(false).setPositiveButton("关闭", (d, i) -> finish()).show();
            return;
        }
        WebView.setWebContentsDebuggingEnabled(false);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(34,35,38));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets padding = insets.getInsets(WindowInsets.Type.systemBars() |
                        WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(padding.left, padding.top, padding.right, padding.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        view = new WebView(this);
        root.addView(view, new FrameLayout.LayoutParams(-1,-1));
        setContentView(root);
        view.setBackgroundColor(Color.rgb(34,35,38));
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        view.setWebChromeClient(new Chrome());
        view.setWebViewClient(new Client());
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        view.loadUrl(PAGE);
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    private final class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!"GET".equals(request.getMethod()) || !uri.toString().startsWith(ORIGIN + "/"))
                return missing();
            String path = uri.toString().substring(ORIGIN.length()+1);
            String mime;
            switch (path) {
                case "index.html": mime = "text/html"; break;
                case "app.js": case "export.js": mime = "application/javascript"; break;
                case "app.css": mime = "text/css"; break;
                case "192.png": mime = "image/png"; break;
                case "notices.txt": mime = "text/plain"; break;
                default: return missing();
            }
            try {
                InputStream data = getAssets().open(path);
                Map<String,String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("Content-Security-Policy", POLICY);
                headers.put("X-Content-Type-Options", "nosniff");
                return new WebResourceResponse(mime, mime.equals("image/png") ? null : "UTF-8",
                        200, "OK", headers, data);
            } catch (IOException e) {
                return missing();
            }
        }

        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (PAGE.equals(uri.toString())) return false;
            if (request.isForMainFrame() && request.hasGesture() && uri.getHost()!=null
                    && ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))) {
                new AlertDialog.Builder(MainActivity.this).setTitle("打开外部链接")
                        .setMessage("在系统浏览器中访问 " + uri.getHost() + "？")
                        .setNegativeButton("取消", null)
                        .setPositiveButton("打开", (d,i) -> {
                            try {
                                startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
                            } catch (RuntimeException e) { info("无法打开外部链接。"); }
                        }).show();
            }
            return true;
        }

        @Override public void onPageFinished(WebView v,String url) {
            if (!PAGE.equals(url) || !PAGE.equals(v.getUrl()) || exports!=null || isDestroyed()) return;
            WebMessagePort[] ports = v.createWebMessageChannel();
            exports = new Exports(MainActivity.this, ports[0], SAVE);
            v.postWebMessage(new WebMessage("dieji-export-v1", new WebMessagePort[]{ports[1]}), Uri.parse(ORIGIN));
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (!PAGE.equals(v.getUrl()) || selecting != null) {
                callback.onReceiveValue(null);
                return true;
            }
            selecting = callback;
            try {
                // A .dieji.json document may be reported as an arbitrary MIME type.
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivityForResult(intent,OPEN);
            } catch (RuntimeException e) {
                selecting = null;
                callback.onReceiveValue(null);
                info("系统文件选择器不可用。");
            }
            return true;
        }
        @Override public boolean onJsConfirm(WebView v,String url,String message,JsResult result) {
            new AlertDialog.Builder(MainActivity.this).setTitle("迭记").setMessage(message)
                    .setNegativeButton("取消",(d,i)->result.cancel())
                    .setPositiveButton("确定",(d,i)->result.confirm())
                    .setOnCancelListener(d->result.cancel()).show();
            return true;
        }
        @Override public boolean onJsAlert(WebView v,String url,String message,JsResult result) {
            new AlertDialog.Builder(MainActivity.this).setTitle("迭记").setMessage(message)
                    .setPositiveButton("知道了",(d,i)->result.confirm())
                    .setOnCancelListener(d->result.confirm()).show();
            return true;
        }
    }

    void info(String message) { Toast.makeText(this,message,Toast.LENGTH_LONG).show(); }

    @Override protected void onActivityResult(int code,int result,Intent data) {
        super.onActivityResult(code,result,data);
        Uri uri = result==RESULT_OK && data!=null ? data.getData() : null;
        if (uri!=null && !"content".equals(uri.getScheme())) uri=null;
        if (code==OPEN && selecting!=null) {
            ValueCallback<Uri[]> request=selecting;
            selecting=null;
            request.onReceiveValue(uri==null ? null : new Uri[]{uri});
        }
        if (code==SAVE && exports!=null) exports.selected(uri);
    }

    @Override public void onBackPressed() { back(); }
    private void back() {
        if (view==null) {finish(); return;}
        view.evaluateJavascript("(()=>{const close=document.querySelector('dialog[open] .modalHead button');"
                +"if(close){close.click();return true}const menu=document.querySelector('header button[aria-expanded=true]');"
                +"if(menu){menu.click();return true}return false})()", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }
    @Override protected void onDestroy() {
        if (selecting!=null) selecting.onReceiveValue(null);
        if (exports!=null) exports.close();
        if (view!=null) {
            ((FrameLayout)view.getParent()).removeView(view);
            view.destroy();
        }
        super.onDestroy();
    }
}
