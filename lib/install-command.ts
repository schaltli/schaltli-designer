// The command that installs or updates the designer on a Pekaway, started by
// the dashboard's «Install Schaltli» / «Update Schaltli» (deploy/node-red-install-flow.json)
// and by the update page (docs/2026-12-05-update-page.md, decision 6). One
// definition, so both start the same thing; e2e/update-page.spec.ts checks
// the flow's command against it.
//
// The script comes from main every time, so it is always the newest - and so
// is the progress page inside it - however old the designer that starts it.
// It runs in a unit of its own (systemd-run), outside whatever started it:
// the install stops the designer, and Node-RED's deploy would end a child.

export const INSTALL_SCRIPT_URL = "https://raw.githubusercontent.com/schaltli/schaltli-designer/main/deploy/pekaway-install.sh"
export const INSTALL_SCRIPT_PATH = "/home/pi/.schaltli/pekaway-install.sh"
export const INSTALL_UNIT = "schaltli-install"

// A release or pre-release tag - nothing else reaches the shell.
export const RELEASE_REF = /^fw-\d{4}\.\d{2}\.\d{2}\.\d+(?:-pre\.[a-z0-9_]+)?$/

export function installCommand(ref?: string): string {
  if (ref !== undefined && !RELEASE_REF.test(ref)) throw new Error(`not a release: ${ref}`)
  return (
    `mkdir -p /home/pi/.schaltli && curl -fsSL ${INSTALL_SCRIPT_URL} -o ${INSTALL_SCRIPT_PATH} && ` +
    `sudo -n systemd-run --quiet --collect --unit ${INSTALL_UNIT} --uid pi bash ${INSTALL_SCRIPT_PATH}` +
    (ref ? ` --ref ${ref}` : "")
  )
}
