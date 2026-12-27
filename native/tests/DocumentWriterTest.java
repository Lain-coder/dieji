package io.github.laincoder.dieji.preview;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Arrays;
import java.util.Base64;
import java.util.Random;

public final class DocumentWriterTest {
    static void check(boolean value) { if(!value) throw new AssertionError(); }
    public static void main(String[] args) throws Exception {
        byte[] bytes=new byte[10*1024*1024];
        new Random(42).nextBytes(bytes);
        ByteArrayOutputStream buffer=new ByteArrayOutputStream();
        DocumentWriter w=new DocumentWriter(buffer,bytes.length);
        for (int offset=0;offset<bytes.length;offset+=49152) {
            byte[] part=Arrays.copyOfRange(bytes,offset,Math.min(offset+49152,bytes.length));
            w.chunk("chunk:"+Base64.getEncoder().encodeToString(part));
        }
        w.finish();
        check(Arrays.equals(bytes,buffer.toByteArray()));
        try {new DocumentWriter(buffer,12).finish();throw new AssertionError();}catch(IOException ok){}
        for (String invalid:new String[]{"chunk:AAEC","chunk:","bad","chunk:!","chunk:"+"A".repeat(65540)}) {
            try {new DocumentWriter(buffer,1).chunk(invalid);throw new AssertionError();}
            catch(IOException|IllegalArgumentException ok){}
        }
        check(DocumentWriter.safeName("计划书.dieji.json").equals("计划书.dieji.json"));
        check(!DocumentWriter.safeName("..\\x/y").matches(".*[/\\\\].*"));
        System.out.println("PASS 10 MiB exact round trip, truncated and oversized chunks, safe document names");
    }
}
