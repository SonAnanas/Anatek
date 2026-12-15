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
  cloud: {
    getConfig: () => ipcRenderer.invoke("cloud:getConfig"), pickFolder: () => ipcRenderer.invoke("cloud:pickFolder"), clear: () => ipcRenderer.invoke("cloud:clear"),
    write: (text, keep) => ipcRenderer.invoke("cloud:write", text, keep), list: () => ipcRenderer.invoke("cloud:list"),
    remove: (name) => ipcRenderer.invoke("cloud:remove", name), read: (name) => ipcRenderer.invoke("cloud:read", name), openFolder: () => ipcRenderer.invoke("cloud:openFolder"),
  },
  secrets: {
    available: () => ipcRenderer.invoke("secret:available"), has: (n) => ipcRenderer.invoke("secret:has", n), set: (n, v) => ipcRenderer.invoke("secret:set", n, v),
    get: (n) => ipcRenderer.invoke("secret:get", n), clear: (n) => ipcRenderer.invoke("secret:clear", n),
  },
  onUpdateProgress: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on("update:progress", h); return () => ipcRenderer.removeListener("update:progress", h); },
});
