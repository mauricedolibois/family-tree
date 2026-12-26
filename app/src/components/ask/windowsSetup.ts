// src/components/ask/windowsSetup.ts
// The setup file for Windows (docs/ask.md): a web page cannot run commands, but it can
// offer a file with them. It installs Ollama if missing, allows this page, restarts
// Ollama and loads a model if there is none. Everything for this user only, no
// administrator rights.

import type { Messages } from '@/i18n/messages'

export const SETUP_FILE = 'stammbaum-setup.bat'

/** The console shows accents wrongly depending on its settings, so they are left out */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w .,:;/()'-]/g, '')

export function windowsSetup(origin: string, model: string, texts: Messages['ask']['file']): string {
  // Both end up in commands: nothing but an address and a model name may get in
  if (!/^https?:\/\/[a-z0-9.-]+(:\d+)?$/.test(origin)) throw new Error(`unexpected address ${origin}`)
  if (!/^[a-z0-9.:-]+$/.test(model)) throw new Error(`unexpected model ${model}`)
  const say = (text: string) => `echo ${plain(text)}`

  return [
    '@echo off',
    'setlocal',
    'title Ollama',
    'set "DIR=%LOCALAPPDATA%\\Programs\\Ollama"',
    'set "EXE=%DIR%\\ollama.exe"',
    '',
    say(`1/4 ${texts.install}`),
    'if exist "%EXE%" goto allow',
    'winget install --id Ollama.Ollama --exact --source winget',
    'if exist "%EXE%" goto allow',
    say(texts.installByHand),
    'start "" https://ollama.com/download',
    'pause',
    'exit /b 1',
    '',
    ':allow',
    say(`2/4 ${texts.allow}`),
    'set "OLD="',
    'for /f "tokens=2,*" %%a in (\'reg query HKCU\\Environment /v OLLAMA_ORIGINS 2^>nul ^| find "OLLAMA_ORIGINS"\') do set "OLD=%%b"',
    `set "NEW=${origin}"`,
    'if not defined OLD goto save',
    // Addresses allowed before stay
    `echo ,%OLD%,| find ",${origin}," >nul`,
    `if errorlevel 1 (set "NEW=%OLD%,${origin}") else (set "NEW=%OLD%")`,
    ':save',
    'setx OLLAMA_ORIGINS "%NEW%" >nul',
    'set "OLLAMA_ORIGINS=%NEW%"',
    '',
    say(`3/4 ${texts.restart}`),
    'taskkill /f /im "ollama app.exe" >nul 2>&1',
    'taskkill /f /im ollama.exe >nul 2>&1',
    'ping -n 3 127.0.0.1 >nul',
    'if exist "%DIR%\\ollama app.exe" (start "" "%DIR%\\ollama app.exe") else (start "" /min "%EXE%" serve)',
    'set TRIES=0',
    ':wait',
    '"%EXE%" list >nul 2>&1',
    'if not errorlevel 1 goto model',
    'set /a TRIES+=1',
    'if %TRIES% geq 30 goto failed',
    'ping -n 3 127.0.0.1 >nul',
    'goto wait',
    '',
    ':model',
    say(`4/4 ${texts.model}`),
    '"%EXE%" list | find ":" >nul',
    'if not errorlevel 1 goto done',
    `"%EXE%" pull ${model}`,
    'if errorlevel 1 goto failed',
    '',
    ':done',
    'echo.',
    say(texts.done),
    'pause',
    'exit /b 0',
    '',
    ':failed',
    'echo.',
    say(texts.failed),
    'pause',
    'exit /b 1',
    '',
  ].join('\r\n')
}
