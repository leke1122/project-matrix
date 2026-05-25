' 双击本文件启动（路径含中文时比 bat 更稳）
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
bat = dir & "\start-matrix.bat"
If Not fso.FileExists(bat) Then
  MsgBox "找不到 start-matrix.bat" & vbCrLf & dir, vbCritical, "Project Matrix"
  WScript.Quit 1
End If
shell.CurrentDirectory = dir
' 1 = 正常窗口并等待（实际由 bat 内 node 常驻）
shell.Run "cmd.exe /k call """ & bat & """", 1, False
