import { contextBridge, ipcRenderer } from 'electron'

import type { HexOverlayBridge } from '../shared/hex-assistant/overlay'

const bridge: HexOverlayBridge = {
  read: () => ipcRenderer.invoke('hex-overlay:read'),
  act: (command) => ipcRenderer.invoke('hex-overlay:act', command),
  subscribe(fn) {
    const handler = (_: unknown, data: Parameters<typeof fn>[0]) => fn(data)
    ipcRenderer.on('hex-overlay:changed', handler)
    return () => ipcRenderer.removeListener('hex-overlay:changed', handler)
  }
}
contextBridge.exposeInMainWorld('hexOverlay', bridge)
