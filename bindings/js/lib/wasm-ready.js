// The WebAssembly module once instantiated (`lib/wasm.js` in browsers and
// Node, `lib/wasm.deno.js` in Deno): its classes as the native layer, with
// the JavaScript half registered.

import { install } from './install.js'

/** The idiomatic API's internal functions and classes, the same as the Node addon's. */
const INTERNAL = [
  'NativeCaseFile',
  'NativeCaseRun',
  'NativeComparison',
  'NativeGrid',
  'NativeRule',
  'NativeTable',
  'NativeTree',
  'NodeList',
  'RuleList',
  'actionErrorData',
  'auditRuleset',
  'auditTable',
  'bundleCaseDigestMatches',
  'bundleData',
  'bundleOfRuleset',
  'bundleOfTable',
  'bundleRuleset',
  'bundleTable',
  'canonicalCondition',
  'canonicalRule',
  'caseFileOf',
  'caseFileRead',
  'caseFileRefDigestMatches',
  'casesData',
  'casesNew',
  'checkCaseFileRef',
  'compareNew',
  'decisionData',
  'digestCondition',
  'digestRule',
  'documentCondition',
  'documentRule',
  'documentTable',
  'explanationData',
  'fileSizeCheck',
  'gridNew',
  'maxValuesErrorData',
  'nodeArith',
  'nodeBetween',
  'nodeChildren',
  'nodeCompare',
  'nodeConnective',
  'nodeConstant',
  'nodeDetails',
  'nodeField',
  'nodeIsIn',
  'nodeMatches',
  'nodeRound',
  'nodeSameAs',
  'nodeStringTest',
  'nodeTree',
  'nodeUnary',
  'ruleDetails',
  'ruleNew',
  'ruleNodes',
  'ruleParts',
  'ruleSetNew',
  'ruleSetRules',
  'ruleText',
  'ruleTree',
  'runBundle',
  'runRuleset',
  'runTable',
  'stringifiable',
  'summaryWith',
  'writeCondition',
  'writeRule',
]

/**
 * wasm-bindgen's `free()` releases an object's Rust side, after which any use
 * fails with "null pointer passed to rust". Here a second `free()` (or
 * `[Symbol.dispose]()`) does nothing, and using a freed object is a clear
 * `TypeError`.
 */
function guardFreed(Class) {
  const prototype = Class.prototype
  const freed = () => new TypeError(`this ${Class.name} was released with free() or [Symbol.dispose](); it cannot be used`)
  for (const name of Object.getOwnPropertyNames(prototype)) {
    if (name === 'constructor' || name === '__destroy_into_raw') continue
    const descriptor = Object.getOwnPropertyDescriptor(prototype, name)
    if (name === 'free') {
      const free = descriptor.value
      descriptor.value = function () {
        if (this.__wbg_ptr) free.call(this)
      }
    } else if (typeof descriptor.value === 'function') {
      const method = descriptor.value
      descriptor.value = {
        [name](...args) {
          if (!this.__wbg_ptr) throw freed()
          return method.apply(this, args)
        },
      }[name]
    } else if (descriptor.get) {
      const get = descriptor.get
      descriptor.get = {
        [name]() {
          if (!this.__wbg_ptr) throw freed()
          return get.call(this)
        },
      }[name]
    }
    Object.defineProperty(prototype, name, descriptor)
  }
  if (typeof Symbol.dispose === 'symbol') {
    Object.defineProperty(prototype, Symbol.dispose, { value: prototype.free, writable: true, configurable: true })
  }
}

export { INTERNAL }

// The native layer of each instantiated glue module: made once, whichever
// entry point asks first (`cleanrules` or `cleanrules/wasm`).
const layers = new WeakMap()

/** The native layer of the instantiated module `glue`, ready to use (made once). */
export function ready(glue) {
  let found = layers.get(glue)
  if (found === undefined) {
    found = layer(glue)
    layers.set(glue, found)
  }
  return found
}

function layer(glue) {
  const native = {
    Document: glue.Document,
    RuleSet: glue.RuleSet,
    Decision: glue.Decision,
    Node: glue.Node,
    FORMAT_VERSION: glue.formatVersion(),
    version: glue.version,
    decimalProblem: glue.decimalProblem,
    setHooks: glue.setHooks,
  }
  // The idiomatic API's internal functions and classes (`src/wasm/build.rs`,
  // `src/wasm/documents.rs` and `src/wasm/cases.rs`).
  for (const name of INTERNAL) {
    native[name] = glue[name]
  }
  const classes = [
    'Document',
    'RuleSet',
    'Decision',
    'Node',
    'NodeList',
    'RuleList',
    'NativeRule',
    'NativeTable',
    'NativeGrid',
    'NativeTree',
    'NativeCaseFile',
    'NativeCaseRun',
    'NativeComparison',
  ]
  for (const Class of classes.map((name) => native[name])) {
    guardFreed(Class)
  }
  // wasm-bindgen takes an engine object only by reference, with its own
  // message: the argument is checked here, with the engine's message (the
  // Node addon checks it in Rust).
  const fromDocument = native.RuleSet.fromDocument
  native.RuleSet.fromDocument = {
    fromDocument(document) {
      if (!(document instanceof native.Document)) throw glue.notADocument(document)
      // A released document throws its TypeError here.
      void document.kind
      return fromDocument.call(this, document)
    },
  }.fromDocument
  const makeBundle = native.Document.makeBundle
  native.Document.makeBundle = {
    makeBundle(rules, ...rest) {
      if (!(rules instanceof native.Document)) throw glue.notADocument(rules)
      void rules.kind
      return makeBundle.call(this, rules, ...rest)
    },
  }.makeBundle
  // A case file document given to `Document.test` crosses as the JSON text
  // the core writes of it, under a member of its own, which the module reads
  // again under limits that hold it (it takes engine objects only by
  // reference); anything else in `cases` reaches the module as it is, which
  // refuses it as the addon does.
  const test = Object.getOwnPropertyDescriptor(native.Document.prototype, 'test').value
  Object.defineProperty(native.Document.prototype, 'test', {
    value: {
      test(files, options) {
        if (!Array.isArray(files)) return test.call(this, files, options)
        const given = files.map((file) => {
          if (file === null || typeof file !== 'object' || !(file.cases instanceof native.Document)) return file
          return { path: file.path, content: file.content, __cleanrulesCasesText: file.cases.write('json') }
        })
        return test.call(this, given, options)
      },
    }.test,
    writable: true,
    configurable: true,
  })
  const compareBundle = Object.getOwnPropertyDescriptor(native.Document.prototype, 'compareBundle').value
  Object.defineProperty(native.Document.prototype, 'compareBundle', {
    value: {
      compareBundle(other) {
        if (!(other instanceof native.Document)) throw glue.notADocument(other)
        void other.kind
        return compareBundle.call(this, other)
      },
    }.compareBundle,
    writable: true,
    configurable: true,
  })
  // Node's (or Deno's) type checks where the runtime has them, without
  // importing anything.
  const builtin = globalThis.process?.getBuiltinModule
  install(native, typeof builtin === 'function' ? builtin('node:util').types : null)
  return native
}
