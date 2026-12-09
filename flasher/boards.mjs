// The boards a person can buy, as a person recognises them: the exact product
// name, something visible to tell it apart from the others, and what has to
// appear on its glass once it is flashed. The chip cannot be asked - all of them
// are ESP32-S3 with 16 MB - so this list is the only thing standing between a
// buyer and the wrong firmware (docs/2026-09-18-factory-image.md, decision 8).
//
// `id` is the device id the firmware announces and the release manifest files
// its images under. A release naming an id that is not here still shows up on
// the page, under its bare id, so a new board cannot go missing quietly.

export const BOARDS = [
  {
    id: "waveshare-knob-1v8",
    name: 'Waveshare ESP32-S3 Knob Touch LCD 1.8"',
    hint: "Round screen, 360 × 360, sitting in a ring you can turn.",
    expect: "its settings, with «Schaltli is running» at the top",
    // Hard-won: the board has one USB-C socket, and whether the flasher can
    // connect depends on which way round the plug goes in.
    note: "This board has a single USB-C port. If it will not connect, unplug the cable, turn the plug over and plug it back in.",
  },
  {
    id: "waveshare-touch-lcd-4v3b",
    name: "Waveshare ESP32-S3 Touch LCD 4.3B",
    hint: "800 × 480 capacitive touch, screw terminals on the back for 7–36 V.",
    expect: "its settings, with «Schaltli is running» at the top",
  },
  {
    id: "waveshare-touch-lcd-4",
    name: 'Waveshare ESP32-S3 Touch LCD 4"',
    hint: "Square screen, 480 × 480, screw terminals on the back for 7–36 V. «Rev 4.0» is printed on the back.",
    expect: "its settings, with «Schaltli is running» at the top",
    // The V3 of the same name has another IO expander (a TCA9554) where the
    // panel's power and reset come from, and this firmware stops at boot on
    // it with a black screen (schaltli-firmware, waveshare4/BoardProfile.h).
    note: "Only the board revision with «Rev 4.0» on the back. An older V3 looks the same from the front but stays dark with this firmware.",
  },
  {
    id: "waveshare-touch-lcd-7",
    name: 'Waveshare ESP32-S3 Touch LCD 7"',
    hint: "800 × 480 capacitive touch, two USB-C sockets marked UART and USB. Not the 7B (1024 × 600).",
    expect: "its settings, with «Schaltli is running» at the top",
    // Not on the bench: tested by forum users on Rev 1.2 (tasks/waveshare-7-plan.md).
    // Images before this board had its own firmware switched the USB socket
    // off (USB_SEL), and the UART socket works either way.
    // The switch: on Rev 1.2, set to UART2 the page reports no connection;
    // UART1 works (forum, Michl, 2026-12-08).
    note: "Plug the cable into the USB-C socket marked UART. Rev 1.2 has a small switch next to BOOT: set it to UART1, otherwise the page finds no board. The 7B looks similar but has another screen and does not work with this firmware.",
  },
  {
    id: "lilygo-t-encoder-pro",
    name: "LilyGO T-Encoder Pro",
    hint: "Round 1.2\" AMOLED, 390 × 390, in a ring you can turn and press.",
    expect: "its settings, with «Schaltli is running» at the top",
    // Only the bench revision, SH8601 panel and CHSC5816 touch; LilyGO's
    // newer one (CO5300, CST816) stays dark (tasks/lilygo-t-encoder-pro-plan.md,
    // decision 5). GPIO 0, the boot strap, is the ring's push key.
    note: "Tested on the revision with the SH8601 screen. Do not press the ring while plugging the board in: it then waits for a flasher instead of starting.",
  },
  {
    id: "m5stack-papers3",
    name: "M5Stack PaperS3",
    hint: '4.7" e-paper, 960 × 540.',
    expect: "its settings, with «Schaltli is running» at the top - e-paper takes a second or two to draw them, so give it that",
  },
]

/** @param {string} id */
export function boardFor(id) {
  return BOARDS.find((b) => b.id === id) || { id, name: id, hint: "", expect: "its settings, with «Schaltli is running» at the top" }
}
