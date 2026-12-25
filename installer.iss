; Inno Setup 6 script for Catty Messenger
; Compiles dist\Catty\* (PyInstaller --onedir) into a single dist\CattySetup.exe
; without PyInstaller --onefile self-extracting temp dropper behavior.
;
; Native Dark Mode: Inno Setup 6.6.0+ enables WizardStyle=modern dark automatically.
; Older Inno Setup 6.0-6.5 builds fall back cleanly to WizardStyle=modern.

#define MyAppName "Catty Messenger"
#define MyAppVersion "2.7.0"
#define MyAppBuild "25.12.2026"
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
DisableWelcomePage=no
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
LicenseFile=LICENSE
OutputDir=dist
OutputBaseFilename=CattySetup
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}
WizardImageFile=installer_assets\wizard_banner.bmp
WizardSmallImageFile=installer_assets\wizard_small.bmp
WizardImageStretch=yes
WizardSizePercent=110
Compression=lzma2/normal
SolidCompression=yes
#if VER >= EncodeVer(6, 6, 0)
WizardStyle=modern dark
#else
WizardStyle=modern
#endif
CloseApplications=yes
CloseApplicationsFilter=*.exe
RestartApplications=no
VersionInfoVersion=2.7.0.0
VersionInfoCompany={#MyAppPublisher}
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion={#MyAppVersion}
VersionInfoDescription=Catty Messenger Pre-Release 2.7.0 Setup
VersionInfoCopyright=Copyright (C) {#MyAppPublisher}

[Languages]
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "dist\Catty\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "LICENSE"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Comment: "Запустить {#MyAppName}"
Name: "{group}\Выбор режима запуска"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--choose-mode"; Comment: "Выбрать режим Хост или Клиент"
Name: "{group}\Удалить {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon; Comment: "Запустить {#MyAppName}"

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[Code]
var
  gInstalledVer: String;
  gInstallMode: Integer; { 0 = fresh, 1 = update, 2 = reinstall, 3 = downgrade }

function EscapeJsonStr(const S: String): String;
begin
  Result := S;
  StringChangeEx(Result, '\', '\\', True);
  StringChangeEx(Result, '"', '\"', True);
end;

function ExtractJsonVersion(const JsonText: String): String;
var
  P, I, Len: Integer;
  Ch: Char;
begin
  Result := '';
  P := Pos('"version"', JsonText);
  if P = 0 then
    Exit;
  I := P + Length('"version"');
  Len := Length(JsonText);
  while (I <= Len) and (JsonText[I] <> ':') do
    I := I + 1;
  if I > Len then
    Exit;
  I := I + 1;
  while (I <= Len) and ((JsonText[I] = ' ') or (JsonText[I] = #9) or (JsonText[I] = #13) or (JsonText[I] = #10)) do
    I := I + 1;
  if (I <= Len) and (JsonText[I] = '"') then
  begin
    I := I + 1;
    while (I <= Len) and (JsonText[I] <> '"') do
    begin
      Ch := JsonText[I];
      if ((Ch >= '0') and (Ch <= '9')) or (Ch = '.') then
        Result := Result + Ch
      else if Result <> '' then
        Break;
      I := I + 1;
    end;
  end;
  Result := Trim(Result);
end;

function ReadVersionFromJsonFile(const FilePath: String): String;
var
  Raw: AnsiString;
begin
  Result := '';
  if FileExists(FilePath) then
  begin
    if LoadStringFromFile(FilePath, Raw) then
      Result := ExtractJsonVersion(String(Raw));
  end;
end;

function DetectInstalledVersion(): String;
var
  RegKey, Ver: String;
begin
  Result := '';

  { 1. Основной файл метаданных в данных пользователя }
  Ver := ReadVersionFromJsonFile(ExpandConstant('{localappdata}\CattyMessenger\install_info.json'));
  if Ver <> '' then
  begin
    Result := Ver;
    Exit;
  end;

  { 2. Резервный файл метаданных рядом с exe }
  Ver := ReadVersionFromJsonFile(ExpandConstant('{localappdata}\CattyMessenger\app\install_meta.json'));
  if Ver <> '' then
  begin
    Result := Ver;
    Exit;
  end;

  { 3. Реестр удаления Windows (HKCU / HKLM) }
  RegKey := 'Software\Microsoft\Windows\CurrentVersion\Uninstall\CattyMessenger_is1';
  if RegQueryStringValue(HKCU, RegKey, 'DisplayVersion', Ver) and (Trim(Ver) <> '') then
  begin
    Result := Trim(Ver);
    Exit;
  end;
  if RegQueryStringValue(HKLM, RegKey, 'DisplayVersion', Ver) and (Trim(Ver) <> '') then
  begin
    Result := Trim(Ver);
    Exit;
  end;
end;

function ReadNextVerPart(const S: String; var Idx: Integer): Integer;
var
  NumStr: String;
  Len: Integer;
begin
  NumStr := '';
  Len := Length(S);
  while (Idx <= Len) and ((S[Idx] < '0') or (S[Idx] > '9')) do
    Idx := Idx + 1;
  while (Idx <= Len) and (S[Idx] >= '0') and (S[Idx] <= '9') do
  begin
    NumStr := NumStr + S[Idx];
    Idx := Idx + 1;
  end;
  Result := StrToIntDef(NumStr, 0);
end;

function CompareSemVer(const A, B: String): Integer;
var
  IA, IB, VA, VB, Part: Integer;
begin
  Result := 0;
  IA := 1;
  IB := 1;
  for Part := 1 to 3 do
  begin
    VA := ReadNextVerPart(A, IA);
    VB := ReadNextVerPart(B, IB);
    if VA < VB then
    begin
      Result := -1;
      Exit;
    end;
    if VA > VB then
    begin
      Result := 1;
      Exit;
    end;
  end;
end;

function GetInstallModeLabel(): String;
begin
  case gInstallMode of
    1: Result := 'Обновление';
    2: Result := 'Переустановка';
    3: Result := 'Откат версии';
  else
    Result := 'Чистая установка';
  end;
end;

procedure InitializeWizard();
var
  Cmp: Integer;
  TargetVer: String;
begin
  TargetVer := '{#MyAppVersion}';
  gInstalledVer := DetectInstalledVersion();
  gInstallMode := 0;

  if gInstalledVer <> '' then
  begin
    Cmp := CompareSemVer(gInstalledVer, TargetVer);
    if Cmp < 0 then
      gInstallMode := 1
    else if Cmp = 0 then
      gInstallMode := 2
    else
      gInstallMode := 3;
  end;

  if gInstallMode = 1 then
  begin
    WizardForm.Caption := 'Обновление {#MyAppName}: v' + gInstalledVer + ' → v' + TargetVer;
    WizardForm.WelcomeLabel1.Caption := 'Обновление {#MyAppName} до v' + TargetVer;
    WizardForm.WelcomeLabel2.Caption :=
      'На этом ПК уже установлена версия v' + gInstalledVer + '.' + #13#10 +
      'Мастер выполнит обновление до v' + TargetVer + ' (Pre-Release).' + #13#10 + #13#10 +
      'Все ваши чаты, настройки, темы, рингтоны и ключи E2EE сохранятся автоматически.' + #13#10 + #13#10 +
      'Нажмите «Далее», чтобы продолжить.';
  end
  else if gInstallMode = 2 then
  begin
    WizardForm.Caption := 'Переустановка {#MyAppName} v' + TargetVer;
    WizardForm.WelcomeLabel1.Caption := 'Переустановка {#MyAppName} v' + TargetVer;
    WizardForm.WelcomeLabel2.Caption :=
      'На этом ПК уже установлена эта же версия (v' + gInstalledVer + ').' + #13#10 +
      'Вы можете переустановить файлы программы без потери данных.' + #13#10 + #13#10 +
      'Все ваши чаты, настройки и ключи E2EE сохранятся.' + #13#10 + #13#10 +
      'Нажмите «Далее», чтобы продолжить.';
  end
  else if gInstallMode = 3 then
  begin
    WizardForm.Caption := 'Откат версии {#MyAppName}: v' + gInstalledVer + ' → v' + TargetVer;
    WizardForm.WelcomeLabel1.Caption := 'Откат версии {#MyAppName} до v' + TargetVer;
    WizardForm.WelcomeLabel2.Caption :=
      'ВНИМАНИЕ: на этом ПК установлена более новая версия v' + gInstalledVer + '!' + #13#10 +
      'Этот установщик выполнит откат до более старой версии v' + TargetVer + '.' + #13#10 + #13#10 +
      'Ваши чаты, настройки и ключи E2EE останутся на месте, но новые функции более свежей версии будут недоступны.' + #13#10 + #13#10 +
      'Нажмите «Далее», если хотите продолжить откат.';
  end
  else
  begin
    WizardForm.Caption := 'Установка {#MyAppName} v' + TargetVer;
    WizardForm.WelcomeLabel1.Caption := 'Добро пожаловать в {#MyAppName} v' + TargetVer;
    WizardForm.WelcomeLabel2.Caption :=
      'На этом ПК {#MyAppName} ещё не установлен.' + #13#10 +
      'Будет выполнена чистая установка версии v' + TargetVer + ' (Pre-Release).' + #13#10 + #13#10 +
      'Данные и ключи шифрования хранятся локально на вашем ПК — без облаков и слежки.' + #13#10 + #13#10 +
      'Нажмите «Далее», чтобы продолжить.';
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if (CurPageID = wpWelcome) and (gInstallMode = 3) and (not WizardSilent) then
  begin
    Result := MsgBox(
      'На вашем ПК установлена более новая версия v' + gInstalledVer + '.' + #13#10 +
      'Вы действительно хотите выполнить откат до версии v{#MyAppVersion}?',
      mbConfirmation, MB_YESNO or MB_DEFBUTTON2
    ) = IDYES;
  end;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = wpReady then
  begin
    case gInstallMode of
      1: WizardForm.NextButton.Caption := 'Обновить';
      2: WizardForm.NextButton.Caption := 'Переустановить';
      3: WizardForm.NextButton.Caption := 'Откатить';
    end;
  end
  else if CurPageID = wpFinished then
  begin
    if gInstallMode = 1 then
    begin
      WizardForm.FinishedHeadingLabel.Caption := '{#MyAppName} обновлён до v{#MyAppVersion}!';
      WizardForm.FinishedLabel.Caption :=
        'Обновление с v' + gInstalledVer + ' до v{#MyAppVersion} успешно завершено.' + #13#10 +
        'Все ваши чаты, настройки и ключи E2EE сохранены.';
    end
    else if gInstallMode = 2 then
    begin
      WizardForm.FinishedHeadingLabel.Caption := '{#MyAppName} v{#MyAppVersion} переустановлен';
      WizardForm.FinishedLabel.Caption :=
        'Файлы программы обновлены. Все ваши чаты, настройки и ключи E2EE сохранены.';
    end
    else if gInstallMode = 3 then
    begin
      WizardForm.FinishedHeadingLabel.Caption := 'Выполнен откат до v{#MyAppVersion}';
      WizardForm.FinishedLabel.Caption :=
        'Установлена версия v{#MyAppVersion} (вместо v' + gInstalledVer + ').' + #13#10 +
        'Ваши чаты, настройки и ключи E2EE сохранены.';
    end
    else
    begin
      WizardForm.FinishedHeadingLabel.Caption := '{#MyAppName} v{#MyAppVersion} установлен!';
    end;
  end;
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo,
  MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
var
  S: String;
begin
  S := 'Режим: ' + GetInstallModeLabel() + NewLine;
  if gInstalledVer <> '' then
    S := S + Space + 'Текущая версия на ПК: v' + gInstalledVer + NewLine
  else
    S := S + Space + 'Текущая версия на ПК: не установлена' + NewLine;
  S := S + Space + 'Устанавливается: v{#MyAppVersion} (Pre-Release)' + NewLine + NewLine;

  if MemoDirInfo <> '' then
    S := S + MemoDirInfo + NewLine + NewLine;
  if MemoTasksInfo <> '' then
    S := S + MemoTasksInfo + NewLine;

  Result := S;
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
