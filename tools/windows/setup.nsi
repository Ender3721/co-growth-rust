Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetDateSave off
SetCompressor zlib
CRCCheck force
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "WordFunc.nsh"

!define TITLE "Co-Growth 本地版"
!define HOME "$LOCALAPPDATA\Programs\Co-Growth Local"
!define EXE "$INSTDIR\Co-Growth.exe"
!define CAP "Software\CoGrowth\Local\Capabilities"
!define ARP "Software\Microsoft\Windows\CurrentVersion\Uninstall\CoGrowth.Local"
!define APPS "Software\RegisteredApplications"
!define CLASSES "Software\Classes"
!define OPEN '"${EXE}" "%1"'
!define LINK "$SMPROGRAMS\${TITLE}.lnk"

Name "${TITLE} ${VERSION}"
OutFile "CoGrowth-Win64.exe"
InstallDir "${HOME}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "ProductName" "Co-Growth"
VIAddVersionKey "FileDescription" "${TITLE}安装程序"
VIAddVersionKey "LegalCopyright" "Co-Growth contributors"
BrandingText "Co-Growth  ·  Windows x64"
!define MUI_ICON "app.ico"
!define MUI_UNICON "app.ico"
!define MUI_WELCOMEPAGE_TITLE "安装 ${TITLE} ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "仅为当前用户安装。请先保存工作并关闭旧版。升级前建议备份本机资料库。$\r$\n$\r$\n安装后可在“打开方式”中选择 Co-Growth 打开 .cgraph 图文档和 .cgraphx 活图。已有默认应用由你保留或更改。$\r$\n$\r$\n安装位置$\r$\n${HOME}"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "已安装 ${TITLE}"
!define MUI_FINISHPAGE_TEXT "从开始菜单启动 Co-Growth，或右键文件选择“打开方式”。$\r$\n$\r$\n要设置双击打开，请在 Windows“默认应用”中按文件类型分别找到 .cgraph 和 .cgraphx，选择 Co-Growth 并确认。"
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "打开 Windows“默认应用”设置"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION OpenDefaults
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "卸载 ${TITLE}，移除本安装程序添加的文件关联和快捷方式。保留本机资料库、图文档和便携版。请先保存并关闭程序。"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Function OpenDefaults
  ExecShell "open" "ms-settings:defaultapps"
  IfErrors 0 +2
    MessageBox MB_OK "请从 Windows 设置进入“应用 → 默认应用”，按文件类型选择。"
FunctionEnd

!macro Reject message
  MessageBox MB_OK|MB_ICONEXCLAMATION "${message}" /SD IDOK
  SetErrorLevel 2
  Quit
!macroend

!macro Init prefix
Function ${prefix}.onInit
  SetShellVarContext current
  SetRegView 64
  ${IfNot} ${IsNativeAMD64}
  ${OrIfNot} ${AtLeastWin10}
    !insertmacro Reject "需要 Windows 10 或 11 x64。"
  ${EndIf}
  System::Call 'kernel32::CreateMutexW(p 0,i 0,w "Local\CoGrowth.Local.Setup") p.r0 ?e'
  Pop $1
  ${If} $0 == 0
  ${OrIf} $1 == 183
    !insertmacro Reject "另一个安装或卸载程序正在运行。"
  ${EndIf}
FunctionEnd

Function ${prefix}CheckClosed
  IfFileExists "${EXE}" 0 done
  System::Call 'kernel32::CreateFileW(w "${EXE}",i 0x40000000,i 0,p 0,i 3,i 0,p 0) p.r0'
  ${If} $0 == -1
    !insertmacro Reject "请先保存工作并关闭 Co-Growth，然后重试。如果使用浏览器模式，请一并退出程序窗口。"
  ${EndIf}
  System::Call 'kernel32::CloseHandle(p r0)'
done:
FunctionEnd
!macroend
!insertmacro Init ""
!insertmacro Init "un."

!macro Register ext id label icon
  WriteRegStr HKCU "${CLASSES}\CoGrowth.Local.${id}" "" "${label}"
  WriteRegStr HKCU "${CLASSES}\CoGrowth.Local.${id}\DefaultIcon" "" '"${EXE}",-${icon}'
  WriteRegStr HKCU "${CLASSES}\CoGrowth.Local.${id}\shell\open\command" "" '${OPEN}'
  WriteRegBin HKCU "${CLASSES}\.${ext}\OpenWithProgids" "CoGrowth.Local.${id}" ""
  WriteRegStr HKCU "${CAP}\FileAssociations" ".${ext}" "CoGrowth.Local.${id}"
!macroend

Section "Co-Growth"
  ; Never install over a manually extracted copy, even with a /D override.
  StrCpy $INSTDIR "${HOME}"
  ReadRegStr $0 HKCU "${ARP}" "InstallLocation"
  ${If} $0 == "$INSTDIR"
    ReadRegStr $1 HKCU "${ARP}" "DisplayVersion"
    ${VersionCompare} "$1" "${VERSION}" $2
    ${If} $2 == 1
      !insertmacro Reject "已安装更新版本。请保留现有程序和资料库。"
    ${EndIf}
  ${ElseIf} $0 != ""
  ${OrIf} ${FileExists} "${EXE}"
  ${OrIf} ${FileExists} "$INSTDIR\Uninstall.exe"
  ${OrIf} ${FileExists} "$INSTDIR\LICENSE"
  ${OrIf} ${FileExists} "$INSTDIR\THIRD-PARTY.txt"
  ${OrIf} ${FileExists} "$INSTDIR\使用说明.txt"
  ${OrIf} ${FileExists} "${LINK}"
    !insertmacro Reject "安装目录已被占用。请先确认并移走其中的文件。"
  ${EndIf}
  Call CheckClosed
  SetOutPath "$INSTDIR"
  File "Co-Growth.exe"
  File "LICENSE"
  File "THIRD-PARTY.txt"
  File "使用说明.txt"
  ClearErrors
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${ARP}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${ARP}" "DisplayName" "${TITLE}"
  WriteRegStr HKCU "${ARP}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${ARP}" "Publisher" "Co-Growth"
  WriteRegStr HKCU "${ARP}" "DisplayIcon" '"${EXE}",0'
  WriteRegStr HKCU "${ARP}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${ARP}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${ARP}" "NoModify" 1
  WriteRegDWORD HKCU "${ARP}" "NoRepair" 1
  CreateShortcut "${LINK}" "${EXE}"
  WriteRegStr HKCU "${CAP}" "ApplicationName" "${TITLE}"
  WriteRegStr HKCU "${CAP}" "ApplicationDescription" "在本机查看和编辑 Co-Growth 图文档与活图。"
  WriteRegStr HKCU "${CAP}" "ApplicationIcon" '"${EXE}",0'
  !insertmacro Register cgraph CGraph "Co-Growth 图文档" 32513
  !insertmacro Register cgraphx CGraphX "Co-Growth 活图" 32514
  WriteRegStr HKCU "${APPS}" "${TITLE}" "${CAP}"
  ${If} ${Errors}
    !insertmacro Reject "未能完成程序或文件类型登记。请检查当前账户权限后重新安装。"
  ${EndIf}
  System::Call 'shell32::SHChangeNotify(i 0x08000000,i 0,p 0,p 0)'
SectionEnd

; Only remove values we still own. Never remove an extension tree or UserChoice.
!macro RemoveValue key name expected
  ReadRegStr $0 HKCU "${key}" "${name}"
  ${If} $0 == '${expected}'
    DeleteRegValue HKCU "${key}" "${name}"
  ${EndIf}
!macroend
!macro Unregister ext id label icon
  !define PROG "${CLASSES}\CoGrowth.Local.${id}"
  !insertmacro RemoveValue "${CAP}\FileAssociations" ".${ext}" "CoGrowth.Local.${id}"
  ReadRegStr $0 HKCU "${PROG}\shell\open\command" ""
  ${If} $0 == '${OPEN}'
    DeleteRegValue HKCU "${CLASSES}\.${ext}\OpenWithProgids" "CoGrowth.Local.${id}"
    DeleteRegKey /ifempty HKCU "${CLASSES}\.${ext}\OpenWithProgids"
    DeleteRegKey /ifempty HKCU "${CLASSES}\.${ext}"
    DeleteRegValue HKCU "${PROG}\shell\open\command" ""
    DeleteRegKey /ifempty HKCU "${PROG}\shell\open\command"
    DeleteRegKey /ifempty HKCU "${PROG}\shell\open"
    DeleteRegKey /ifempty HKCU "${PROG}\shell"
    !insertmacro RemoveValue "${PROG}\DefaultIcon" "" '"${EXE}",-${icon}'
    DeleteRegKey /ifempty HKCU "${PROG}\DefaultIcon"
    !insertmacro RemoveValue "${PROG}" "" "${label}"
    DeleteRegKey /ifempty HKCU "${PROG}"
  ${EndIf}
  !undef PROG
!macroend

Section "Uninstall"
  ReadRegStr $0 HKCU "${ARP}" "InstallLocation"
  ReadRegStr $1 HKCU "${ARP}" "DisplayVersion"
  ${If} "$INSTDIR" != "${HOME}"
  ${OrIf} $0 != "$INSTDIR"
  ${OrIf} $1 != "${VERSION}"
    !insertmacro Reject "请从 Windows“已安装的应用”卸载当前版本。"
  ${EndIf}
  Call un.CheckClosed
  ClearErrors
  Delete "$INSTDIR\Co-Growth.exe"
  ${If} ${Errors}
    !insertmacro Reject "程序文件仍在使用，关闭后请重试。"
  ${EndIf}
  !insertmacro Unregister cgraph CGraph "Co-Growth 图文档" 32513
  !insertmacro Unregister cgraphx CGraphX "Co-Growth 活图" 32514
  !insertmacro RemoveValue "${APPS}" "${TITLE}" "${CAP}"
  DeleteRegKey /ifempty HKCU "${CAP}\FileAssociations"
  DeleteRegValue HKCU "${CAP}" "ApplicationName"
  DeleteRegValue HKCU "${CAP}" "ApplicationDescription"
  DeleteRegValue HKCU "${CAP}" "ApplicationIcon"
  DeleteRegKey /ifempty HKCU "${CAP}"
  DeleteRegKey /ifempty HKCU "Software\CoGrowth\Local"
  DeleteRegKey /ifempty HKCU "Software\CoGrowth"
  DeleteRegKey HKCU "${ARP}"
  Delete "${LINK}"
  Delete "$INSTDIR\使用说明.txt"
  Delete "$INSTDIR\THIRD-PARTY.txt"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  System::Call 'shell32::SHChangeNotify(i 0x08000000,i 0,p 0,p 0)'
SectionEnd
