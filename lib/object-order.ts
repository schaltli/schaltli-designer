/**
 * Utilities for managing screen object drawing order
 * 
 * Objects are kept in a specific order in the array to ensure consistent rendering:
 * 1. Boxes
 * 2. Lines
 * 3. Icons
 * 4. Labels
 * 5. MQTT Icon Fields
 * 6. MQTT Data Fields
 * 7. Level Indicators
 * 8. Software Buttons
 */

import type { ScreenObject } from "@/components/project-editor"
import { withScreenFields, type ScreenFields } from "@/lib/screen-fields"

/**
 * Get the sort order priority for an object type
 * Lower numbers are drawn first (appear behind)
 */
export function getObjectTypeSortOrder(type: ScreenObject["type"]): number {
  const orderMap: Record<ScreenObject["type"], number> = {
    box: 1,
    line: 2,
    "live-line": 2,
    icon: 3,
    text: 4,
    bar: 7,
    // Same rank as the bar it is the round counterpart of: both are value
    // readouts that belong above the screen's furniture and below anything
    // you press. The slider and the dial are the same shapes with a finger
    // on them, so they sit where the bar and the gauge sit.
    gauge: 7,
    slider: 7,
    dial: 7,
    clock: 7,
    button: 8,
    switch: 8,
    "button-group": 8,
    "toggle-button": 8,
    "text-field": 8,
    "time-field": 8,
    // Only affects where a newly-inserted top-level switcher lands relative
    // to other top-level objects (insertObjectInOrder) - a switcher
    // typically wraps controls added after the screen's basic furniture is
    // laid out, hence placed near the end, same reasoning as the button.
    // "panel" never appears at top level in practice (only as a switcher's
    // child), so its rank is a formality.
    switcher: 9,
    panel: 10,
    // Over everything: it covers what lies under it (decision 10).
    navigator: 11,
    // A readout, as a bar or a gauge.
    "energy-diagram": 6,
    chart: 6,
    camera: 6,
    // A group (lib/object-groups.ts) is drawn by zIndex like everything
    // else; this rank only says where a new one lands in the list, which
    // for something holding controls is where the controls go.
    group: 9,
    // Layout containers (lib/layout.ts): like a group, they hold what the
    // screen shows and show nothing of their own.
    free: 9,
    table: 9,
  }
  
  return orderMap[type] ?? 999 // Unknown types go to the end
}

/**
 * Sort objects array by drawing order
 * Returns a new sorted array
 */
export function sortObjectsByDrawingOrder(objects: ScreenObject[]): ScreenObject[] {
  return [...objects].sort((a, b) => {
    const orderA = getObjectTypeSortOrder(a.type)
    const orderB = getObjectTypeSortOrder(b.type)
    
    // Primary sort by type order
    if (orderA !== orderB) {
      return orderA - orderB
    }
    
    // Secondary sort by ID to maintain stable order within same type
    return a.id.localeCompare(b.id)
  })
}

/**
 * Sort a tab-control/panel's children by zIndex ascending (id as a stable
 * tiebreak). Deliberately NOT the same mechanism as
 * sortObjectsByDrawingOrder() above (type-category order) - that function
 * governs pre-existing top-level screen.objects ordering, an established
 * invariant (the interactive canvas trusts array order and never re-sorts
 * it; see the comment in canvas.tsx's draw loop) that this feature doesn't
 * touch. Children arrays are new with no such invariant to preserve, so
 * they use zIndex directly - the same field the firmware's ScreenRenderer
 * already sorts objects by (see the std::sort calls in renderScreen()/
 * renderObjectsPartial()), keeping this one new subtree's ordering
 * consistent between the designer and the device from the start.
 *
 * A navigator comes last, whatever its zIndex: the devices draw it over the
 * screen (ColorScreenRenderer::renderNavigatorOver), so an object reaching
 * into its strip lies under it (user, 2026-10-18).
 */
export function sortChildrenByZIndex(children: ScreenObject[]): ScreenObject[] {
  const top = (o: ScreenObject) => (o.type === "navigator" ? 1 : 0)
  return [...children].sort((a, b) => top(a) - top(b) || a.zIndex - b.zIndex || a.id.localeCompare(b.id))
}

/**
 * Combine a master screen's objects with a normal screen's own objects for
 * rendering (see project-editor.tsx's ProjectScreen.masterScreenId). The
 * result is for drawing only - callers must keep hit-testing/selection
 * running against the screen's own `objects` array, not this merged list,
 * so master content stays visible-but-not-editable from a normal screen.
 * Whichever list an object came from doesn't get special zIndex-tie
 * priority: sortChildrenByZIndex()/renderScreenObjects() break ties by
 * object id like everywhere else, so give a shared element (e.g. a nav
 * menu) a deliberately high zIndex rather than relying on tie order.
 *
 * Given the screen they are drawn on, its name and icon are written in where
 * an object asks for them (lib/screen-fields.ts) - a master's header shows
 * each screen's own.
 */
export function mergeMasterAndScreenObjects(masterObjects: ScreenObject[], screenObjects: ScreenObject[], screen?: ScreenFields): ScreenObject[] {
  const merged = [...masterObjects, ...screenObjects]
  return screen ? withScreenFields(merged, screen) : merged
}

/**
 * Insert an object into an array maintaining drawing order
 * Returns a new array with the object inserted at the correct position
 */
export function insertObjectInOrder(objects: ScreenObject[], newObject: ScreenObject): ScreenObject[] {
  const newOrder = getObjectTypeSortOrder(newObject.type)
  
  // Find the insertion index
  let insertIndex = objects.length
  for (let i = 0; i < objects.length; i++) {
    const currentOrder = getObjectTypeSortOrder(objects[i].type)
    if (currentOrder > newOrder) {
      insertIndex = i
      break
    }
  }
  
  // Insert at the found position
  const newArray = [...objects]
  newArray.splice(insertIndex, 0, newObject)
  return newArray
}

