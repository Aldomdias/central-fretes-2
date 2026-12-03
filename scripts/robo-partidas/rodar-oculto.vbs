' Roda o robo sem abrir janela preta (usado pelo Agendador de Tarefas).
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
sh.Run """" & fso.BuildPath(fso.GetParentFolderName(WScript.ScriptFullName), "rodar.cmd") & """", 0, True
