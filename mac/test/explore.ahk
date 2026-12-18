; Lists every window, control and menu item of the running simulator.
#NoEnv
#SingleInstance Force
DetectHiddenWindows, Off
SetTitleMatchMode, 2
btn = %2%
out := A_ScriptDir . "\" . (btn ? btn : "main") . ".txt"
FileDelete, %out%
Run, CPUSimulator.exe, %1%
WinWait, CPU Simulator,, 90
Sleep, 8000
if btn {
    ControlClick, %btn%, CPU Simulator,,,, NA
    Sleep, 8000
}
WinGet, ids, List
Loop, %ids%
{
    id := ids%A_Index%
    WinGetTitle, t, ahk_id %id%
    WinGetClass, c, ahk_id %id%
    WinGet, exe, ProcessName, ahk_id %id%
    if (exe != "CPUSimulator.exe")
        continue
    WinGetPos, x, y, w, h, ahk_id %id%
    FileAppend, WINDOW [%c%] "%t%" %x% %y% %w%x%h%`n, %out%
    WinGet, ctrls, ControlList, ahk_id %id%
    Loop, Parse, ctrls, `n
    {
        ControlGet, vis, Visible,, %A_LoopField%, ahk_id %id%
        if !vis
            continue
        ControlGetText, s, %A_LoopField%, ahk_id %id%
        ControlGetPos, x, y, w, h, %A_LoopField%, ahk_id %id%
        s := StrReplace(s, "`r`n", " ")
        FileAppend, %A_Space%%A_Space%%A_LoopField% "%s%" %x% %y% %w%x%h%`n, %out%
    }
    DumpMenu(DllCall("GetMenu", "Ptr", id, "Ptr"), "  MENU ", out)
}
ExitApp

DumpMenu(menu, prefix, out) {
    if !menu
        return
    n := DllCall("GetMenuItemCount", "Ptr", menu)
    Loop, %n%
    {
        i := A_Index - 1
        VarSetCapacity(buf, 512, 0)
        DllCall("GetMenuString", "Ptr", menu, "UInt", i, "Str", buf, "Int", 255, "UInt", 0x400)
        id := DllCall("GetMenuItemID", "Ptr", menu, "Int", i)
        FileAppend, %prefix%%buf% (id %id%)`n, %out%
        DumpMenu(DllCall("GetSubMenu", "Ptr", menu, "Int", i, "Ptr"), prefix . buf . " > ", out)
    }
}
