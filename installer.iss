; Inno Setup 6 script for Catty Messenger
; Compiles dist\Catty\* (PyInstaller --onedir) into a single dist\CattySetup.exe
; without PyInstaller --onefile self-extracting temp dropper behavior.

#define MyAppName "Catty Messenger"
#define MyAppVersion "2.6.3"
#define MyAppBuild "17.12.2026"
#define MyAppPublisher "Simbi4ot"
#define MyAppURL "https://github.com/simbulichka201220202024-cyber/Catty-Messenger"
#define MyAppExeName "Catty.exe"

[Setup]
AppId=CattyMessenger
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} v{#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}/releases
DefaultDirName={localappdata}\CattyMessenger\app
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
LicenseFile=LICENSE
OutputDir=dist
OutputBaseFilename=CattySetup
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
CloseApplicationsFilter=*.exe
RestartApplications=no
VersionInfoVersion=2.6.3.0
VersionInfoCompany={#MyAppPublisher}
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion={#MyAppVersion}
VersionInfoDescription=Catty Messenger Setup
VersionInfoCopyright=Copyright (C) {#MyAppPublisher}

[Languages]
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "dist\Catty\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Comment: "Запустить {#MyAppName}"
Name: "{group}\Выбор режима запуска"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--choose-mode"; Comment: "Выбрать режим Хост или Клиент"
Name: "{group}\Удалить {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon; Comment: "Запустить {#MyAppName}"

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[Code]
function EscapeJsonStr(const S: String): String;
begin
  Result := S;
  StringChangeEx(Result, '\', '\\', True);
  StringChangeEx(Result, '"', '\"', True);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  MetaPath, InfoPath, DataDir, MetaJson, InfoJson: String;
begin
  if CurStep = ssPostInstall then
  begin
    DataDir := ExpandConstant('{localappdata}\CattyMessenger');
    ForceDirectories(DataDir);

    MetaPath := ExpandConstant('{app}\install_meta.json');
    MetaJson :=
      '{' + #13#10 +
      '  "app": "{#MyAppName}",' + #13#10 +
      '  "publisher": "{#MyAppPublisher}",' + #13#10 +
      '  "version": "{#MyAppVersion}",' + #13#10 +
      '  "build": "{#MyAppBuild}"' + #13#10 +
      '}' + #13#10;
    SaveStringToFile(MetaPath, MetaJson, False);

    InfoPath := DataDir + '\install_info.json';
    InfoJson :=
      '{' + #13#10 +
      '  "install_dir": "' + EscapeJsonStr(ExpandConstant('{app}')) + '",' + #13#10 +
      '  "version": "{#MyAppVersion}",' + #13#10 +
      '  "build": "{#MyAppBuild}",' + #13#10 +
      '  "publisher": "{#MyAppPublisher}"' + #13#10 +
      '}' + #13#10;
    SaveStringToFile(InfoPath, InfoJson, False);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir, InfoPath: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    DataDir := ExpandConstant('{localappdata}\CattyMessenger');
    InfoPath := DataDir + '\install_info.json';
    if FileExists(InfoPath) then
      DeleteFile(InfoPath);
    if (not UninstallSilent) and DirExists(DataDir) then
    begin
      if MsgBox(
        'Удалить также ваши переписки, ключи E2EE и настройки из ' + DataDir + '?' + #13#10 +
        '(Нажмите «Нет», чтобы сохранить данные для будущей установки)',
        mbConfirmation, MB_YESNO or MB_DEFBUTTON2
      ) = IDYES then
      begin
        DelTree(DataDir, True, True, True);
      end;
    end;
  end;
end;
