package io.github.laincoder.dieji.preview;

import java.io.IOException;
import java.io.OutputStream;
import java.util.Base64;

final class DocumentWriter {
    private final OutputStream out;
    private long remaining;
    DocumentWriter(OutputStream out, long size) {
        this.out = out;
        remaining = size;
    }
    static String safeName(String name) {
        String sanitized=name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]","_").trim();
        if (sanitized.isEmpty() || sanitized.equals(".") || sanitized.equals(".."))
            return "dieji-export";
        return sanitized;
    }
    void chunk(String message) throws IOException {
        if (!message.startsWith("chunk:") || message.length()>65542) throw new IOException();
        byte[] bytes=Base64.getDecoder().decode(message.substring(6));
        if (bytes.length==0 || bytes.length>remaining) throw new IOException();
        out.write(bytes);
        remaining-=bytes.length;
    }
    void finish() throws IOException {
        if(remaining!=0) throw new IOException("Incomplete document");
        out.close();
    }
    void abort() {
        try {out.close();} catch (IOException ignored) {}
    }
}
