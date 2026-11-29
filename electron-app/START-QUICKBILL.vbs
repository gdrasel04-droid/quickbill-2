Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

appDir = fso.GetParentFolderName(WScript.ScriptFullName)
electronExe = fso.BuildPath(appDir, "node_modules\electron\dist\electron.exe")

If Not fso.FileExists(electronExe) Then
  setupBat = fso.BuildPath(appDir, "SETUP-DESKTOP-APP.bat")
  shell.Run """" & setupBat & """", 1, False
  WScript.Quit
End If

' Launch Electron GUI directly with ZERO black CMD window
shell.CurrentDirectory = appDir
shell.Run """" & electronExe & """ """ & appDir & """", 1, False
