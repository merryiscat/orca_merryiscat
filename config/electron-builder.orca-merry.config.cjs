const { mkdirSync, readFileSync, readdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const release = require('./electron-builder.config.cjs')
const { name, version, appId, repo } = require('../src/shared/custom/merry-app.json')

const buildDir = join(__dirname, '..', 'node_modules', '.cache', name)

const replaceAll = (text, from, to, file) => {
  if (!text.includes(from)) {
    throw new Error(`${file} no longer contains: ${from}`)
  }
  return text.replaceAll(from, to)
}

// The stock removal tries each file once, and Windows can still hold the exe just after the app is stopped.
const DELETE_APP_EXE = `!macro MERRY_DELETE_APP_EXE
  \${ifNot} \${isUpdated}
    Push $0
    \${For} $0 1 120
      Delete "$INSTDIR\\\${APP_EXECUTABLE_FILENAME}"
      \${ifNot} \${FileExists} "$INSTDIR\\\${APP_EXECUTABLE_FILENAME}"
        \${ExitFor}
      \${endIf}
      Sleep 250
    \${Next}
    ClearErrors
    Pop $0
  \${endIf}
!macroend

`

// The original's installer script names folders, processes and registry keys that a second app must not touch.
function writeInstallerHooks() {
  const sourceDir = join(__dirname, 'nsis')
  mkdirSync(buildDir, { recursive: true })
  for (const file of readdirSync(sourceDir).filter((one) => one.endsWith('.nsh'))) {
    // A Windows checkout has CRLF.
    let text = readFileSync(join(sourceDir, file), 'utf8').replaceAll('\r\n', '\n')
    text = text.replaceAll('$LOCALAPPDATA\\Orca\\', `$LOCALAPPDATA\\${name}\\`)
    text = text.replaceAll('"$LOCALAPPDATA\\Orca"', `"$LOCALAPPDATA\\${name}"`)
    if (file === 'orca-installer-hooks.nsh') {
      text = replaceAll(text, '"Orca.Markdown"', `"${name}.Markdown"`, file)
      text = replaceAll(text, '"Orca.Tabular"', `"${name}.Tabular"`, file)
      // ~/.orca/agent-hooks is shared, and this uninstaller cannot see the original's registration.
      text = replaceAll(
        text,
        `nsExec::Exec '"$INSTDIR\\\${APP_EXECUTABLE_FILENAME}" --orca-uninstall-remove-agent-hooks'\n      Pop $0`,
        '',
        file
      )
      // Hosts are stopped by folder below; this name is the original's too.
      text = replaceAll(
        text,
        `nsExec::Exec 'taskkill /F /IM "orca-terminal-daemon.exe" $2'\n    Pop $0`,
        '',
        file
      )
      text = replaceAll(
        text,
        '!macro customInstall\n',
        `!macro customInstall\n  WriteRegStr SHELL_CONTEXT "\${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "${version}"\n`,
        file
      )
      text = replaceAll(
        text,
        '!macro customUnInstall\n',
        `${DELETE_APP_EXE}!macro customUnInstall\n`,
        file
      )
      text = replaceAll(
        text,
        '  !insertmacro ORCA_DELETE_APP_DATA\n',
        '  !insertmacro ORCA_DELETE_APP_DATA\n  !insertmacro MERRY_DELETE_APP_EXE\n',
        file
      )
    }
    if (/LOCALAPPDATA[%$]?\\Orca[\\"]/.test(text.replace(/^\s*;.*$/gm, ''))) {
      throw new Error(`${file} still uses the original's folder`)
    }
    writeFileSync(join(buildDir, file), text)
  }
  return join(buildDir, 'orca-installer-hooks.nsh')
}

const icon = join(__dirname, '..', 'custom', 'windows-app', 'icon.ico')

module.exports = {
  ...release,
  appId,
  productName: name,
  protocols: undefined,
  extraMetadata: { ...release.extraMetadata, name, productName: name },
  // This build is unsigned, so the updater must not expect the original's publisher; it still checks the feed's sha512.
  win: {
    ...release.win,
    executableName: name,
    icon,
    verifyUpdateCodeSignature: false,
    signtoolOptions: { ...release.win.signtoolOptions, publisherName: undefined }
  },
  publish: {
    provider: 'generic',
    url: `https://github.com/${repo}/releases/latest/download`,
    channel: 'stable'
  },
  nsis: {
    ...release.nsis,
    artifactName: `${name}_ver${version}.\${ext}`,
    installerIcon: icon,
    uninstallerIcon: icon,
    include: writeInstallerHooks()
  }
}
