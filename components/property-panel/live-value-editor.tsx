"use client"

/**
 * One live value, opened from its chip (docs/2026-10-07-live-values.md,
 * «The rule form»; mockup R3): where it reads from, how the value is
 * written, the rules read top to bottom, Otherwise and No value yet. ‹ and ›
 * go to the chip before and after in the same text without closing.
 *
 * A text result is typed as text; `{value}` in it stands for the value in
 * its format. Nothing is a language here: the form writes the live value's
 * data and reads it back.
 */

import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react"
import { ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react"
import { DeviceTopicsContext } from "@/components/device-topics-context"
import { TopicAdderContext } from "@/components/topic-adder-context"
import { deviceTopicNamed, withOfferedTopics } from "@/lib/device-topics"
import { setLiveValueTest } from "@/lib/live-value-test"
import type { ProjectAsset, Topic } from "@/components/project-editor"
import { RULE_OPERATORS, type RuleOperator } from "@/lib/comparison-operators"
import { DURATION_PATTERNS, asNumber, evaluate, isNo, isYes, sourceShortName, type LiveValue, type Result, type Rule, type ValueFormat } from "@/lib/live-value"
import { referenceEntries, topicExample } from "@/lib/placeholder-completion"
import { cn } from "@/lib/utils"
import { FIELD, FieldBox, Ornament, svgMarkup } from "./fields"
import { CHIP_CLASS, CHIP_NAME_CLASS, CHIP_READS_CLASS, chipReads, type ChipLabel } from "./fields/live-text-field"

export interface LiveValueEditorProps {
  liveValue: LiveValue
  /** The project's combined topics, offered under Reads. */
  combinedTopics?: readonly { name: string }[]
  /** Where it stands among the text's chips, from 1. */
  position: number
  count: number
  topics: Topic[]
  onChange: (liveValue: LiveValue) => void
  onPrevious?: () => void
  onNext?: () => void
  /** Closed with ✕ or Esc; Esc goes back into the text. */
  onClose: (backToText: boolean) => void
  /** What a result is: text (a chip) or an icon (a live icon). */
  resultKind?: "text" | "icon"
  projectAssets?: ProjectAsset[]
  /** An icon result's slot was clicked: a rule's index, Otherwise or No value yet. */
  onPickIcon?: (target: IconTarget) => void
  /** Instead of the chip in the head; a live icon has no chip. */
  title?: string
  /** The chip this edits, shown in the head exactly as in the text. */
  chip?: ChipLabel
  /**
   * The chip in the field, for the arrow from the head up to it: found by
   * this selector when the editor lays out.
   */
  chipSelector?: string
  /** Whether ✕ is shown; a live icon's editor stays while it is live. */
  closable?: boolean
  /** Without the screen's name: a screen's own icon cannot read it. */
  noScreen?: boolean
}

export type IconTarget = number | "otherwise" | "noValueYet"

const OPERATOR_LABELS: Record<RuleOperator, string> = {
  "==": "==",
  "!=": "!=",
  "<": "<",
  "<=": "<=",
  ">": ">",
  ">=": ">=",
  yes: "is yes",
  no: "is no",
}

/** The formats offered, as one list: a select's value for each. */
const FORMATS: { value: string; label: string; format: ValueFormat | undefined }[] = [
  { value: "asIs", label: "As it arrives", format: undefined },
  ...[0, 1, 2, 3].map((d) => ({ value: `n${d}`, label: `Number, ${d} decimal${d === 1 ? "" : "s"}`, format: { kind: "number", decimals: d, grouped: false } as ValueFormat })),
  ...[0, 2].map((d) => ({ value: `g${d}`, label: `Number, ${d} decimals, grouped`, format: { kind: "number", decimals: d, grouped: true } as ValueFormat })),
  ...DURATION_PATTERNS.map((p) => ({ value: `d${p}`, label: `Duration ${p}`, format: { kind: "duration", pattern: p } as ValueFormat })),
]

function formatValue(format: ValueFormat | undefined): string {
  if (!format || format.kind === "asIs") return "asIs"
  if (format.kind === "duration") return `d${format.pattern}`
  return `${format.grouped ? "g" : "n"}${format.decimals}`
}

const VALUE_TOKEN = "{value}"

/** A text result as typed: its parts, `{value}` where the value goes. */
function resultText(result: Result | undefined): string {
  if (!result || result.kind !== "text") return ""
  return result.parts.map((part) => (typeof part === "string" ? part : VALUE_TOKEN)).join("")
}

function textResult(typed: string): Result {
  const parts: Result & { kind: "text" } = { kind: "text", parts: [] }
  const pieces = typed.split(VALUE_TOKEN)
  pieces.forEach((piece, i) => {
    if (i > 0) parts.parts.push({ value: true })
    if (piece) parts.parts.push(piece)
  })
  return parts
}

/** Whether a topic's examples read as yes and no, so «is yes» / «is no» are proposed. */
function looksLikeYesNo(examples: string[] | undefined): boolean {
  const words = (examples ?? []).filter((e) => e.trim() !== "")
  return words.length > 0 && words.every((e) => (isYes(e) || isNo(e)) && Number.isNaN(Number(e.trim())))
}

const INPUT = cn(FIELD, "h-8")

/** An icon result's slot: the icon picked, or «None», and a click to pick. */
function IconSlot({ label, result, projectAssets, onPick }: { label: string; result: Result | undefined; projectAssets: ProjectAsset[]; onPick: () => void }) {
  const asset = result?.kind === "icon" ? projectAssets.find((a) => a.id === result.icon) : undefined
  return (
    <button type="button" aria-label={label} onClick={onPick} className={cn(INPUT, "flex min-w-0 flex-1 items-center gap-2 text-left")}>
      {asset ? <span aria-hidden className="size-4 shrink-0 [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: svgMarkup(asset.data) }} /> : null}
      <span className={cn("min-w-0 truncate", !asset && "text-muted-foreground")}>{asset ? asset.name : "None"}</span>
    </button>
  )
}

/**
 * Every icon a live icon can show (mockup R1): what the export bakes, so the
 * device never needs the internet.
 */
function CanShow({ liveValue, projectAssets }: { liveValue: LiveValue; projectAssets: ProjectAsset[] }) {
  const ids = [...liveValue.rules.map((r) => r.result), liveValue.otherwise, liveValue.noValueYet].flatMap((result) =>
    result?.kind === "icon" && result.icon ? [result.icon] : [],
  )
  const unique = [...new Set(ids)]
  if (unique.length === 0) return null
  return (
    <div className="space-y-1" data-testid="live-icon-can-show">
      <span className="text-muted-foreground">This rule can show</span>
      <div className="flex flex-wrap gap-1.5">
        {unique.map((id) => {
          const asset = projectAssets.find((a) => a.id === id)
          return asset ? (
            <span
              key={id}
              title={asset.name}
              className="size-7 rounded border bg-muted/40 p-1 [&>svg]:size-full"
              dangerouslySetInnerHTML={{ __html: svgMarkup(asset.data) }}
            />
          ) : null
        })}
      </div>
    </div>
  )
}

export function LiveValueEditor({
  liveValue,
  combinedTopics = [],
  position,
  count,
  topics,
  onChange,
  onPrevious,
  onNext,
  onClose,
  resultKind = "text",
  projectAssets = [],
  onPickIcon,
  title,
  chip,
  chipSelector,
  closable = true,
  noScreen = false,
}: LiveValueEditorProps) {
  // The arrow from the editor up to its chip, at the chip's middle.
  const rootRef = useRef<HTMLDivElement>(null)
  const [arrowX, setArrowX] = useState<number | null>(null)
  useLayoutEffect(() => {
    const place = () => {
      const target = chipSelector ? document.querySelector<HTMLElement>(chipSelector) : null
      const root = rootRef.current
      if (!target || !root) return setArrowX(null)
      const a = target.getBoundingClientRect()
      const b = root.getBoundingClientRect()
      const x = a.left + a.width / 2 - b.left
      setArrowX(x >= 12 && x <= b.width - 12 ? x : null)
    }
    place()
    window.addEventListener("resize", place)
    return () => window.removeEventListener("resize", place)
  })
  const icons = resultKind === "icon"

  // The test value (Task 10): the example to start with, a slider where the
  // source is a number. While the editor is open the canvas shows it.
  const example = liveValue.source.namespace === "topic" ? topicExample(liveValue.source.path, topics) : undefined
  const sourceKey = `${liveValue.source.namespace}:${liveValue.source.path}`
  const [test, setTest] = useState<{ value: string; none: boolean }>({ value: example ?? "", none: false })
  useEffect(() => setTest({ value: example ?? "", none: false }), [sourceKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setLiveValueTest({ source: liveValue.source, value: test.none ? undefined : test.value })
  }, [sourceKey, test]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setLiveValueTest(null), [])
  const applies = evaluate(liveValue, test.none ? undefined : test.value).applies
  const marked = (branch: number | "otherwise" | "noValueYet") => (branch === applies ? "rounded-md bg-blue-50 ring-1 ring-blue-400 dark:bg-blue-950" : "")
  // The slider spans the example and every number a rule compares with.
  const numbers = [asNumber(example ?? ""), ...liveValue.rules.map((r) => asNumber(r.operand ?? ""))].filter((n): n is number => n !== undefined)
  const sliding = asNumber(example ?? "") !== undefined
  const low = numbers.length ? Math.floor(Math.min(...numbers)) - 5 : 0
  const high = numbers.length ? Math.ceil(Math.max(...numbers)) + 5 : 100
  const step = numbers.some((n) => !Number.isInteger(n)) ? 0.1 : 0.5
  const reference = `${liveValue.source.namespace}:${liveValue.source.path}`
  // What the device supplies itself is offered too; choosing it adds it.
  const addTopic = useContext(TopicAdderContext)
  const deviceTopics = useContext(DeviceTopicsContext)
  const entries = referenceEntries("", addTopic ? withOfferedTopics(topics, deviceTopics) : topics, combinedTopics).filter((e) => !noScreen || e.section !== "screen")
  const known = entries.some((e) => e.reference === reference)
  const topic = liveValue.source.namespace === "topic" ? topics.find((t) => t.topic === liveValue.source.path.split("#")[0]) : undefined
  const update = (patch: Partial<LiveValue>) => onChange({ ...liveValue, ...patch })
  const updateRule = (index: number, patch: Partial<Rule>) =>
    update({ rules: liveValue.rules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)) })

  // Otherwise left as it is reads the value; shown so, and cleared it is an
  // empty result (decision 7) - so it is stored only when it says something
  // else than the value.
  const otherwiseText = liveValue.otherwise ? resultText(liveValue.otherwise) : VALUE_TOKEN

  return (
    <div
      role="group"
      aria-label="Live value"
      data-testid="live-value-editor"
      ref={rootRef}
      className="relative mt-3 rounded-lg border bg-background shadow-sm"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          onClose(true)
        }
      }}
    >
      {arrowX !== null ? (
        <span
          aria-hidden
          data-testid="live-value-arrow"
          className="absolute -top-[7px] size-3 rotate-45 border-l border-t bg-background"
          style={{ left: arrowX - 6 }}
        />
      ) : null}
      <div className="flex items-center gap-1.5 border-b px-2 py-1.5">
        {title ? (
          <span className="flex-1 text-xs font-medium">{title}</span>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className={CHIP_CLASS} data-open="true" data-testid="live-value-editor-chip" title={`${chip?.name ?? ""} · ${chipReads(chip)}`}>
              <span className={CHIP_NAME_CLASS}>{chip?.name ?? sourceShortName(liveValue.source)}</span>
              <span className={CHIP_READS_CLASS}>{chipReads(chip)}</span>
            </span>
            {count > 1 ? <span className="shrink-0 text-[11px] text-muted-foreground">{`${position} of ${count}`}</span> : null}
          </span>
        )}
        {title ? null : (
          <>
            <button type="button" aria-label="Previous value" disabled={!onPrevious} onClick={onPrevious} className="rounded p-1 hover:bg-muted disabled:opacity-30">
              <ChevronLeft className="size-3.5" />
            </button>
            <button type="button" aria-label="Next value" disabled={!onNext} onClick={onNext} className="rounded p-1 hover:bg-muted disabled:opacity-30">
              <ChevronRight className="size-3.5" />
            </button>
          </>
        )}
        {closable ? (
          <button type="button" aria-label="Close" onClick={() => onClose(false)} className="rounded p-1 hover:bg-muted">
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>

      <div className="space-y-2 p-2 text-xs">
        <label className="flex flex-col gap-1">
          <span className="text-muted-foreground">Reads</span>
          <FieldBox>
            <select
              aria-label="Reads"
              className={cn(INPUT, "cursor-pointer appearance-none pr-6 font-mono text-[12px]")}
              value={reference}
              onChange={(e) => {
                const value = e.target.value
                const colon = value.indexOf(":")
                const path = value.slice(colon + 1)
                const fromDevice = value.startsWith("topic:") && !topics.some((t) => t.topic === path) ? deviceTopicNamed(path, deviceTopics) : undefined
                if (fromDevice) addTopic?.(fromDevice)
                update({ source: { namespace: value.slice(0, colon) as LiveValue["source"]["namespace"], path: value.slice(colon + 1) } })
              }}
            >
              {!known ? <option value={reference}>{reference}</option> : null}
              {entries.map((entry) => (
                <option key={entry.reference} value={entry.reference}>
                  {entry.reference.slice(entry.section.length + 1)}
                  {entry.example !== undefined && entry.example !== "" ? `  · ${entry.example}` : ""}
                </option>
              ))}
            </select>
            <Ornament className="right-1.5">
              <ChevronDown className="size-3 text-muted-foreground" strokeWidth={2.5} />
            </Ornament>
          </FieldBox>
        </label>

        {icons ? null : (
        <label className="flex flex-col gap-1">
          <span className="text-muted-foreground">Value shown as</span>
          <FieldBox>
            <select
              aria-label="Value shown as"
              className={cn(INPUT, "cursor-pointer appearance-none pr-6")}
              value={formatValue(liveValue.format)}
              onChange={(e) => {
                const format = FORMATS.find((f) => f.value === e.target.value)?.format
                const next = { ...liveValue }
                if (format) next.format = format
                else delete next.format
                onChange(next)
              }}
            >
              {FORMATS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
            <Ornament className="right-1.5">
              <ChevronDown className="size-3 text-muted-foreground" strokeWidth={2.5} />
            </Ornament>
          </FieldBox>
        </label>
        )}

        <div className="space-y-1.5" role="list" aria-label="Rules">
          {liveValue.rules.map((rule, index) => (
            <div key={index} role="listitem" className={cn("flex items-center gap-1.5", marked(index))} data-testid="live-value-rule" data-applies={applies === index}>
              <span className="w-10 shrink-0 text-muted-foreground">If value</span>
              <FieldBox className="w-[66px] shrink-0">
                <select
                  aria-label={`Rule ${index + 1} comparison`}
                  className={cn(INPUT, "cursor-pointer appearance-none pr-5")}
                  value={rule.op}
                  onChange={(e) => {
                    const op = e.target.value as RuleOperator
                    updateRule(index, op === "yes" || op === "no" ? { op, operand: undefined } : { op, operand: rule.operand ?? "" })
                  }}
                >
                  {RULE_OPERATORS.map((op) => (
                    <option key={op} value={op}>
                      {OPERATOR_LABELS[op]}
                    </option>
                  ))}
                </select>
                <Ornament className="right-1">
                  <ChevronDown className="size-3 text-muted-foreground" strokeWidth={2.5} />
                </Ornament>
              </FieldBox>
              {rule.op === "yes" || rule.op === "no" ? null : (
                <input
                  aria-label={`Rule ${index + 1} value`}
                  className={cn(INPUT, "w-16 shrink-0")}
                  value={rule.operand ?? ""}
                  onChange={(e) => updateRule(index, { operand: e.target.value })}
                />
              )}
              <span className="text-muted-foreground">→</span>
              {icons ? (
                <IconSlot label={`Rule ${index + 1} shows`} result={rule.result} projectAssets={projectAssets} onPick={() => onPickIcon?.(index)} />
              ) : (
                <input
                  aria-label={`Rule ${index + 1} shows`}
                  className={cn(INPUT, "min-w-0 flex-1")}
                  placeholder="empty"
                  value={resultText(rule.result)}
                  onChange={(e) => updateRule(index, { result: textResult(e.target.value) })}
                />
              )}
              <button
                type="button"
                aria-label={`Remove rule ${index + 1}`}
                className="rounded p-1 text-muted-foreground hover:bg-muted"
                onClick={() => update({ rules: liveValue.rules.filter((_, i) => i !== index) })}
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            className="rounded border border-dashed px-2 py-1 hover:bg-muted"
            onClick={() =>
              update({ rules: [...liveValue.rules, { op: "==", operand: "", result: icons ? { kind: "icon", icon: "" } : textResult("") }] })
            }
          >
            + Add rule
          </button>
          {liveValue.rules.length === 0 && looksLikeYesNo(topic?.examples) ? (
            <button
              type="button"
              className="rounded border border-dashed px-2 py-1 hover:bg-muted"
              onClick={() =>
                update({
                  rules: icons
                    ? [
                        { op: "yes", result: { kind: "icon", icon: "" } },
                        { op: "no", result: { kind: "icon", icon: "" } },
                      ]
                    : [
                        { op: "yes", result: textResult("yes") },
                        { op: "no", result: textResult("no") },
                      ],
                })
              }
            >
              + is yes / is no
            </button>
          ) : null}
        </div>

        {icons ? (
          <>
            <div className={cn("flex items-center gap-1.5", marked("otherwise"))} data-applies={applies === "otherwise"}>
              <span className="w-24 shrink-0 text-muted-foreground">Otherwise</span>
              <IconSlot label="Otherwise" result={liveValue.otherwise} projectAssets={projectAssets} onPick={() => onPickIcon?.("otherwise")} />
            </div>
            <div className={cn("flex items-center gap-1.5", marked("noValueYet"))} data-applies={applies === "noValueYet"}>
              <span className="w-24 shrink-0 text-muted-foreground">No value yet</span>
              <IconSlot label="No value yet" result={liveValue.noValueYet} projectAssets={projectAssets} onPick={() => onPickIcon?.("noValueYet")} />
            </div>
            <CanShow liveValue={liveValue} projectAssets={projectAssets} />
          </>
        ) : (
          <>
        <label className={cn("flex items-center gap-1.5", marked("otherwise"))} data-applies={applies === "otherwise"}>
          <span className="w-24 shrink-0 text-muted-foreground">Otherwise</span>
          <input
            aria-label="Otherwise"
            className={cn(INPUT, "min-w-0 flex-1")}
            placeholder="empty"
            value={otherwiseText}
            onChange={(e) => {
              const next = { ...liveValue }
              if (e.target.value === VALUE_TOKEN) delete next.otherwise
              else next.otherwise = textResult(e.target.value)
              onChange(next)
            }}
          />
        </label>
        <label className={cn("flex items-center gap-1.5", marked("noValueYet"))} data-applies={applies === "noValueYet"}>
          <span className="w-24 shrink-0 text-muted-foreground">No value yet</span>
          <input
            aria-label="No value yet"
            className={cn(INPUT, "min-w-0 flex-1")}
            placeholder="empty"
            value={resultText(liveValue.noValueYet)}
            onChange={(e) => {
              const next = { ...liveValue }
              if (e.target.value === "") delete next.noValueYet
              else next.noValueYet = textResult(e.target.value)
              onChange(next)
            }}
          />
        </label>
          </>
        )}
        <div className="space-y-1.5 border-t pt-2" data-testid="live-value-test">
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Test value</span>
            <input
              aria-label="Test value"
              className={cn(INPUT, "w-24")}
              value={test.value}
              disabled={test.none}
              onChange={(e) => setTest({ value: e.target.value, none: false })}
            />
          </div>
          {sliding ? (
            <input
              type="range"
              aria-label="Test value slider"
              className="w-full"
              min={low}
              max={high}
              step={step}
              value={asNumber(test.value) ?? low}
              disabled={test.none}
              onChange={(e) => setTest({ value: e.target.value, none: false })}
            />
          ) : null}
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={test.none} onChange={(e) => setTest({ ...test, none: e.target.checked })} />
            <span>No value has arrived yet</span>
          </label>
        </div>
        <p className="text-[11px] text-muted-foreground">
          {icons
            ? "Rules are read top to bottom; the first that applies wins."
            : `Rules are read top to bottom; the first that applies wins. ${VALUE_TOKEN} writes the value in its format. ${sourceShortName(liveValue.source)} reads ${reference.replace(/^topic:/, "")}.`}
        </p>
      </div>
    </div>
  )
}
