param([int]$HideKey, [int]$EditKey, [long]$OverlayHandle)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class OverlayKeys {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern int GetClassName(IntPtr hwnd, StringBuilder name, int size);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);

    static bool Allowed(int key) {
        return key == 0 || (key >= 118 && key <= 122) || key == 72 || key == 69;
    }

    static bool Down(int key) { return GetAsyncKeyState(key) < 0; }
    static bool Chord(int key) {
        if (key == 0 || !Down(key) || !Down(0x10)) return false;
        bool letter = key == 72 || key == 69;
        return Down(0x11) != letter && Down(0x12) == letter && !Down(0x5B) && !Down(0x5C);
    }

    public static void Run(int hide, int edit, long overlay) {
        if (!Allowed(hide) || !Allowed(edit) || overlay == 0) return;
        // Parent closes stdin at teardown, including when Electron exits unexpectedly.
        var eof = System.Threading.Tasks.Task.Factory.StartNew(() => Console.In.ReadLine());
        var name = new StringBuilder(128);
        var overlayHwnd = new IntPtr(overlay);
        bool hideDown = false, editDown = false;
        while (!eof.IsCompleted) {
            IntPtr foreground = GetForegroundWindow();
            bool active = foreground == overlayHwnd;
            if (!active && foreground != IntPtr.Zero) {
                name.Length = 0;
                GetClassName(foreground, name, name.Capacity);
                active = name.ToString() == "RiotWindowClass";
            }
            // No input state is read while any other window has focus.
            bool nextHide = active && Chord(hide);
            bool nextEdit = active && Chord(edit);
            if (nextHide != hideDown) Console.WriteLine(nextHide ? "hide-down" : "hide-up");
            if (nextEdit != editDown) Console.WriteLine(nextEdit ? "edit-down" : "edit-up");
            hideDown = nextHide;
            editDown = nextEdit;
            Thread.Sleep(active ? 15 : 60);
        }
    }
}
'@
[Console]::WriteLine('ready')
[OverlayKeys]::Run($HideKey, $EditKey, $OverlayHandle)
