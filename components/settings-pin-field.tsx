"use client"

/**
 * «Settings PIN» in the project's properties (docs/2026-11-18-device-
 * settings.md decision 8): the PIN that guards the device's settings. Digits
 * only, 4 to 6, shown as dots with an eye to show it, empty for none. The
 * project only ever holds a valid one: while what is typed is not, the field
 * says why and the project keeps what it had.
 */

import { useEffect, useState } from "react"
import { Eye, EyeOff } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SETTINGS_PIN_MAX, settingsPinProblem } from "@/lib/device-settings"

interface SettingsPinFieldProps {
  value: string | undefined
  onChange: (pin: string | undefined) => void
}

export function SettingsPinField({ value, onChange }: SettingsPinFieldProps) {
  const [typed, setTyped] = useState(value ?? "")
  const [shown, setShown] = useState(false)
  useEffect(() => setTyped(value ?? ""), [value])
  const problem = settingsPinProblem(typed)

  return (
    <div>
      <Label htmlFor="settings-pin" className="text-sm">
        Settings PIN
      </Label>
      <div className="relative mt-1">
        <Input
          id="settings-pin"
          type={shown ? "text" : "password"}
          inputMode="numeric"
          autoComplete="off"
          maxLength={SETTINGS_PIN_MAX}
          value={typed}
          aria-invalid={problem !== null}
          aria-describedby="settings-pin-hint"
          onChange={(e) => {
            // Letters never get in; a PIN is digits only.
            const next = e.target.value.replace(/\D/g, "").slice(0, SETTINGS_PIN_MAX)
            setTyped(next)
            if (settingsPinProblem(next) === null) onChange(next === "" ? undefined : next)
          }}
          className="pr-9"
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? "Hide PIN" : "Show PIN"}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        >
          {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      <p id="settings-pin-hint" role={problem ? "alert" : undefined} className={`text-xs mt-1 ${problem ? "text-destructive" : "text-muted-foreground"}`}>
        {problem ?? "Asked on the device before its settings open. 4 to 6 digits, empty for none."}
      </p>
    </div>
  )
}
