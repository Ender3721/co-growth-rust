# Only interact with the folder dialog belonging to the disposable test process.
param([int]$Owner,[string]$Fixture,[switch]$Cancel)
$ErrorActionPreference="Stop"
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$root=[Windows.Automation.AutomationElement]::RootElement
$children=[Windows.Automation.TreeScope]::Children
$desc=[Windows.Automation.TreeScope]::Descendants
function Get-AutomationProperty([string]$Kind,$Value) {
    $property=[Windows.Automation.AutomationElement]::($Kind+"Property")
    return [Windows.Automation.PropertyCondition]::new($property,$Value)
}
$limit=(Get-Date).AddSeconds(18)
$parent=Get-Process -Id $Owner -ErrorAction Stop
do {
    $worker=Get-CimInstance Win32_Process -Filter "ParentProcessId=$Owner" |
        Where-Object { $_.ExecutablePath -eq $parent.Path -and $_.CommandLine -like "*--pick-local-directory*" } |
        Select-Object -First 1
    if(!$worker){Start-Sleep -Milliseconds 125}
} until ($worker -or (Get-Date) -gt $limit)
if(!$worker){throw "Picker child not found"}
$Owner=[int]$worker.ProcessId
$pidFilter=Get-AutomationProperty ProcessId $Owner
$dialog=$null
do {
    foreach ($item in $root.FindAll($children,$pidFilter)) {
        if($item.Current.ClassName -eq "#32770" -and $item.Current.Name -like "Co-Growth *"){
            $dialog=$item;break
        }
    }
    if(!$dialog){Start-Sleep -Milliseconds 120}
} until ($dialog -or (Get-Date) -gt $limit)
if(!$dialog){throw "Native folder picker not found"}
# WinPS 5 sometimes exposes native edit and button as Pane without patterns.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class TestFolderDialog {
    [DllImport("user32.dll",CharSet=CharSet.Unicode)]
    public static extern IntPtr SendMessage(IntPtr hwnd, int message, IntPtr wp, string text);
    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr hwnd, int msg, IntPtr wp, IntPtr lp);
}
'@
function Get-PickerControl([string]$Id,[string]$Class) {
    $filter=Get-AutomationProperty AutomationId $Id
    do {
        foreach($item in $dialog.FindAll($desc,$filter)){
            if($item.Current.ProcessId -eq $Owner -and $item.Current.ClassName -eq $Class -and $item.Current.NativeWindowHandle){
                return [IntPtr]($item.Current.NativeWindowHandle)
            }
        }
        Start-Sleep -Milliseconds 100
    }until((Get-Date) -gt $limit)
    throw "Missing native picker control $Id"
}
if(!$Cancel){
    $path=(Resolve-Path -LiteralPath $Fixture).ProviderPath
    if(!(Test-Path -LiteralPath (Join-Path $path "fixture.txt"))){throw "Missing fixture marker"}
    $field=Get-PickerControl "1152" "Edit"
    if([TestFolderDialog]::SendMessage($field,0x000c,[IntPtr]::Zero,$path) -eq [IntPtr]::Zero){throw "Input rejected"}
}
$button=if($Cancel){Get-PickerControl "2" "Button"}else{Get-PickerControl "1" "Button"}
if(![TestFolderDialog]::PostMessage($button,0x00f5,[IntPtr]::Zero,[IntPtr]::Zero)){throw "Selection failed"}
