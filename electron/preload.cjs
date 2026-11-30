const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("masaustu", {
  httpPost: (url, body) => ipcRenderer.invoke("http-post", url, body),
  quit: () => ipcRenderer.invoke("quit"),
  updateStart: (repo) => ipcRenderer.invoke("update:start", repo),
  updateCancel: () => ipcRenderer.invoke("update:cancel"),
  autosave: {
    write: (text) => ipcRenderer.invoke("autosave:write", text),
    list: () => ipcRenderer.invoke("autosave:list"),
    remove: (name) => ipcRenderer.invoke("autosave:remove", name),
    read: (name) => ipcRenderer.invoke("autosave:read", name),
    openFolder: () => ipcRenderer.invoke("autosave:openFolder"),
  },
  onUpdateProgress: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on("update:progress", h); return () => ipcRenderer.removeListener("update:progress", h); },
});
