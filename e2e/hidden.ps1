# Starts a program on its own invisible Windows desktop and waits for it.
# Windows never gives focus, mouse or keyboard to a window on another desktop,
# so tests cannot disturb whoever is using the PC.
# Prints the process id first, and the exit code at the end.
param([Parameter(Mandatory)][string]$Exe)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
public static class Hidden {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct StartupInfo {
    public int cb; public string reserved; public string desktop; public string title;
    public int x, y, xSize, ySize, xChars, yChars, fill, flags;
    public short show, reserved2; public IntPtr reserved3, stdIn, stdOut, stdErr;
  }
  [StructLayout(LayoutKind.Sequential)]
  struct ProcessInfo { public IntPtr process, thread; public int pid, tid; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr CreateDesktopW(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CreateProcessW(string app, StringBuilder line, IntPtr a, IntPtr b, bool inherit, int flags, IntPtr env, string dir, ref StartupInfo start, out ProcessInfo info);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(string sddl, int revision, out IntPtr sd, IntPtr size);
  [DllImport("user32.dll", SetLastError = true)]
  static extern bool SetUserObjectSecurity(IntPtr obj, ref int what, IntPtr sd);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr handle, out int code);
  public static void Run(string exe) {
    // The desktop lives as long as this process holds it.
    IntPtr desktop = CreateDesktopW("patchbay-tests", IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
    if (desktop == IntPtr.Zero) throw new Win32Exception();
    // Low integrity, like the normal desktop, so that "protected commands"
    // (which run at Low) can start here too.
    IntPtr low;
    if (ConvertStringSecurityDescriptorToSecurityDescriptorW("S:(ML;;NW;;;LW)", 1, out low, IntPtr.Zero)) {
      int label = 0x10; // LABEL_SECURITY_INFORMATION
      SetUserObjectSecurity(desktop, ref label, low);
    }
    var start = new StartupInfo { desktop = "patchbay-tests" };
    start.cb = Marshal.SizeOf(typeof(StartupInfo));
    ProcessInfo info;
    if (!CreateProcessW(exe, null, IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref start, out info)) throw new Win32Exception();
    Console.WriteLine(info.pid);
    WaitForSingleObject(info.process, 0xFFFFFFFF);
    int code;
    GetExitCodeProcess(info.process, out code);
    Console.WriteLine("exit " + code);
  }
}
'@
[Hidden]::Run($Exe)
