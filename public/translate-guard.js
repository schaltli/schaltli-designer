// Keeps the designer alive when a browser translates it anyway.
//
// A translator (Chrome's own, extensions) swaps the page's text nodes for
// <font> elements of its own, behind React's back. React still holds the old
// nodes, and the next time it removes one or inserts next to one the DOM
// throws «The node to be removed is not a child of this node» and the whole
// designer falls over - at the first object dropped on a screen (forum
// 2026-12-09). React's own issue: facebook/react#11538.
//
// Here removeChild and insertBefore let such a call pass instead of throwing:
// a node no longer under that parent is left alone, an insert before a node
// that has gone appends. What a translator replaced stays as it translated
// it - React updates the old, detached text - which is why the page also asks
// not to be translated at all (translate="no" in app/layout.tsx).
//
// A plain script loaded in <head> before React: it has to be in place before
// the first render. e2e/page-translation.spec.ts.
;(function () {
  if (typeof Node !== "function" || !Node.prototype || Node.prototype.__schaltliTranslateGuard) return
  Node.prototype.__schaltliTranslateGuard = true
  var warned = false
  function warn(what) {
    if (warned || !window.console) return
    warned = true
    console.warn("[translate-guard] " + what + " on a node the page no longer holds - is the page being translated?")
  }
  var removeChild = Node.prototype.removeChild
  Node.prototype.removeChild = function (child) {
    if (child && child.parentNode !== this) {
      warn("removeChild")
      return child
    }
    return removeChild.apply(this, arguments)
  }
  var insertBefore = Node.prototype.insertBefore
  Node.prototype.insertBefore = function (node, reference) {
    if (reference && reference.parentNode !== this) {
      warn("insertBefore")
      return insertBefore.call(this, node, null)
    }
    return insertBefore.apply(this, arguments)
  }
})()
