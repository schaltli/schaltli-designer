"use client"

import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DATE_LANGUAGES, dateNames, formatClock, type DateLanguage } from "@/lib/clock-time"

// Settings › Date language (docs/2026-12-06-clock.md, decision 16): the names
// a Clock writes dates with. The device project carries the names
// themselves, so a device needs no tables and a new language no firmware.

export const DATE_LANGUAGE_LABELS: Record<DateLanguage, string> = {
  de: "Deutsch",
  en: "English",
  fr: "Français",
  it: "Italiano",
}

// Sunday 6 December 2026, as a medium date in each language.
const SAMPLE = { year: 2026, month: 12, day: 6, hour: 10, minute: 9, second: 0, weekday: 0 }

interface DateLanguageFieldProps {
  value: string | undefined
  onChange: (language: DateLanguage) => void
}

export function DateLanguageField({ value, onChange }: DateLanguageFieldProps) {
  const selected = (DATE_LANGUAGES as string[]).includes(value ?? "") ? (value as DateLanguage) : "de"
  return (
    <div>
      <Label htmlFor="dateLanguage" className="text-sm">
        Date language
      </Label>
      <Select value={selected} onValueChange={(v) => onChange(v as DateLanguage)}>
        <SelectTrigger id="dateLanguage" className="mt-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {DATE_LANGUAGES.map((lang) => (
            <SelectItem key={lang} value={lang}>
              {DATE_LANGUAGE_LABELS[lang]} ({formatClock("{medium}", SAMPLE, dateNames(lang))})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground mt-1">The names a Clock writes its date with.</p>
    </div>
  )
}
