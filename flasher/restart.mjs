// Starting the board after it is written, out of the download mode the loader
// left it in.
//
// esptool-js's own "hard_reset" (ESPLoader.after, 0.6.1 and 0.7.1 alike) only
// sets RTS false. esptool.py sets it true first, which pulls EN low, and the
// reset is that pulse. The connect sequence already leaves RTS false, so
// esptool-js's version changes nothing: the board stayed in download mode with
// a dark screen until it was unplugged (4.3B, 2026-12-06, reproduced on COM3).
//
// DTR stays false throughout: DTR held while the chip comes out of reset pulls
// GPIO0 low and lands it in download mode again. The 200 ms pauses are
// esptool.py's for USB-Serial-JTAG, which every board here uses.

/**
 * @param {{ setRTS(state: boolean): Promise<void>, setDTR(state: boolean): Promise<void> }} transport
 * @param {(ms: number) => Promise<void>} [sleep]
 */
export async function restartBoard(transport, sleep = (ms) => new Promise((r) => setTimeout(r, ms))) {
  await transport.setDTR(false)
  await transport.setRTS(true)
  await sleep(200)
  await transport.setRTS(false)
  await sleep(200)
}
