Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID lzma
CRCCheck force
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\FlowLedger"
!define HOME "$LOCALAPPDATA\Programs\FlowLedger"
Name "FlowLedger"
OutFile "artifacts\v${VERSION}\FlowLedger-Setup.exe"
InstallDir "${HOME}"
BrandingText "FlowLedger  ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "FlowLedger"
VIAddVersionKey "FileDescription" "FlowLedger 安装程序"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "FlowLedger"
!define MUI_ICON "windows\logo.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "安装 FlowLedger"
!define MUI_WELCOMEPAGE_TEXT "本机分析银行流水，支持自动更新和版本回退。$\r$\n$\r$\n将为当前用户安装，并在桌面创建一个快捷方式。请先导出未保存的结果并关闭旧版窗口。$\r$\n$\r$\n需要 Windows 10 或 11 x64、.NET Framework 4.8 和 WebView2 运行时。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "安装完成"
!define MUI_FINISHPAGE_TEXT "从桌面打开 FlowLedger。$\r$\n$\r$\n需要卸载时，打开 Windows 设置中的“已安装的应用”，搜索 FlowLedger。"
!define MUI_FINISHPAGE_RUN "$INSTDIR\FlowLedger.exe"
!define MUI_FINISHPAGE_RUN_TEXT "打开 FlowLedger"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "将移除 FlowLedger、安装版的更新文件和快捷方式。请先导出未保存的结果并关闭软件。$\r$\n$\r$\n原始流水、导出报告和便携版会保留。"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
!insertmacro MUI_LANGUAGE "SimpChinese"

Function .onInit
  StrCpy $INSTDIR "${HOME}"
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_OK|MB_ICONSTOP "需要 Windows 10 或更高版本的 64 位系统。" /SD IDOK
    Abort
  ${EndIf}
  SetRegView 64
  ReadRegDWORD $0 HKLM "Software\Microsoft\NET Framework Setup\NDP\v4\Full" "Release"
  ${If} $0 < 528040
    MessageBox MB_OK|MB_ICONSTOP "请先安装 Microsoft .NET Framework 4.8，再重新运行安装程序。" /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

Function un.onInit
  StrCpy $INSTDIR "${HOME}"
  SetRegView 64
FunctionEnd

!macro RunMaintenance action
  SetOutPath "$PLUGINSDIR"
  File "stage\maintenance\Maintenance.exe"
  File "stage\maintenance\Maintenance.exe.config"
  File "stage\maintenance\inventory.txt"
  ClearErrors
  ExecWait '"$PLUGINSDIR\Maintenance.exe" ${action}' $0
  IfErrors failed
  ${If} $0 == 2
    MessageBox MB_OK|MB_ICONEXCLAMATION "无法访问程序文件。请关闭 FlowLedger，等待后台更新结束后重试。" /SD IDOK
    SetErrorLevel 2
    Abort
  ${ElseIf} $0 == 3
    MessageBox MB_OK|MB_ICONSTOP "程序文件或版本不匹配。请先检查安装目录中是否存在其他文件，或从官方发行页下载新安装包。" /SD IDOK
    SetErrorLevel 3
    Abort
  ${ElseIf} $0 == 4
    MessageBox MB_OK|MB_ICONEXCLAMATION "未能处理快捷方式。请检查桌面和开始菜单权限。" /SD IDOK
  ${ElseIf} $0 != 0
    Goto failed
  ${EndIf}
!macroend

Section "安装"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "/oname=payload.zip" "artifacts\v${VERSION}\FlowLedger-v${VERSION}-Windows-x64.zip"
  WriteUninstaller "$PLUGINSDIR\Uninstall.exe"
  IfErrors failed
  !insertmacro RunMaintenance install
  ClearErrors
  WriteRegStr HKCU "${KEY}" "DisplayName" "FlowLedger"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "FlowLedger"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\FlowLedger.exe,0"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  IfErrors failed
  Goto done
failed:
  MessageBox MB_OK|MB_ICONSTOP "安装未完成。请检查本机写入权限。已生成卸载程序时，可从安装目录运行 Uninstall.exe。" /SD IDOK
  SetErrorLevel 1
  Abort
done:
SectionEnd

Section "Uninstall"
  InitPluginsDir
  !insertmacro RunMaintenance uninstall
  DeleteRegKey HKCU "${KEY}"
  Goto done
failed:
  MessageBox MB_OK|MB_ICONSTOP "卸载未完成，请关闭程序后再试。" /SD IDOK
  SetErrorLevel 1
  Abort
done:
SectionEnd
