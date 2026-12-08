/**
 * Startup contract between Electron main and the main window's preload.
 *
 * The main window is created before main has finished registering its IPC
 * handlers, so the renderer's own start-up work (process launch, parsing the
 * bundle, the first React commit) overlaps the rest of main's boot instead of
 * waiting behind it. The renderer must still never reach a handler that is not
 * registered yet: a window created that early carries
 * {@link AWAIT_MAIN_READY_ARG}, and its preload then holds every
 * `ipcRenderer.invoke` and `ipcRenderer.send` until the one invoke on
 * {@link MAIN_READY_CHANNEL} settles. Main settles it at the point where it
 * used to create the window.
 */
export const MAIN_READY_CHANNEL = 'startup:await-main-ready'

/** Present in `process.argv` of a renderer whose IPC must wait for main. */
export const AWAIT_MAIN_READY_ARG = '--taskwraith-await-main-ready'
