; Audic Desktop Music Player - Inno Setup Script
; Maintained by PlayPixelPro (Based on Audion by AvKov)

#define MyAppName "Audic Desktop Music Player"
#define MyAppShortName "Audic"
#ifndef MyAppVersion
  #define MyAppVersion "2.1.2"
#endif
#define MyAppPublisher "PlayPixelPro"
#define MyAppURL "https://github.com/playpixelpro/Audic-Desktop"
#define MyAppExeName "audic.exe"
#define KofiURL "https://ko-fi.com/playpixelpro"
#define BmacURL "https://buymeacoffee.com/playpixelpro"

[Setup]
AppId={{8D6E4E9A-3F5B-4D2C-9A7E-6B2F8C1E5A04}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}/issues
AppUpdatesURL={#MyAppURL}/releases
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
LicenseFile=..\..\LICENSE
OutputDir=output
OutputBaseFilename=Audic-Desktop-{#MyAppVersion}-x64-Setup
SetupIconFile=..\..\src-tauri\icons\icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}
WizardStyle=modern dynamic
WizardImageFile=assets\wizard-sidebar.bmp
WizardSmallImageFile=assets\wizard-small.bmp
WizardImageStretch=yes
Compression=lzma2/ultra64
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\..\src-tauri\target\release\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; AppUserModelID: "com.playpixelpro.audic"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppShortName}"; Filename: "{app}\{#MyAppExeName}"; AppUserModelID: "com.playpixelpro.audic"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[Code]
var
  KofiBtn: TNewButton;
  BmacBtn: TNewButton;
  CreditLabel: TNewStaticText;

procedure OpenSupportURL(const Url: string);
var
  ErrorCode: Integer;
begin
  ShellExec('open', Url, '', '', SW_SHOWNORMAL, ewNoWait, ErrorCode);
end;

procedure KofiBtnClick(Sender: TObject);
begin
  OpenSupportURL('{#KofiURL}');
end;

procedure BmacBtnClick(Sender: TObject);
begin
  OpenSupportURL('{#BmacURL}');
end;

procedure InitializeWizard;
var
  BtnTop: Integer;
  BtnHeight: Integer;
begin
  BtnTop := WizardForm.CancelButton.Top;
  BtnHeight := WizardForm.CancelButton.Height;

  { Ko-fi Support Button (bottom-left) }
  KofiBtn := TNewButton.Create(WizardForm);
  KofiBtn.Parent := WizardForm;
  KofiBtn.Caption := 'Ko-fi';
  KofiBtn.Left := ScaleX(12);
  KofiBtn.Top := BtnTop;
  KofiBtn.Width := ScaleX(74);
  KofiBtn.Height := BtnHeight;
  KofiBtn.Anchors := [akLeft, akBottom];
  KofiBtn.OnClick := @KofiBtnClick;

  { Buy Me a Coffee Support Button (next to Ko-fi) }
  BmacBtn := TNewButton.Create(WizardForm);
  BmacBtn.Parent := WizardForm;
  BmacBtn.Caption := 'Buy Me a Coffee';
  BmacBtn.Left := KofiBtn.Left + KofiBtn.Width + ScaleX(6);
  BmacBtn.Top := BtnTop;
  BmacBtn.Width := ScaleX(118);
  BmacBtn.Height := BtnHeight;
  BmacBtn.Anchors := [akLeft, akBottom];
  BmacBtn.OnClick := @BmacBtnClick;

  { Attribution note on the Welcome page }
  CreditLabel := TNewStaticText.Create(WizardForm.WelcomePage);
  CreditLabel.Parent := WizardForm.WelcomePage;
  CreditLabel.Caption := 'Maintained by PlayPixelPro (Based on Audion by AvKov)';
  CreditLabel.Left := WizardForm.WelcomeLabel2.Left;
  CreditLabel.Top := WizardForm.WelcomePage.Height - ScaleY(28);
  CreditLabel.Width := WizardForm.WelcomeLabel2.Width;
  CreditLabel.Anchors := [akLeft, akRight, akBottom];
  CreditLabel.Font.Size := 8;
end;
