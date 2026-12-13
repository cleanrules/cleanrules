//! JavaScript binding of cleanrules: the engine of the `cleanrules` npm
//! package, built two ways from this one crate.
//!
//! - On every native target, a Node addon built with napi-rs (`napi`),
//!   shipped in one package per platform.
//! - On `wasm32`, a WebAssembly module built with wasm-bindgen (`wasm`), for
//!   browsers, Deno and any other JavaScript runtime.
//!
//! Both front ends are thin: they turn JavaScript arguments into the shared
//! code's values, call it (`common`), and turn its problems into JavaScript
//! errors, so the two builds offer the same API with the same checks. Neither
//! evaluates anything on its own (`CLAUDE.md`, invariant 2): the core does.
//! The binding has a JavaScript half (`lib/`), registered with each build when
//! it loads: the reader of native data (`lib/read.js`), which hands this layer
//! a compact encoding of the sparse value tree (`common::wire`); the error
//! classes (`lib/errors.js`), built from an error's JSON form; and the calls
//! to actions, so that an action that throws never leaves an exception pending
//! in native code.
//!
//! The idiomatic API (`lib/api/`: conditions, rules, rule sets, decisions,
//! explanations and summaries) builds on these classes and on a few internal
//! functions (`build` in each front end), which build conditions and rules
//! through the core's constructors and give values back in a private encoding
//! (`common::out`), and read and write documents, result trees and decision
//! tables, and make, read and compare bundles (`documents` in each front end),
//! and build case files and run them (`cases` in each front end).

// napi-rs and wasm-bindgen hand arguments over by value, and napi-rs ties
// JavaScript values to the lifetime of `&'env Env`: these two lints would ask
// for signatures they cannot generate.
#![allow(clippy::needless_pass_by_value, clippy::trivially_copy_pass_by_ref)]

mod common;

#[cfg(not(target_arch = "wasm32"))]
mod napi;
#[cfg(target_arch = "wasm32")]
mod wasm;

#[cfg(not(target_arch = "wasm32"))]
pub use napi::build::{
    NativeRule, NodeList, RuleList, action_error_data, decision_data, explanation_data,
    max_values_error_data, node_arith, node_between, node_children, node_compare, node_connective,
    node_constant, node_details, node_field, node_is_in, node_matches, node_round, node_same_as,
    node_string_test, node_unary, rule_details, rule_new, rule_set_new, summary_with,
};
#[cfg(not(target_arch = "wasm32"))]
pub use napi::cases::{
    NativeCaseFile, NativeCaseRun, NativeComparison, case_file_of, case_file_read, cases_data,
    cases_new, compare_new, run_bundle, run_ruleset, run_table,
};
#[cfg(not(target_arch = "wasm32"))]
pub use napi::classes::{
    ActionCall, Aggregate, AuditWriteOptions, BundleCaseInput, CaseFileInput, Decision,
    DecisionWriteOptions, Document, DocumentKind, Format, HitPolicy, Limits, Node, ReadOptions,
    RuleSet, TestWriteOptions, TreeOptions, Truth, ValueTreeOptions,
};
#[cfg(not(target_arch = "wasm32"))]
pub use napi::documents::{
    NativeGrid, NativeTable, NativeTree, audit_ruleset, audit_table, bundle_case_digest_matches,
    bundle_data, bundle_of_ruleset, bundle_of_table, bundle_ruleset, bundle_table,
    canonical_condition, canonical_rule, case_file_ref_digest_matches, check_case_file_ref,
    digest_condition, digest_rule, document_condition, document_rule, document_table,
    file_size_check, grid_new, node_tree, rule_nodes, rule_parts, rule_set_rules, rule_text,
    rule_tree, stringifiable, write_condition, write_rule,
};
#[cfg(not(target_arch = "wasm32"))]
pub use napi::hooks::set_hooks;
#[cfg(not(target_arch = "wasm32"))]
pub use napi::{FORMAT_VERSION, decimal_problem, version};

#[cfg(target_arch = "wasm32")]
pub use wasm::build::{
    NativeRule, NodeList, RuleList, action_error_data, decision_data, explanation_data,
    max_values_error_data, node_arith, node_between, node_children, node_compare, node_connective,
    node_constant, node_details, node_field, node_is_in, node_matches, node_round, node_same_as,
    node_string_test, node_unary, rule_details, rule_new, rule_set_new, summary_with,
};
#[cfg(target_arch = "wasm32")]
pub use wasm::cases::{
    NativeCaseFile, NativeCaseRun, NativeComparison, case_file_of, case_file_read, cases_data,
    cases_new, compare_new, run_bundle, run_ruleset, run_table,
};
#[cfg(target_arch = "wasm32")]
pub use wasm::classes::{Decision, Document, Node, RuleSet};
#[cfg(target_arch = "wasm32")]
pub use wasm::documents::{
    NativeGrid, NativeTable, NativeTree, audit_ruleset, audit_table, bundle_case_digest_matches,
    bundle_data, bundle_of_ruleset, bundle_of_table, bundle_ruleset, bundle_table,
    canonical_condition, canonical_rule, case_file_ref_digest_matches, check_case_file_ref,
    digest_condition, digest_rule, document_condition, document_rule, document_table,
    file_size_check, grid_new, node_tree, rule_nodes, rule_parts, rule_set_rules, rule_text,
    rule_tree, stringifiable, write_condition, write_rule,
};
#[cfg(target_arch = "wasm32")]
pub use wasm::{decimal_problem, format_version, not_a_document, set_hooks, version};
