import 'reflect-metadata'

import { app } from 'electron'
import { join } from 'node:path'

import { bootstrap } from './bootstrap'

if (process.platform === 'win32') {
  app.setAppUserModelId('local.haidou.akari')
  app.setPath(
    'userData',
    app.commandLine.getSwitchValue('user-data-dir') || join(app.getPath('appData'), 'HaiDou-Akari')
  )
}

const gotTheLock = app.requestSingleInstanceLock()

if (gotTheLock) {
  bootstrap()
} else {
  app.quit()
}
