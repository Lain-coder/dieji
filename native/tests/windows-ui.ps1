param([int]$AppId, [ValidateSet('close','save','cancel')][string]$Action, [string]$Path)
$ErrorActionPreference = 'Stop'
$proc = Get-Process -Id $AppId
# Only send events to windows owned by the test process. No global keyboard or mouse input.
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class DiejiTestWindow {
    private delegate bool Callback(IntPtr hwnd, IntPtr other);
    [DllImport("user32.dll")] private static extern bool EnumWindows(Callback callback, IntPtr other);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr p, Callback callback, IntPtr other);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint id);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, StringBuilder text,int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder text,int size);
    [DllImport("user32.dll")] private static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr SendMessage(IntPtr hwnd, uint msg, IntPtr w, string s);
    private static string Class(IntPtr hwnd) {
        var b=new StringBuilder(256);
        GetClassName(hwnd,b,b.Capacity);
        return b.ToString();
    }
    private static IntPtr Control(IntPtr parent, string type, int id) {
        IntPtr result=IntPtr.Zero;
        EnumChildWindows(parent,(hwnd,other)=>{
            if (Class(hwnd)!=type || GetDlgCtrlID(hwnd)!=id) return true;
            result=hwnd;
            return false;
        },IntPtr.Zero);
        return result;
    }
    public static bool Request(uint id, string action, string path) {
        bool sent = false;
        EnumWindows((hwnd, other) => {
            uint owner;
            GetWindowThreadProcessId(hwnd, out owner);
            if (owner != id) return true;
            var b = new StringBuilder(100);
            GetWindowText(hwnd,b,b.Capacity);
            if (b.ToString() != (action=="save" ? "保存迭记文件":"迭记")) return true;
            if (action=="close") {
                // SC_CLOSE matches the title-bar button. A direct WM_CLOSE means Task Manager in WinForms.
                if (Class(hwnd).StartsWith("WindowsForms"))
                    sent = PostMessage(hwnd, 0x0112, (IntPtr)0xF060, IntPtr.Zero);
            } else if (Class(hwnd)=="#32770") {
                var button=Control(hwnd,"Button",action=="save"?1:2);
                if (button==IntPtr.Zero) return true;
                if (action=="save") {
                    var edit=Control(hwnd,"Edit",1001);
                    if (edit==IntPtr.Zero || SendMessage(edit,0x000C,IntPtr.Zero,path)==IntPtr.Zero) return true;
                }
                sent=PostMessage(button,0x00F5,IntPtr.Zero,IntPtr.Zero);
            }
            return !sent;
        },IntPtr.Zero);
        return sent;
    }
}
"@
$until = [datetime]::UtcNow.AddSeconds(10)
do {
    if ([DiejiTestWindow]::Request($AppId,$Action,$Path)) { return }
    Start-Sleep -Milliseconds 150
} until ([datetime]::UtcNow -gt $until -or $proc.HasExited)
throw "No matching test window for $Action"
