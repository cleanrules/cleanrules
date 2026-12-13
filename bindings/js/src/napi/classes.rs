//! The native classes of the napi-rs build: documents, rule sets, decisions
//! and nodes, over the common code. Their TypeScript declarations
//! (`binding.d.ts`) are the package's for both builds (`native.d.ts`).

use cleanrules::Segment;
use napi::bindgen_prelude::{
    Array, ClassInstance, FnArgs, FromNapiValue, JavaScriptClassExt, JsValue, This, Uint8Array,
    Unknown,
};
use napi::{Env, Result, ValueType};
use napi_derive::napi;

use super::hooks::type_error;
use super::hooks::{hook, throw};
use super::{
    OrFail, fail, raw, raw_audit_options, raw_case_files, raw_cases, raw_limits, raw_list,
    raw_options, raw_ruleset_digest, raw_test_options,
};
use crate::common::core::{
    ActionFailure, DecisionCore, DocumentCore, NodeCore, PathSegment, RulesCore, TreeKind,
    action_error, cause_index, max_values_error, not_a_batch, path_segments, undefined_row,
};
use crate::common::wire::{Read, decode};
use crate::common::{Problem, Raw, UNDEFINED_INPUT, limits, strings, text, tree_options};
use crate::common::{audit, bundles};

// --- Types for the declarations -------------------------------------------
//
// The values are read from JavaScript by the common code (`common::args`);
// these items only declare their TypeScript types.

/// Limits for reading documents and inputs; each one left out keeps the core's
/// default. `maxSize` sets the largest text of every format (JSON, YAML, the
/// rule syntax and CSV); `maxYamlSize` and `maxTextSize` then lower or raise
/// YAML's and the rule syntax's.
#[napi(object, object_from_js = false, object_to_js = false)]
pub struct Limits {
    /// The largest document, in bytes of UTF-8.
    pub max_size: Option<f64>,
    /// The deepest nesting of arrays and objects.
    pub max_nesting: Option<f64>,
    /// The deepest condition or payload value, in nodes.
    pub max_depth: Option<f64>,
    /// The most cells and nodes a decision table may build.
    pub max_table_size: Option<f64>,
    /// The largest YAML text, in bytes.
    pub max_yaml_size: Option<f64>,
    /// The largest text in the rule syntax or CSV, in bytes.
    pub max_text_size: Option<f64>,
    /// The most values read from the native data of one input (1,000,000 by
    /// default; `spec/data-model.md`, *Reading native data*, *Limits*).
    pub max_values: Option<f64>,
    /// The most segments a field path may have, in every format (256 by
    /// default); `F` and `field` check the default.
    pub max_path_segments: Option<f64>,
}

/// How a text is read: its format (JSON when left out) and limits.
#[napi(object, object_from_js = false, object_to_js = false)]
pub struct ReadOptions {
    /// The format: `"json"` (the default), `"yaml"`, `"text"` or `"csv"`.
    #[napi(ts_type = "Format")]
    pub format: Option<String>,
    /// The limits; each one left out keeps the core's default.
    pub limits: Option<Limits>,
}

/// How one condition node is evaluated (`spec/ast.md`, *Evaluating one
/// node*).
#[napi(object, object_from_js = false, object_to_js = false)]
pub struct TreeOptions {
    /// The logic: only `"boolean"`, the default, for now.
    pub logic: Option<String>,
    /// Whether evaluation is strict; `false` by default.
    pub strict: Option<bool>,
    /// The limits: `maxValues` for native data, the others for an input given
    /// as JSON.
    pub limits: Option<Limits>,
}

/// How one value node is evaluated.
#[napi(object, object_from_js = false, object_to_js = false)]
pub struct ValueTreeOptions {
    /// Whether evaluation is strict; `false` by default.
    pub strict: Option<bool>,
    /// The limits: `maxValues` for native data, the others for an input given
    /// as JSON.
    pub limits: Option<Limits>,
}

/// The name of a format.
#[napi(string_enum)]
pub enum Format {
    /// JSON.
    #[napi(value = "json")]
    Json,
    /// YAML.
    #[napi(value = "yaml")]
    Yaml,
    /// The rule syntax.
    #[napi(value = "text")]
    Text,
    /// CSV, for decision tables.
    #[napi(value = "csv")]
    Csv,
}

/// The name of a hit policy (`spec/rules.md`).
#[napi(string_enum)]
pub enum HitPolicy {
    /// `first`.
    #[napi(value = "first")]
    First,
    /// `priority`.
    #[napi(value = "priority")]
    Priority,
    /// `unique`.
    #[napi(value = "unique")]
    Unique,
    /// `any`.
    #[napi(value = "any")]
    Any,
    /// `rule_order`.
    #[napi(value = "rule_order")]
    RuleOrder,
    /// `collect`.
    #[napi(value = "collect")]
    Collect,
}

/// The name of an aggregate of `collect`.
#[napi(string_enum)]
pub enum Aggregate {
    /// `sum`.
    #[napi(value = "sum")]
    Sum,
    /// `min`.
    #[napi(value = "min")]
    Min,
    /// `max`.
    #[napi(value = "max")]
    Max,
    /// `count`.
    #[napi(value = "count")]
    Count,
}

/// What a document holds.
#[napi(string_enum)]
pub enum DocumentKind {
    /// A condition.
    #[napi(value = "condition")]
    Condition,
    /// A rule.
    #[napi(value = "rule")]
    Rule,
    /// A rule set.
    #[napi(value = "ruleset")]
    Ruleset,
    /// A decision table.
    #[napi(value = "decision_table")]
    DecisionTable,
    /// A bundle (`spec/bundles.md`).
    #[napi(value = "bundle")]
    Bundle,
    /// A case file: test cases (`spec/tests.md`), read, written and hashed as
    /// a document; the idiomatic API does not load it yet.
    #[napi(value = "cases")]
    Cases,
}

/// A file of test cases given to `Document.makeBundle`: its path, relative to
/// the bundle's directory, and its content, whose SHA-256 digest the bundle
/// records (a string as its UTF-8 bytes).
#[napi(object, object_from_js = false, object_to_js = false)]
pub struct BundleCaseInput {
    /// The path, such as `"cases/basic.json"`: lowercase ASCII letters,
    /// digits, `.`, `_` and `-`, in segments separated by `/`, none `.` or
    /// `..` and none ending with `.`, at most 1024 characters.
    pub path: String,
    /// The file's content.
    #[napi(ts_type = "string | Uint8Array")]
    pub content: String,
}

/// A case file given to `Document.test` (`spec/tests.md`, *Running cases*):
/// its path, and its bytes or the case file document already read.
#[napi(object, object_from_js = false, object_to_js = false)]
pub struct CaseFileInput {
    /// The file's path, with `/` between segments: it names its cases in the
    /// results, and a path that ends in `.yaml` or `.yml` is read as YAML.
    /// For a bundle, the path the bundle gives it.
    #[napi(ts_type = "string | null")]
    pub path: Option<String>,
    /// The file's bytes (a string, as UTF-8), whose digest the test run
    /// records; not with `cases`.
    #[napi(ts_type = "string | Uint8Array")]
    pub content: Option<String>,
    /// A case file document already read, run as it is; not with `content`,
    /// and not for a bundle, whose files are checked against their digests.
    #[napi(ts_type = "Document")]
    pub cases: Option<String>,
}

/// The options of `Document.test` (`spec/tests.md`): how the test run is
/// written, its limits, whether it carries the rule set digest and its
/// statistics, and a cancel callback.
#[napi(object, object_from_js = false, object_to_js = false)]
pub struct TestWriteOptions {
    /// The format: `"text"` (the default), `"json"` or `"yaml"`.
    #[napi(ts_type = "Format")]
    pub format: Option<String>,
    /// The limits: `maxResults`, the most results given; `maxSteps`, the most
    /// steps, one per rule for each case (both unbounded by default); and
    /// `maxExplained`, the most failures explained (5).
    #[napi(
        ts_type = "{ maxResults?: number | null; maxSteps?: number | null; maxExplained?: number | null } | null"
    )]
    pub limits: Option<String>,
    /// Carry the rule set digest of the rules tested in the test run.
    pub ruleset_digest: Option<bool>,
    /// Gather the run's statistics and coverage (`spec/tests.md`,
    /// *Statistics*), the `statistics` member of the test run.
    pub statistics: Option<bool>,
    /// Asked before each case, never while one is evaluated: returning
    /// `true` stops the run, which is then partial. It returns a boolean;
    /// what it throws is thrown, the run stopped.
    #[napi(ts_type = "(() => boolean) | null")]
    pub cancel: Option<String>,
}

/// The options of an audit (`spec/audit.md`) in the native layer: how its
/// report is written, its limits, and whether it carries the rule set digest.
#[napi(object, object_from_js = false, object_to_js = false)]
pub struct AuditWriteOptions {
    /// The format: `"text"` (the default), `"json"` or `"yaml"`.
    #[napi(ts_type = "Format")]
    pub format: Option<String>,
    /// The limits: `maxTerms`, the most boxes in the true or false
    /// description of one node (256), and `maxSteps`, the work of the whole
    /// audit in steps (1,000,000); each one left out keeps its default.
    #[napi(ts_type = "{ maxTerms?: number | null; maxSteps?: number | null } | null")]
    pub limits: Option<String>,
    /// Carry the rule set digest of what was audited in the report.
    pub ruleset_digest: Option<bool>,
}

/// How a decision is written (`Decision.write`).
#[napi(object, object_from_js = false, object_to_js = false)]
pub struct DecisionWriteOptions {
    /// Write the digest of the rule set that made the decision as its
    /// `ruleset_digest`, which `RuleSet.readDecision` verifies; `false` when
    /// left out. A decision read with one keeps it either way.
    pub ruleset_digest: Option<bool>,
}

/// A crisp truth value.
#[napi(string_enum)]
pub enum Truth {
    /// `TRUE`.
    #[napi(value = "true")]
    True,
    /// `FALSE`.
    #[napi(value = "false")]
    False,
    /// `UNKNOWN`.
    #[napi(value = "unknown")]
    Unknown,
}

/// The argument of an action (`spec/rules.md`, *Actions*): the rule, the
/// input as given, the truth of the rule's condition and its evaluated
/// payload, with the decision whose actions are running.
#[napi(object, object_from_js = false)]
pub struct ActionCall<'env> {
    /// The rule's name.
    pub rule_name: String,
    /// The rule's position in the rule set.
    pub position: u32,
    /// The input, as given to `run`.
    #[napi(ts_type = "unknown")]
    pub input: Unknown<'env>,
    /// The truth of the rule's condition.
    #[napi(ts_type = "Truth")]
    pub truth: String,
    /// The rule's evaluated payload as a JSON object (`{}` for a rule
    /// without payload).
    pub output_json: String,
    /// The decision whose actions are running: the one `run` returns.
    #[napi(ts_type = "Decision")]
    pub decision: Unknown<'env>,
}

// --- Helpers --------------------------------------------------------------

/// A JavaScript value as `unknown`, to hand to a hook.
fn unknown<'env>(value: &impl JsValue<'env>) -> Unknown<'env> {
    value.to_unknown()
}

/// The field paths `paths` as JavaScript arrays of strings and numbers.
fn paths_to_js<'env>(env: &'env Env, paths: &[Vec<Segment>]) -> Result<Array<'env>> {
    let mut array = env.create_array(0)?;
    for path in paths {
        let mut items = env.create_array(0)?;
        for segment in path_segments(path) {
            match segment {
                PathSegment::Key(key) => items.insert(key)?,
                PathSegment::Index(index) => items.insert(index)?,
            }
        }
        array.insert(items)?;
    }
    Ok(array)
}

/// One input read by the `read` hook, with the values its getters threw.
pub(crate) struct Native<'env> {
    pub(crate) read: Read,
    thrown: Option<Array<'env>>,
}

/// Read `data` along the paths of `owner` (`lib/read.js`), at most
/// `max_values` values of it; beyond them, the core's `limit_exceeded`, with
/// the `row` of a batch.
pub(crate) fn read<'env>(
    env: &'env Env,
    data: Unknown<'env>,
    owner: Unknown<'env>,
    max_values: usize,
    row: Option<usize>,
) -> Result<Native<'env>> {
    let read = hook::<FnArgs<(Unknown<'env>, Unknown<'env>, f64)>, Array<'env>>(env, "read")?;
    #[allow(clippy::cast_precision_loss)] // Limits beyond 2^53 are no limit at all.
    let result = read.call(FnArgs::from((data, owner, max_values as f64)))?;
    let encoding: Option<Option<String>> = result.get(0)?;
    let wire = match encoding {
        Some(Some(wire)) => wire,
        // No encoding: the input is beyond `max_values`.
        Some(None) => {
            let error = max_values_error(max_values, None, row);
            return Err(throw(env, &error, None, None));
        }
        None => return Err(napi::Error::from_reason("the reader returned no encoding")),
    };
    let thrown: Option<Array<'env>> = result.get(1)?;
    let read = decode(&wire, max_values).map_err(|problem| {
        fail(
            env,
            Problem::Internal(format!("the reader's encoding is wrong ({problem})")),
        )
    })?;
    Ok(Native { read, thrown })
}

/// The JavaScript error of a core error met evaluating `native`, thrown; a
/// `read_error` in strict mode gets what its getter threw as `cause`.
pub(crate) fn chained(env: &Env, error: &cleanrules::Error, native: &Native<'_>) -> napi::Error {
    let cause = cause_index(error, &native.read.errors)
        .and_then(|index| native.thrown.as_ref()?.get::<Unknown<'_>>(index).ok()?)
        .filter(|value| value.get_type().is_ok_and(|t| t != ValueType::Undefined));
    throw(env, error, cause, None)
}

pub(crate) fn is_undefined(value: &Unknown<'_>) -> Result<bool> {
    Ok(value.get_type()? == ValueType::Undefined)
}

// --- Document -------------------------------------------------------------

/// A document read from a text; immutable.
#[napi]
pub struct Document {
    pub(crate) core: DocumentCore,
}

#[napi]
impl Document {
    /// Not a constructor: use `Document.read`.
    ///
    /// # Errors
    ///
    /// Always a `TypeError`, the same as the WebAssembly build's.
    #[napi(constructor)]
    pub fn new(env: &Env) -> Result<Self> {
        Err(fail(env, crate::common::no_constructor("Document")))
    }

    /// Read a document in `options.format` (`"json"`, the default, `"yaml"`,
    /// `"text"` or `"csv"`) under `options.limits`.
    ///
    /// # Errors
    ///
    /// `FormatError`, `RuleSyntaxError`, `ExpressionError`,
    /// `RuleDefinitionError`, `RegistryError` or `UnsupportedError`, as the core
    /// reports them; a `TypeError` or `RangeError` for a bad argument.
    #[napi(
        factory,
        ts_args_type = "text: string | Uint8Array, options?: ReadOptions | null"
    )]
    pub fn read(env: &Env, text: Unknown<'_>, options: Option<Unknown<'_>>) -> Result<Self> {
        let text = crate::common::text(raw(&text)?, "the text").or_fail(env)?;
        let options = optional_options(env, options)?;
        let core = DocumentCore::read(&text, options.as_ref()).or_fail(env)?;
        Ok(Self { core })
    }

    /// What the document holds: `"condition"`, `"rule"`, `"ruleset"`,
    /// `"decision_table"`, `"bundle"` or `"cases"`.
    #[napi(getter, ts_return_type = "DocumentKind")]
    #[must_use]
    pub fn kind(&self) -> &'static str {
        self.core.kind()
    }

    /// The document as text in `format`: JSON (the default) or YAML for every
    /// document, the rule syntax for conditions, rules and rule sets, CSV for
    /// decision tables.
    ///
    /// # Errors
    ///
    /// `UnsupportedError` for a format the document has no form in.
    #[napi(ts_args_type = "format?: Format | null")]
    pub fn write(&self, env: &Env, format: Option<Unknown<'_>>) -> Result<String> {
        self.core.write(&optional(format)?).or_fail(env)
    }

    /// The document's canonical bytes (`spec/json-format.md`, *Canonical
    /// bytes*): the UTF-8 JSON text of its canonical form, every object's
    /// members sorted by key, by Unicode code point, without whitespace.
    #[napi]
    #[must_use]
    pub fn canonical_bytes(&self) -> Uint8Array {
        Uint8Array::new(self.core.canonical_bytes())
    }

    /// The document's digest (`spec/json-format.md`, *Digests*): `sha256:` and
    /// the 64 lowercase hexadecimal digits of the SHA-256 hash of its
    /// canonical bytes. It identifies one concrete canonical artifact, not
    /// what the document means: `x > 5` and `5 < x` have different digests.
    /// A decision table's is that of its own document; its rule set digest is
    /// `RuleSet.fromDocument(document).digest()`.
    #[napi]
    #[must_use]
    pub fn digest(&self) -> String {
        self.core.digest()
    }

    /// Make a bundle (`spec/bundles.md`, *Making a bundle*) of the rules that
    /// `rules` holds, a rule set or decision table document, with this
    /// engine: the identifier and revision its author gives, its case files in
    /// order, and the limits it runs with, which it records (`maxYamlSize`
    /// and `maxTextSize` are not recorded, and are a `TypeError`). The result
    /// is a bundle document; it holds actions by name, as every document does.
    ///
    /// # Errors
    ///
    /// `FormatError` for an identifier, revision or case path that does not
    /// have its form, or a path given twice; `UnsupportedError` for a limit
    /// of 0 or above 2^53 - 1 (`Number.MAX_SAFE_INTEGER`), which a bundle
    /// cannot record; a `RangeError` for a limit that is negative or not a
    /// whole number; a `TypeError` for a document of another kind, an
    /// argument of the wrong type, or `maxYamlSize` or `maxTextSize`.
    #[napi(
        factory,
        ts_args_type = "rules: Document, id: string, revision: string, cases?: BundleCaseInput[] | null, limits?: Limits | null"
    )]
    pub fn make_bundle(
        env: &Env,
        rules: Unknown<'_>,
        id: Unknown<'_>,
        revision: Unknown<'_>,
        cases: Option<Unknown<'_>>,
        limits: Option<Unknown<'_>>,
    ) -> Result<Self> {
        let Ok(document) = ClassInstance::<Document>::from_unknown(rules) else {
            return Err(fail(env, crate::common::not_a_document(&raw(&rules)?)));
        };
        let rules = bundles::rules_of(&document.core).or_fail(env)?;
        let core = make_bundle(env, rules, &id, &revision, cases, limits)?;
        Ok(Self { core })
    }

    /// Compare this bundle with `other` (`spec/bundles.md`, *Comparing
    /// bundles*): the JSON object `{"relation", "identical", "differences"}`,
    /// such as `{"relation":"same_rules_other_engine","identical":false,
    /// "differences":["engine.version"]}`.
    ///
    /// # Errors
    ///
    /// A `TypeError` when either document is not a bundle.
    #[napi(ts_args_type = "other: Document")]
    pub fn compare_bundle(&self, env: &Env, other: Unknown<'_>) -> Result<String> {
        let Ok(other) = ClassInstance::<Document>::from_unknown(other) else {
            return Err(fail(env, crate::common::not_a_document(&raw(&other)?)));
        };
        self.core.compare_bundle(&other.core).or_fail(env)
    }

    /// The static audit (`spec/audit.md`) of the rule set or decision table
    /// the document holds, without any input, in `options.format`: its text
    /// (the default, as `RuleSet.summary`), or a `"json"` or `"yaml"` audit
    /// document, whose pointers point into this document. `maxTerms` and
    /// `maxSteps` bound it; `rulesetDigest` carries the rule set digest.
    ///
    /// # Errors
    ///
    /// `UnsupportedError` for CSV or the rule syntax; a `TypeError` for a
    /// document that holds no rule set or decision table, or an option of the
    /// wrong type; a `RangeError` for a limit that is negative or not a whole
    /// number.
    #[napi(ts_args_type = "options?: AuditWriteOptions | null")]
    pub fn audit(&self, env: &Env, options: Option<Unknown<'_>>) -> Result<String> {
        let options = raw_audit_options(options)?;
        audit::document_as(&self.core, &options).or_fail(env)
    }

    /// Run test cases (`spec/tests.md`, *Running cases*) against the rule
    /// set, decision table or bundle the document holds, and write the test
    /// run in `options.format`: its text (the default, as the command line
    /// prints it), or a `"json"` or `"yaml"` test run document. `files` are
    /// the case files in run order; a bundle's are found by the paths it
    /// gives, in its order, and checked against their digests.
    ///
    /// # Errors
    ///
    /// A `TypeError` for a document that holds no rules, a file or an option
    /// of the wrong type, or a `cancel` that does not return a boolean; a
    /// `RangeError` for a limit that is negative or not a whole number, or a
    /// bundle's case file that is not given; what `cancel` throws. A case
    /// file that cannot be read is a result, not an error.
    #[napi(ts_args_type = "files?: CaseFileInput[] | null, options?: TestWriteOptions | null")]
    pub fn test(
        &self,
        env: &Env,
        files: Option<Unknown<'_>>,
        options: Option<Unknown<'_>>,
    ) -> Result<String> {
        let files = raw_case_files(env, files)?;
        let (options, cancel) = raw_test_options(env, options)?;
        let mut raised = None;
        let outcome = crate::common::cases::document_test(&self.core, files, &options, || {
            let Some(cancel) = &cancel else {
                return false;
            };
            if raised.is_some() {
                return true;
            }
            match cancel.call(()).and_then(|answer| raw(&answer)) {
                Ok(Raw::Bool(answer)) => answer,
                Ok(_) => {
                    raised = Some(type_error(env, "options.cancel must return a boolean"));
                    true
                }
                Err(error) => {
                    raised = Some(error);
                    true
                }
            }
        });
        if let Some(error) = raised {
            return Err(error);
        }
        outcome.or_fail(env)
    }
}

/// A bundle of `rules` made from the arguments of a JavaScript call, as a
/// document.
pub(crate) fn make_bundle(
    env: &Env,
    rules: cleanrules::bundle::BundleRules,
    id: &Unknown<'_>,
    revision: &Unknown<'_>,
    cases: Option<Unknown<'_>>,
    limits: Option<Unknown<'_>>,
) -> Result<DocumentCore> {
    let (id, revision) = (raw(id)?, raw(revision)?);
    let cases = raw_cases(env, cases)?;
    let limits = match limits {
        Some(value) => raw_limits(&value)?,
        None => crate::common::RawLimits::Absent,
    };
    bundles::make(rules, &id, &revision, cases, &limits).or_fail(env)
}

/// An optional argument as a [`Raw`] value.
pub(crate) fn optional(value: Option<Unknown<'_>>) -> Result<Raw> {
    value.map_or(Ok(Raw::Undefined), |value| raw(&value))
}

/// An optional options argument.
fn optional_options(
    env: &Env,
    value: Option<Unknown<'_>>,
) -> Result<Option<crate::common::RawOptions>> {
    value.map_or(Ok(None), |value| raw_options(env, &value))
}

// --- RuleSet --------------------------------------------------------------

/// A rule set; immutable, and shared by its decisions.
#[napi]
pub struct RuleSet {
    pub(crate) core: RulesCore,
}

impl RuleSet {
    /// Evaluate native data, read along the rule set's paths.
    fn evaluate_native<'env>(
        &self,
        env: &'env Env,
        this: Unknown<'env>,
        data: Unknown<'env>,
        max_values: usize,
    ) -> Result<Decision> {
        let native = read(env, data, this, max_values, None)?;
        let core = self
            .core
            .evaluate(native.read.value.clone())
            .map_err(|error| chained(env, &error, &native))?;
        Ok(Decision { core })
    }
}

#[napi]
impl RuleSet {
    /// Not a constructor: use `RuleSet.read`.
    ///
    /// # Errors
    ///
    /// Always a `TypeError`, the same as the WebAssembly build's.
    #[napi(constructor)]
    pub fn new(env: &Env) -> Result<Self> {
        Err(fail(env, crate::common::no_constructor("RuleSet")))
    }

    /// Read a rule set in `options.format` (`"json"`, the default, `"yaml"`,
    /// `"text"` or `"csv"`, whose decision table is compiled) under
    /// `options.limits`. A document that holds one rule is a rule set of that
    /// rule (`spec/json-format.md`, *Documents*).
    ///
    /// # Errors
    ///
    /// As `Document.read`, and `FormatError` for a condition document.
    #[napi(
        factory,
        ts_args_type = "text: string | Uint8Array, options?: ReadOptions | null"
    )]
    pub fn read(env: &Env, text: Unknown<'_>, options: Option<Unknown<'_>>) -> Result<Self> {
        let text = crate::common::text(raw(&text)?, "the text").or_fail(env)?;
        let options = optional_options(env, options)?;
        let core = RulesCore::read(&text, options.as_ref()).or_fail(env)?;
        Ok(Self { core })
    }

    /// The rule set of a document: its rule set, its one rule, or its compiled
    /// decision table.
    ///
    /// # Errors
    ///
    /// `FormatError` for a condition document.
    #[napi(factory, ts_args_type = "document: Document")]
    pub fn from_document(env: &Env, document: Unknown<'_>) -> Result<Self> {
        let Ok(document) = ClassInstance::<Document>::from_unknown(document) else {
            return Err(fail(env, crate::common::not_a_document(&raw(&document)?)));
        };
        let core = RulesCore::from_document(&document.core).or_fail(env)?;
        Ok(Self { core })
    }

    /// The rule set document in `format`: JSON (the default), YAML or the rule
    /// syntax.
    ///
    /// # Errors
    ///
    /// `UnsupportedError` for CSV.
    #[napi(ts_args_type = "format?: Format | null")]
    pub fn write(&self, env: &Env, format: Option<Unknown<'_>>) -> Result<String> {
        self.core.write(&optional(format)?).or_fail(env)
    }

    /// The summary (`spec/explain.md`, *Summaries*) in `format`: its text (the
    /// default, as in C++), or a `"json"` or `"yaml"` document.
    ///
    /// # Errors
    ///
    /// `UnsupportedError` for CSV.
    #[napi(ts_args_type = "format?: Format | null")]
    pub fn summary(&self, env: &Env, format: Option<Unknown<'_>>) -> Result<String> {
        self.core.summary(&optional(format)?).or_fail(env)
    }

    /// The static audit (`spec/audit.md`) of the rule set, without any input,
    /// in `options.format`: its text (the default), or a `"json"` or `"yaml"`
    /// audit document, as `Document.audit` gives them.
    ///
    /// # Errors
    ///
    /// As `Document.audit`.
    #[napi(ts_args_type = "options?: AuditWriteOptions | null")]
    pub fn audit(&self, env: &Env, options: Option<Unknown<'_>>) -> Result<String> {
        let options = raw_audit_options(options)?;
        audit::ruleset_as(&self.core.ruleset, &options).or_fail(env)
    }

    /// The canonical bytes of the rule set's document (`spec/json-format.md`,
    /// *Canonical bytes*), as `Document.canonicalBytes` gives them.
    #[napi]
    #[must_use]
    pub fn canonical_bytes(&self) -> Uint8Array {
        Uint8Array::new(self.core.canonical_bytes())
    }

    /// The rule set digest (`spec/json-format.md`, *Rule set digests*): the
    /// digest of the rule set's document. A rule set read from a rule or a
    /// decision table has the digest of the rule set it gives. This is what a
    /// decision's `ruleset_digest` holds.
    #[napi]
    #[must_use]
    pub fn digest(&self) -> String {
        self.core.digest()
    }

    /// How many rules the rule set has.
    #[napi(getter)]
    #[must_use]
    #[allow(clippy::cast_possible_truncation)] // A rule set never holds 2^32 rules.
    pub fn length(&self) -> u32 {
        self.core.len() as u32
    }

    /// The rules' names, in rule order.
    #[napi]
    #[must_use]
    pub fn rule_names(&self) -> Vec<String> {
        self.core.rule_names()
    }

    /// The hit policy's name (`"first"`, `"priority"`, `"unique"`, `"any"`,
    /// `"rule_order"` or `"collect"`).
    #[napi(getter, ts_return_type = "HitPolicy")]
    #[must_use]
    pub fn hit_policy(&self) -> &'static str {
        self.core.hit_policy()
    }

    /// The aggregate's name (`"sum"`, `"min"`, `"max"` or `"count"`), or `null`.
    #[napi(getter, ts_return_type = "Aggregate | null")]
    #[must_use]
    pub fn aggregate(&self) -> Option<&'static str> {
        self.core.aggregate()
    }

    /// The logic's name, such as `"boolean"`.
    #[napi(getter)]
    #[must_use]
    pub fn logic(&self) -> &'static str {
        self.core.logic()
    }

    /// Whether evaluation is strict (`spec/rules.md`, *Strict mode and errors*).
    #[napi(getter)]
    #[must_use]
    pub fn strict(&self) -> bool {
        self.core.strict()
    }

    /// The field paths the rule set reads, in order of first appearance; each
    /// an array of strings (keys) and numbers (indices). Native data is read
    /// along these paths only.
    ///
    /// # Errors
    ///
    /// If the arrays cannot be made.
    #[napi(ts_return_type = "Array<Array<string | number>>")]
    pub fn field_paths<'env>(&self, env: &'env Env) -> Result<Array<'env>> {
        paths_to_js(env, &self.core.field_paths())
    }

    /// Evaluate native JavaScript data (`spec/data-model.md`, *JavaScript and
    /// TypeScript*), read along the rule set's paths only, at most
    /// `limits.maxValues` values of it.
    ///
    /// # Errors
    ///
    /// In strict mode, `EvaluationError` and its subclasses; a `read_error`
    /// has the value its getter threw as `cause`; `FormatError`
    /// (`limit_exceeded`) for an input beyond `maxValues`. A `TypeError` for
    /// an `undefined` input.
    #[napi(ts_args_type = "data: unknown, limits?: Limits | null")]
    pub fn evaluate<'env>(
        &self,
        env: &'env Env,
        this: This<'env>,
        data: Unknown<'env>,
        limits: Option<Unknown<'env>>,
    ) -> Result<Decision> {
        if is_undefined(&data)? {
            return Err(fail(env, Problem::Type(UNDEFINED_INPUT.to_owned())));
        }
        let max_values = optional_limits(env, limits)?.max_values;
        self.evaluate_native(env, unknown(&this), data, max_values)
    }

    /// Evaluate an input given as a JSON value (`spec/json-format.md`,
    /// *Values*) under `limits`.
    ///
    /// # Errors
    ///
    /// `FormatError` for an invalid text, and as `evaluate`.
    #[napi(ts_args_type = "input: string | Uint8Array, limits?: Limits | null")]
    pub fn evaluate_json(
        &self,
        env: &Env,
        input: Unknown<'_>,
        limits: Option<Unknown<'_>>,
    ) -> Result<Decision> {
        let input = text(raw(&input)?, "the input").or_fail(env)?;
        let limits = optional_limits(env, limits)?;
        let core = self.core.evaluate_json(&input, &limits).or_fail(env)?;
        Ok(Decision { core })
    }

    /// Evaluate each input of an array of native data, in order.
    ///
    /// # Errors
    ///
    /// As `evaluate`, for the first input that fails, whose position is the
    /// error's `row`; `EvaluationError` when `rows` is not an array or an
    /// input is `undefined` (with its `row`).
    #[napi(ts_args_type = "rows: unknown[], limits?: Limits | null")]
    pub fn evaluate_many<'env>(
        &self,
        env: &'env Env,
        this: This<'env>,
        rows: Unknown<'env>,
        limits: Option<Unknown<'env>>,
    ) -> Result<Vec<Decision>> {
        let max_values = optional_limits(env, limits)?.max_values;
        if !rows.is_array()? {
            return Err(fail(env, not_a_batch()));
        }
        let rows = Array::from_unknown(rows)?;
        let owner = unknown(&this);
        let mut natives = Vec::with_capacity(rows.len() as usize);
        for index in 0..rows.len() {
            let row: Unknown<'env> = rows
                .get(index)?
                .ok_or_else(|| napi::Error::from_reason(format!("row {index} cannot be read")))?;
            if is_undefined(&row)? {
                return Err(fail(env, undefined_row(index as usize)));
            }
            natives.push(read(env, row, owner, max_values, Some(index as usize))?);
        }
        let inputs = natives.iter().map(|n| n.read.value.clone()).collect();
        let decisions = self.core.evaluate_many(inputs).map_err(|error| {
            let row = error.context().row.and_then(|r| usize::try_from(r).ok());
            match row.and_then(|r| natives.get(r)) {
                Some(native) => chained(env, &error, native),
                None => throw(env, &error, None, None),
            }
        })?;
        Ok(decisions
            .into_iter()
            .map(|core| Decision { core })
            .collect())
    }

    /// Evaluate a batch given as a JSON array of values, under `limits`.
    ///
    /// # Errors
    ///
    /// `FormatError` for an invalid text, `EvaluationError` when it is not an
    /// array, and as `evaluateMany`.
    #[napi(ts_args_type = "inputs: string | Uint8Array, limits?: Limits | null")]
    pub fn evaluate_many_json(
        &self,
        env: &Env,
        inputs: Unknown<'_>,
        limits: Option<Unknown<'_>>,
    ) -> Result<Vec<Decision>> {
        let inputs = text(raw(&inputs)?, "the inputs").or_fail(env)?;
        let limits = optional_limits(env, limits)?;
        let decisions = self
            .core
            .evaluate_many_json(&inputs, &limits)
            .or_fail(env)?;
        Ok(decisions
            .into_iter()
            .map(|core| Decision { core })
            .collect())
    }

    /// Read a recorded decision in `options.format` (`"json"`, the default,
    /// or `"yaml"`) under `options.limits`, with this rule set
    /// (`spec/json-format.md`, *Reading a decision*).
    ///
    /// # Errors
    ///
    /// `FormatError`, with the code `decision_mismatch` for a decision of
    /// another rule set.
    #[napi(ts_args_type = "text: string | Uint8Array, options?: ReadOptions | null")]
    pub fn read_decision(
        &self,
        env: &Env,
        text: Unknown<'_>,
        options: Option<Unknown<'_>>,
    ) -> Result<Decision> {
        let text = crate::common::text(raw(&text)?, "the text").or_fail(env)?;
        let options = optional_options(env, options)?;
        let core = self
            .core
            .read_decision(&text, options.as_ref())
            .or_fail(env)?;
        Ok(Decision { core })
    }

    /// Check that every action the rules name is among `names`
    /// (`spec/rules.md`, *Actions*).
    ///
    /// # Errors
    ///
    /// `RegistryError` naming the first rule whose action is missing.
    #[napi(ts_args_type = "names: string[]")]
    pub fn check_actions(&self, env: &Env, names: Unknown<'_>) -> Result<()> {
        let names = strings(raw_list(env, &names, "names")?, "action names").or_fail(env)?;
        self.core.check_actions(&names).or_fail(env)
    }

    /// Evaluate native data like `evaluate`, then run the actions of the
    /// selected rules in rule order (`spec/rules.md`, *Actions*). `actions`
    /// maps each action name to a function (an object or a `Map`), called
    /// with an `ActionCall`. Actions are synchronous: one that returns a
    /// promise (any thenable) fails.
    ///
    /// # Errors
    ///
    /// `RegistryError` before anything is read if a rule names an action that
    /// `actions` lacks; `ActionError` if an action throws (with the thrown
    /// value as `cause`) or returns a promise, with the rules whose actions
    /// had run as `executed` and the decision as `decision` (later actions do
    /// not run); a `TypeError` if an action is not a function; and as
    /// `evaluate`.
    #[napi(
        ts_args_type = "data: unknown, actions: Record<string, (call: ActionCall) => void> | Map<string, (call: ActionCall) => void>, limits?: Limits | null"
    )]
    pub fn run<'env>(
        &self,
        env: &'env Env,
        this: This<'env>,
        data: Unknown<'env>,
        actions: Unknown<'env>,
        limits: Option<Unknown<'env>>,
    ) -> Result<ClassInstance<'env, Decision>> {
        let max_values = optional_limits(env, limits)?.max_values;
        // `[names, functions]`, checked by the hook.
        let registry = hook::<FnArgs<(Unknown<'env>,)>, Array<'env>>(env, "actions")?
            .call(FnArgs::from((actions,)))?;
        let names: Array<'env> = registry
            .get(0)?
            .ok_or_else(|| napi::Error::from_reason("the actions hook returned no names"))?;
        let functions: Array<'env> = registry
            .get(1)?
            .ok_or_else(|| napi::Error::from_reason("the actions hook returned no functions"))?;
        let names: Vec<String> = (0..names.len())
            .map(|i| {
                names
                    .get::<String>(i)?
                    .ok_or_else(|| napi::Error::from_reason("no name"))
            })
            .collect::<Result<_>>()?;
        self.core.check_actions(&names).or_fail(env)?;
        if is_undefined(&data)? {
            return Err(fail(env, Problem::Type(UNDEFINED_INPUT.to_owned())));
        }
        let decision = self.evaluate_native(env, unknown(&this), data, max_values)?;
        let steps = self.core.action_steps(&decision.core, &names);
        let decision = decision.into_instance(env)?;
        let call =
            hook::<FnArgs<(Unknown<'env>, ActionCall<'env>)>, Option<Array<'env>>>(env, "call")?;
        let mut executed: Vec<String> = Vec::new();
        for step in steps {
            let index = names.iter().position(|n| *n == step.action).unwrap_or(0);
            let function: Unknown<'env> = functions
                .get(u32::try_from(index).unwrap_or(u32::MAX))?
                .ok_or_else(|| napi::Error::from_reason("an action is missing"))?;
            #[allow(clippy::cast_possible_truncation)] // A rule set never holds 2^32 rules.
            let argument = ActionCall {
                rule_name: step.rule.clone(),
                position: step.position as u32,
                input: data,
                truth: step.truth.to_owned(),
                output_json: step.output.clone(),
                decision: unknown(&decision),
            };
            // `undefined`, or `[kind, thrown, description]`.
            let Some(failure) = call.call(FnArgs::from((function, argument)))? else {
                executed.push(step.rule);
                continue;
            };
            let kind: String = failure.get(0)?.unwrap_or_default();
            let cause: Option<Unknown<'env>> = failure.get(1)?;
            let detail: String = failure.get(2)?.unwrap_or_default();
            let failure = if kind == "promise" {
                ActionFailure::Promise
            } else {
                ActionFailure::Threw(detail)
            };
            let error = action_error(&step.rule, Some(&step.action), &failure, executed);
            let cause =
                cause.filter(|value| value.get_type().is_ok_and(|t| t != ValueType::Undefined));
            return Err(throw(env, &error, cause, Some(unknown(&decision))));
        }
        Ok(decision)
    }
}

/// An optional limits argument.
fn optional_limits(env: &Env, value: Option<Unknown<'_>>) -> Result<cleanrules::json::Limits> {
    let raw = match value {
        Some(value) => raw_limits(&value)?,
        None => crate::common::RawLimits::Absent,
    };
    limits(&raw).or_fail(env)
}

// --- Decision -------------------------------------------------------------

/// The result of evaluating a rule set on one input, or a recorded decision
/// read with its rule set; immutable.
#[napi]
pub struct Decision {
    pub(crate) core: DecisionCore,
}

#[napi]
impl Decision {
    /// Not a constructor: decisions come from `RuleSet.evaluate`.
    ///
    /// # Errors
    ///
    /// Always a `TypeError`, the same as the WebAssembly build's.
    #[napi(constructor)]
    pub fn new(env: &Env) -> Result<Self> {
        Err(fail(env, crate::common::no_constructor("Decision")))
    }

    /// How many rules the rule set has: one result each.
    #[napi(getter)]
    #[must_use]
    #[allow(clippy::cast_possible_truncation)] // A rule set never holds 2^32 rules.
    pub fn length(&self) -> u32 {
        self.core.len() as u32
    }

    /// The name of the rule at position `rule`.
    ///
    /// # Errors
    ///
    /// A `RangeError` for a position out of the rule set.
    #[napi(ts_args_type = "rule: number")]
    pub fn rule_name(&self, env: &Env, rule: Unknown<'_>) -> Result<String> {
        self.core.rule_name(&raw(&rule)?).or_fail(env)
    }

    /// Whether the rule at position `rule` fired.
    ///
    /// # Errors
    ///
    /// A `RangeError` for a position out of the rule set.
    #[napi(ts_args_type = "rule: number")]
    pub fn fired_at(&self, env: &Env, rule: Unknown<'_>) -> Result<bool> {
        self.core.fired_at(&raw(&rule)?).or_fail(env)
    }

    /// The truth of the rule's condition: `"true"`, `"false"` or `"unknown"`.
    /// Under a graded logic (phase J) it is the crisp truth of its degree.
    ///
    /// # Errors
    ///
    /// A `RangeError` for a position out of the rule set.
    #[napi(ts_args_type = "rule: number", ts_return_type = "Truth")]
    pub fn truth(&self, env: &Env, rule: Unknown<'_>) -> Result<&'static str> {
        self.core.truth(&raw(&rule)?).or_fail(env)
    }

    /// The positions of the selected rules, in rule order.
    #[napi]
    #[must_use]
    #[allow(clippy::cast_possible_truncation)] // A rule set never holds 2^32 rules.
    pub fn selected(&self) -> Vec<u32> {
        self.core.selected().iter().map(|&p| p as u32).collect()
    }

    /// The output of a single-hit decision, as a JSON object, or `null` when no
    /// rule was selected; with an aggregate, the aggregated values.
    ///
    /// # Errors
    ///
    /// `HitPolicyError` for a multi-hit decision, which has `outputsJson()`
    /// instead (`spec/rules.md`, *Outputs*).
    #[napi]
    pub fn output_json(&self, env: &Env) -> Result<Option<String>> {
        self.core.output_json().or_fail(env)
    }

    /// The outputs of the selected rules, in rule order, as a JSON array.
    #[napi]
    #[must_use]
    pub fn outputs_json(&self) -> String {
        self.core.outputs_json()
    }

    /// The evaluated payload of the rule at position `rule` as a JSON object,
    /// or `null` when it was not evaluated (`spec/rules.md`, *When payloads
    /// are evaluated*).
    ///
    /// # Errors
    ///
    /// A `RangeError` for a position out of the rule set.
    #[napi(ts_args_type = "rule: number")]
    pub fn rule_output_json(&self, env: &Env, rule: Unknown<'_>) -> Result<Option<String>> {
        self.core.rule_output_json(&raw(&rule)?).or_fail(env)
    }

    /// The decision document in `format`: JSON (the default) or YAML. With
    /// `{ rulesetDigest: true }`, it carries the digest of the rule set that
    /// made it as `ruleset_digest` (`spec/json-format.md`, *In decisions*),
    /// which `RuleSet.readDecision` verifies; a decision read with one keeps
    /// it either way.
    ///
    /// # Errors
    ///
    /// `UnsupportedError` for the rule syntax and CSV; a `TypeError` for
    /// options that are not an object, or a `rulesetDigest` that is not a
    /// boolean.
    #[napi(ts_args_type = "format?: Format | null, options?: DecisionWriteOptions | null")]
    pub fn write(
        &self,
        env: &Env,
        format: Option<Unknown<'_>>,
        options: Option<Unknown<'_>>,
    ) -> Result<String> {
        let format = optional(format)?;
        let ruleset_digest = raw_ruleset_digest(env, options)?;
        self.core.write(&format, &ruleset_digest).or_fail(env)
    }

    /// The explanation (`spec/explain.md`) in `format`: its text (the
    /// default, as in C++), or a `"json"` or `"yaml"` document.
    ///
    /// # Errors
    ///
    /// `UnsupportedError` for CSV.
    #[napi(ts_args_type = "format?: Format | null")]
    pub fn explain(&self, env: &Env, format: Option<Unknown<'_>>) -> Result<String> {
        self.core.explain(&optional(format)?).or_fail(env)
    }
}

// --- Node -----------------------------------------------------------------

/// A condition or value node; immutable.
#[napi]
pub struct Node {
    pub(crate) core: NodeCore,
}

impl Node {
    fn native<'env>(
        &self,
        env: &'env Env,
        this: &This<'env>,
        data: Unknown<'env>,
        kind: &TreeKind,
        options: Option<Unknown<'env>>,
    ) -> Result<String> {
        let options = optional_options(env, options)?;
        let options = tree_options(options.as_ref()).or_fail(env)?;
        NodeCore::check(kind, &options).or_fail(env)?;
        if is_undefined(&data)? {
            return Err(fail(env, Problem::Type(UNDEFINED_INPUT.to_owned())));
        }
        let native = read(env, data, unknown(this), options.limits.max_values, None)?;
        self.core
            .tree(kind, &native.read.value, &options)
            .map_err(|error| chained(env, &error, &native))
    }

    fn json(
        &self,
        env: &Env,
        input: &Unknown<'_>,
        kind: &TreeKind,
        options: Option<Unknown<'_>>,
    ) -> Result<String> {
        let input = text(raw(input)?, "the input").or_fail(env)?;
        let options = optional_options(env, options)?;
        let options = tree_options(options.as_ref()).or_fail(env)?;
        self.core.tree_json(kind, &input, &options).or_fail(env)
    }
}

#[napi]
impl Node {
    /// Not a constructor: use `Node.read`.
    ///
    /// # Errors
    ///
    /// Always a `TypeError`, the same as the WebAssembly build's.
    #[napi(constructor)]
    pub fn new(env: &Env) -> Result<Self> {
        Err(fail(env, crate::common::no_constructor("Node")))
    }

    /// Read a node (`spec/json-format.md`, *Conditions*, not a document) in
    /// `options.format` (`"json"`, the default, `"yaml"` or `"text"`, an
    /// expression of any kind) under `options.limits`.
    ///
    /// # Errors
    ///
    /// `FormatError`, `RuleSyntaxError` or `ExpressionError`;
    /// `UnsupportedError` for CSV.
    #[napi(
        factory,
        ts_args_type = "text: string | Uint8Array, options?: ReadOptions | null"
    )]
    pub fn read(env: &Env, text: Unknown<'_>, options: Option<Unknown<'_>>) -> Result<Self> {
        let text = crate::common::text(raw(&text)?, "the text").or_fail(env)?;
        let options = optional_options(env, options)?;
        let core = NodeCore::read(&text, options.as_ref()).or_fail(env)?;
        Ok(Self { core })
    }

    /// The node in `format`: JSON (the default), YAML or the rule syntax.
    ///
    /// # Errors
    ///
    /// `UnsupportedError` for CSV.
    #[napi(ts_args_type = "format?: Format | null")]
    pub fn write(&self, env: &Env, format: Option<Unknown<'_>>) -> Result<String> {
        self.core.write(&optional(format)?).or_fail(env)
    }

    /// The field paths the node reads, in order of first appearance.
    ///
    /// # Errors
    ///
    /// If the arrays cannot be made.
    #[napi(ts_return_type = "Array<Array<string | number>>")]
    pub fn field_paths<'env>(&self, env: &'env Env) -> Result<Array<'env>> {
        paths_to_js(env, &self.core.field_paths())
    }

    /// Evaluate the node as a condition on native data: its result tree in
    /// JSON (`spec/json-format.md`, *Result trees*).
    ///
    /// # Errors
    ///
    /// `RegistryError` for an unknown logic, `UnsupportedError` for a graded
    /// one; in strict mode, `EvaluationError` and its subclasses.
    #[napi(ts_args_type = "data: unknown, options?: TreeOptions | null")]
    pub fn evaluate_tree<'env>(
        &self,
        env: &'env Env,
        this: This<'env>,
        data: Unknown<'env>,
        options: Option<Unknown<'env>>,
    ) -> Result<String> {
        self.native(env, &this, data, &TreeKind::Condition, options)
    }

    /// Evaluate the node as a value on native data: its result tree in JSON.
    ///
    /// # Errors
    ///
    /// In strict mode, `EvaluationError` and its subclasses.
    #[napi(ts_args_type = "data: unknown, options?: ValueTreeOptions | null")]
    pub fn evaluate_value_tree<'env>(
        &self,
        env: &'env Env,
        this: This<'env>,
        data: Unknown<'env>,
        options: Option<Unknown<'env>>,
    ) -> Result<String> {
        self.native(env, &this, data, &TreeKind::Value, options)
    }

    /// `evaluateTree` on an input given as a JSON value, under
    /// `options.limits`.
    ///
    /// # Errors
    ///
    /// `FormatError` for an invalid text, and as `evaluateTree`.
    #[napi(ts_args_type = "input: string | Uint8Array, options?: TreeOptions | null")]
    pub fn evaluate_tree_json(
        &self,
        env: &Env,
        input: Unknown<'_>,
        options: Option<Unknown<'_>>,
    ) -> Result<String> {
        self.json(env, &input, &TreeKind::Condition, options)
    }

    /// `evaluateValueTree` on an input given as a JSON value, under
    /// `options.limits`.
    ///
    /// # Errors
    ///
    /// `FormatError` for an invalid text, and as `evaluateValueTree`.
    #[napi(ts_args_type = "input: string | Uint8Array, options?: ValueTreeOptions | null")]
    pub fn evaluate_value_tree_json(
        &self,
        env: &Env,
        input: Unknown<'_>,
        options: Option<Unknown<'_>>,
    ) -> Result<String> {
        self.json(env, &input, &TreeKind::Value, options)
    }
}
