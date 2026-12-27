package io.github.laincoder.dieji.preview;

import android.content.Intent;
import android.net.Uri;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import java.io.BufferedOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

// Files are only created through the platform document picker. The native end
// asks for the next chunk after writing the previous one on a worker thread.
final class Exports {
    private final MainActivity activity;
    private final int requestCode;
    private final WebMessagePort port;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private enum State { IDLE, PICKING, WRITING, WAITING }
    private State state = State.IDLE;
    private long expected;
    private boolean closed;
    private DocumentWriter stream;

    Exports(MainActivity activity, WebMessagePort port, int code) {
        this.activity = activity;
        this.port = port;
        requestCode = code;
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort p, WebMessage message) {
                receive(message.getData());
            }
        });
    }

    private void reply(String command) {
        if(!closed) port.postMessage(new WebMessage(command));
    }

    private void receive(String value) {
        if (closed || value==null) return;
        if (state == State.IDLE) {
            try {
                if(value.length()>4096) throw new IOException();
                JSONObject header=new JSONObject(value);
                expected=header.getLong("size");
                if(expected<=0 || expected>Integer.MAX_VALUE) throw new IOException();
                String mime=header.getString("mime");
                if (!"application/json".equals(mime) && !"application/octet-stream".equals(mime))
                    throw new IOException();
                String name=DocumentWriter.safeName(header.getString("name"));
                Intent save=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(mime).putExtra(Intent.EXTRA_TITLE,name)
                        .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                state=State.PICKING;
                activity.startActivityForResult(save, requestCode);
            } catch(Exception e) {
                state=State.IDLE;
                activity.info("无法准备导出，请检查文件和系统文件服务。");
                reply("error");
            }
        } else if (state==State.WAITING) {
            state=State.WRITING;
            io.execute(()->{
                try {
                    if ("finish".equals(value)) {
                        stream.finish();
                        stream=null;
                        complete(true);
                    } else {
                        stream.chunk(value);
                        next();
                    }
                } catch(Exception e) { failed(); }
            });
        }
    }

    void selected(Uri uri) {
        if (closed || state!=State.PICKING) return;
        if(uri==null) {
            state=State.IDLE;
            reply("cancel");
            return;
        }
        state=State.WRITING;
        io.execute(()->{
            try {
                OutputStream out=activity.getContentResolver().openOutputStream(uri,"w");
                if(out==null) throw new IOException();
                stream=new DocumentWriter(new BufferedOutputStream(out),expected);
                next();
            } catch(Exception e) { failed(); }
        });
    }

    private void next() {
        activity.runOnUiThread(()->{
            if (closed) return;
            state=State.WAITING;
            reply("pull");
        });
    }
    private void failed() {
        if(stream!=null) stream.abort();
        stream=null;
        complete(false);
    }
    private void complete(boolean success) {
        activity.runOnUiThread(()->{
            if (closed) return;
            state=State.IDLE;
            reply(success ? "done" : "error");
            activity.info(success ? "文件已保存。" : "导出失败。请检查剩余空间并重新导出，勿使用不完整的文件。");
        });
    }
    void close() {
        closed=true;
        port.close();
        io.execute(()->{if(stream!=null)stream.abort();});
        io.shutdown();
    }
}
