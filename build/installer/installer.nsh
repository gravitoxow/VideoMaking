; Instalador com visual próprio do VideoMaking.
;
; O electron-builder gera um instalador NSIS no modo "assistido" (oneClick: false) e inclui este arquivo antes do
; script dele. Aqui a janela padrão do Windows vira um cartão escuro, sem moldura, com a arte do app:
;   1. Boas-vindas: botão "Instalar" (só na primeira instalação; nas atualizações esta tela é pulada).
;   2. Instalando / Atualizando: barra de progresso própria.
;   3. "Pronto! Abrindo o VideoMaking…" e o app abre sozinho.
; As imagens ficam em build/installer/art/<escala>/ (uma por escala de tela, para o texto ficar nítido) e são
; geradas por build/installer/gerar-arte.mjs. As medidas abaixo (em px na escala 100%) são as mesmas de lá.
;
; O desinstalador continua com as páginas padrão, com a barra lateral do app (sidebar.bmp) e as cores escuras.

!include nsDialogs.nsh
!include WinMessages.nsh

ManifestDPIAware true
InstProgressFlags smooth

!ifdef BUILD_UNINSTALLER
  ; páginas padrão do desinstalador (boas-vindas, fim e cabeçalho) no escuro, como o app
  !define MUI_BGCOLOR 0F3B40
  !define MUI_TEXTCOLOR F3F8F6
!endif

!ifndef BUILD_UNINSTALLER

!define VM_ART "${__FILEDIR__}\art" ; barras invertidas: o makensis do Windows não acha *.bmp com "/" (o do Linux converte)
!define VM_BG_COLOR 0F3B40
!define MUI_CUSTOMFUNCTION_GUIINIT vmGuiInit

; ao terminar de instalar, segue sozinho para a última etapa (abrir o app)
AutoCloseWindow true

Var vmScale
Var vmPanel
Var vmBar

; px da escala 100% -> px da tela atual
!macro vmPx OUT VALUE
  IntOp ${OUT} ${VALUE} * $vmScale
  IntOp ${OUT} ${OUT} / 100
!macroend
!define vmPx "!insertmacro vmPx"

; cria uma imagem (STATIC + bitmap) dentro de PARENT e a manda para o fundo da pilha
!macro vmImage PARENT FILE X Y W H OUT
  System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x5400000E, i ${X}, i ${Y}, i ${W}, i ${H}, p ${PARENT}, p 0, p 0, p 0) p .s'
  Pop ${OUT}
  System::Call 'user32::LoadImageW(p 0, w "${FILE}", i 0, i 0, i 0, i 0x10) p .s'
  Exch $0
  SendMessage ${OUT} 0x172 0 $0 ; STM_SETIMAGE
  Pop $0
  System::Call 'user32::SetWindowPos(p ${OUT}, p 1, i 0, i 0, i 0, i 0, i 0x13)' ; HWND_BOTTOM
!macroend

!macro vmHide ID
  GetDlgItem $0 $HWNDPARENT ${ID}
  ShowWindow $0 ${SW_HIDE}
!macroend

; Voltar/Avançar/Cancelar: além de escondidos, ficam fora da janela (o NSIS mostra o "Voltar" de novo no fim da
; instalação, por um instante, antes de passar para a última etapa).
!macro vmAway ID
  GetDlgItem $0 $HWNDPARENT ${ID}
  System::Call 'user32::SetWindowPos(p r0, p 0, i -3000, i -3000, i 0, i 0, i 0x15)'
!macroend

; As funções ficam dentro de customHeader porque o electron-builder pode incluir este arquivo antes de registrar a
; pasta de plugins dele (StdUtils, usado por ${isUpdated}); customHeader entra no script depois disso.
!macro customHeader
Function vmHideOuter
  Push $0
  ; botões, textos e linhas da moldura padrão
  !insertmacro vmHide 1
  !insertmacro vmHide 2
  !insertmacro vmHide 3
  !insertmacro vmHide 1028
  !insertmacro vmHide 1256
  !insertmacro vmHide 1034
  !insertmacro vmHide 1035
  !insertmacro vmHide 1037
  !insertmacro vmHide 1038
  !insertmacro vmHide 1039
  !insertmacro vmHide 1045
  !insertmacro vmHide 1046
  !insertmacro vmAway 1
  !insertmacro vmAway 2
  !insertmacro vmAway 3
  Pop $0
FunctionEnd

Function vmGuiInit
  ; escala da tela (100% a 200%), pelo DPI do Windows
  System::Call 'user32::GetDC(p 0) p .r0'
  System::Call 'gdi32::GetDeviceCaps(p r0, i 88) i .r1'
  System::Call 'user32::ReleaseDC(p 0, p r0)'
  IntOp $1 $1 * 100
  IntOp $1 $1 / 96
  ${If} $1 >= 200
    StrCpy $vmScale 200
  ${ElseIf} $1 >= 175
    StrCpy $vmScale 175
  ${ElseIf} $1 >= 150
    StrCpy $vmScale 150
  ${ElseIf} $1 >= 125
    StrCpy $vmScale 125
  ${Else}
    StrCpy $vmScale 100
  ${EndIf}

  ; só as imagens da escala usada
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\vm"
  ${If} $vmScale == 200
    File "${VM_ART}\200\*.bmp"
  ${ElseIf} $vmScale == 175
    File "${VM_ART}\175\*.bmp"
  ${ElseIf} $vmScale == 150
    File "${VM_ART}\150\*.bmp"
  ${ElseIf} $vmScale == 125
    File "${VM_ART}\125\*.bmp"
  ${Else}
    File "${VM_ART}\100\*.bmp"
  ${EndIf}

  ; janela sem barra de título e sem borda
  System::Call 'user32::GetWindowLongW(p $HWNDPARENT, i -16) i .r0'
  IntOp $1 0x00C40000 ~ ; WS_CAPTION | WS_THICKFRAME
  IntOp $0 $0 & $1
  System::Call 'user32::SetWindowLongW(p $HWNDPARENT, i -16, i r0)'
  System::Call 'user32::GetWindowLongW(p $HWNDPARENT, i -20) i .r0'
  IntOp $1 0x00020301 ~ ; WS_EX_DLGMODALFRAME | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_STATICEDGE
  IntOp $0 $0 & $1
  System::Call 'user32::SetWindowLongW(p $HWNDPARENT, i -20, i r0)'

  ; tamanho e posição: centralizada na área de trabalho
  ${vmPx} $2 600
  ${vmPx} $3 380
  System::Call '*(i, i, i, i) p .r4'
  System::Call 'user32::SystemParametersInfoW(i 0x30, i 0, p r4, i 0)' ; SPI_GETWORKAREA
  System::Call '*$4(i .r5, i .r6, i .r7, i .r8)'
  System::Free $4
  IntOp $7 $7 - $5
  IntOp $7 $7 - $2
  IntOp $7 $7 / 2
  IntOp $7 $7 + $5
  IntOp $8 $8 - $6
  IntOp $8 $8 - $3
  IntOp $8 $8 / 2
  IntOp $8 $8 + $6
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i r7, i r8, i r2, i r3, i 0x24)' ; SWP_NOZORDER | SWP_FRAMECHANGED

  ; Windows 11: cantos arredondados e borda discreta (no Windows 10 isso é ignorado)
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 33, *i 2, i 4)'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 34, *i 0x0068612F, i 4)'

  ; fundo escuro também entre uma tela e outra
  SetCtlColors $HWNDPARENT "" ${VM_BG_COLOR}

  ; as páginas ocupam a janela inteira
  GetDlgItem $0 $HWNDPARENT 1018
  System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i r2, i r3, i 0x14)'
  Call vmHideOuter
FunctionEnd

; ---- 1. Boas-vindas -------------------------------------------------------------------------------------------

Function vmWelcome
  ${If} ${isUpdated}
    Abort ; atualização: vai direto para a barra de progresso
  ${EndIf}
  Call vmHideOuter
  nsDialogs::Create 1018
  Pop $R0
  ${If} $R0 == error
    Abort
  ${EndIf}
  SetCtlColors $R0 "" ${VM_BG_COLOR}

  ; botão Instalar
  ${vmPx} $1 190
  ${vmPx} $2 252
  ${vmPx} $3 220
  ${vmPx} $4 48
  nsDialogs::CreateControl STATIC ${WS_CHILD}|${WS_VISIBLE}|${WS_CLIPSIBLINGS}|${SS_BITMAP}|${SS_NOTIFY} 0 $1 $2 $3 $4 ""
  Pop $R1
  ${NSD_SetImage} $R1 "$PLUGINSDIR\vm\button.bmp" $R5
  ${NSD_OnClick} $R1 vmInstallClick

  ; fechar
  ${vmPx} $1 556
  ${vmPx} $2 12
  ${vmPx} $3 32
  ${vmPx} $4 32
  nsDialogs::CreateControl STATIC ${WS_CHILD}|${WS_VISIBLE}|${WS_CLIPSIBLINGS}|${SS_BITMAP}|${SS_NOTIFY} 0 $1 $2 $3 $4 ""
  Pop $R2
  ${NSD_SetImage} $R2 "$PLUGINSDIR\vm\close.bmp" $R6
  ${NSD_OnClick} $R2 vmCloseClick

  ; textos de baixo e fundo (por baixo dos botões)
  ${vmPx} $1 40
  ${vmPx} $2 246
  ${vmPx} $3 520
  ${vmPx} $4 100
  !insertmacro vmImage $R0 "$PLUGINSDIR\vm\panel-welcome.bmp" $1 $2 $3 $4 $R3
  ${vmPx} $1 600
  ${vmPx} $2 380
  !insertmacro vmImage $R0 "$PLUGINSDIR\vm\bg.bmp" 0 0 $1 $2 $R4

  nsDialogs::Show
  ${NSD_FreeImage} $R5
  ${NSD_FreeImage} $R6
FunctionEnd

Function vmInstallClick
  Pop $0
  SendMessage $HWNDPARENT 0x408 1 0 ; próxima página
FunctionEnd

Function vmCloseClick
  Pop $0
  SendMessage $HWNDPARENT ${WM_CLOSE} 0 0
FunctionEnd

; ---- 2. Instalando / Atualizando ------------------------------------------------------------------------------

Function vmInstShow
  Call vmHideOuter
  FindWindow $R0 "#32770" "" $HWNDPARENT
  ${vmPx} $1 600
  ${vmPx} $2 380
  System::Call 'user32::SetWindowPos(p R0, p 0, i 0, i 0, i r1, i r2, i 0x14)'
  SetCtlColors $R0 "" ${VM_BG_COLOR}

  ; some com o texto de status, a lista de detalhes e o botão "Mostrar detalhes"
  GetDlgItem $0 $R0 1006
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $R0 1016
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $R0 1027
  ShowWindow $0 ${SW_HIDE}

  ${If} ${isUpdated}
    StrCpy $R1 "$PLUGINSDIR\vm\panel-upd.bmp"
  ${Else}
    StrCpy $R1 "$PLUGINSDIR\vm\panel-inst.bmp"
  ${EndIf}
  ${vmPx} $1 40
  ${vmPx} $2 246
  ${vmPx} $3 520
  ${vmPx} $4 100
  !insertmacro vmImage $R0 $R1 $1 $2 $3 $4 $vmPanel
  ${vmPx} $1 600
  ${vmPx} $2 380
  !insertmacro vmImage $R0 "$PLUGINSDIR\vm\bg.bmp" 0 0 $1 $2 $R2

  ; barra de progresso própria: sem o tema do Windows, sem borda, laranja sobre um trilho escuro
  GetDlgItem $vmBar $R0 1004
  System::Call 'uxtheme::SetWindowTheme(p $vmBar, w " ", w " ")'
  System::Call 'user32::GetWindowLongW(p $vmBar, i -16) i .r0'
  IntOp $1 0x00800000 ~ ; WS_BORDER
  IntOp $0 $0 & $1
  IntOp $0 $0 | 9 ; PBS_SMOOTH | PBS_MARQUEE (a extração é um passo só e a barra do NSIS ficaria parada)
  System::Call 'user32::SetWindowLongW(p $vmBar, i -16, i r0)'
  System::Call 'user32::GetWindowLongW(p $vmBar, i -20) i .r0'
  IntOp $1 0x00020200 ~ ; WS_EX_CLIENTEDGE | WS_EX_STATICEDGE
  IntOp $0 $0 & $1
  System::Call 'user32::SetWindowLongW(p $vmBar, i -20, i r0)'
  SendMessage $vmBar 0x409 0 0x004AD8FF ; PBM_SETBARCOLOR  #FFD84A
  SendMessage $vmBar 0x2001 0 0x0068612F ; PBM_SETBKCOLOR  #2F6168
  ${vmPx} $1 150
  ${vmPx} $2 290
  ${vmPx} $3 300
  ${vmPx} $4 4
  System::Call 'user32::SetWindowPos(p $vmBar, p 0, i r1, i r2, i r3, i r4, i 0x34)'
  SendMessage $vmBar 0x40A 1 25 ; PBM_SETMARQUEE: barra andando enquanto instala
FunctionEnd
!macroend

; ---- ganchos do electron-builder ------------------------------------------------------------------------------

!macro customWelcomePage
  Page custom vmWelcome
!macroend

; instala só para o usuário atual, sem a tela "para mim / para todos"
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; vem logo antes da página de progresso: deixa a página com o nosso visual
!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW vmInstShow
!macroend

; fim da instalação: barra cheia e "Pronto! Abrindo o VideoMaking…"
!macro customInstall
  ${IfNot} ${Silent}
  ${AndIf} $vmPanel != ""
    ; para a animação e enche a barra
    SendMessage $vmBar 0x40A 0 0 ; PBM_SETMARQUEE desligado
    System::Call 'user32::GetWindowLongW(p $vmBar, i -16) i .r0'
    IntOp $1 0x8 ~
    IntOp $0 $0 & $1
    System::Call 'user32::SetWindowLongW(p $vmBar, i -16, i r0)'
    SendMessage $vmBar 0x406 0 100 ; PBM_SETRANGE32 0..100
    SendMessage $vmBar 0x402 100 0 ; PBM_SETPOS
    System::Call 'user32::LoadImageW(p 0, w "$PLUGINSDIR\vm\panel-done.bmp", i 0, i 0, i 0, i 0x10) p .r0'
    SendMessage $vmPanel 0x172 0 $0
    Sleep 900
  ${EndIf}
!macroend

; última etapa: abre o app (com --updated quando foi atualização) e fecha o instalador
!macro customFinishPage
  Function vmFinish
    HideWindow
    ${If} ${isUpdated}
      StrCpy $1 "--updated"
    ${Else}
      StrCpy $1 ""
    ${EndIf}
    ; o .exe direto (pelo atalho .lnk o Windows pode descartar o --updated)
    ${StdUtils.ExecShellAsUser} $0 "$appExe" "open" "$1"
    SetErrorLevel 0
    Quit
  FunctionEnd
  Page custom vmFinish
!macroend

!endif
