#!/usr/bin/env node
/**
 * Fails when QA evidence-capture code appears in committed e2e specs.
 *
 * Evidence capture (screenshots written to a plan folder, evidence dir
 * env vars, hardcoded host paths) is a temporary run concern and must not
 * live in spec files. Framework behaviour stays allowed: screenshot, video
 * and trace settings in playwright.config*.ts, the failure diagnostics in
 * support/fixtures, `expect(...).toHaveScreenshot()`, and in-memory
 * `screenshot()` calls without a `path`.
 *
 * Branch scope: the check is enforced only on the branches listed in
 * ENFORCED_BRANCHES. The branch is read from GITHUB_BASE_REF (pull request
 * target), then GITHUB_REF_NAME (push), then the local git branch. On any
 * other branch the script prints a skip notice and exits 0. Set
 * EVIDENCE_CHECK_FORCE=1 to run it regardless of branch.
 *
 * Usage: node scripts/check-no-evidence.mjs [file ...]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ENFORCED_BRANCHES = ['main', 'release-2.16'];
const SPEC_ROOT = 'e2e/tests';

// Repo-relative spec paths exempt from the check. Keep empty unless a reviewed
// spec has a framework reason to write files that match the patterns below.
const ALLOWLIST = new Set([]);

const HOST_PATH = /^\/(home|srv|Users)\/|ui-qa-plans/;
const EVIDENCE_WORD = /evidence/i;
const FS_WRITERS = new Set([
  'mkdirSync',
  'writeFileSync',
  'copyFileSync',
  'appendFileSync',
  'mkdir',
  'writeFile',
  'copyFile',
  'appendFile',
]);

const HOW_TO =
  'Evidence capture does not belong in committed specs. To capture evidence temporarily, set ' +
  "use.screenshot: 'on' (and video or trace if needed) in playwright.config.ts or a local copy of it, " +
  'run the spec, copy the shots from test-results/ into the plan evidence folder, then revert the config change.';

function currentBranch() {
  if (process.env.GITHUB_BASE_REF) {
    return process.env.GITHUB_BASE_REF;
  }
  if (process.env.GITHUB_REF_NAME) {
    return process.env.GITHUB_REF_NAME;
  }
  try {
    return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function listSpecs(dir) {
  const out = [];

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      out.push(...listSpecs(full));
    } else if (entry.name.endsWith('.ts')) {
      out.push(full);
    }
  }

  return out;
}

function hasPathProperty(node) {
  return (
    node &&
    ts.isObjectLiteralExpression(node) &&
    node.properties.some((p) => p.name && ts.isIdentifier(p.name) && p.name.text === 'path')
  );
}

function check(file) {
  const text = fs.readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const findings = [];

  const report = (node, what) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));

    findings.push(`${file}:${line + 1}: ${what}`);
  };

  const visit = (node) => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      if (HOST_PATH.test(node.text)) {
        report(node, `hardcoded host or ui-qa-plans path '${node.text}'`);
      }
    } else if (ts.isIdentifier(node) && EVIDENCE_WORD.test(node.text)) {
      report(node, `evidence identifier '${node.text}'`);
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;

      if (method === 'screenshot' && hasPathProperty(node.arguments[0])) {
        report(node, 'screenshot() written to a file path');
      } else if (FS_WRITERS.has(method) && node.arguments.some((a) => EVIDENCE_WORD.test(a.getText(source)))) {
        report(node, `fs.${method}() of an evidence artifact`);
      } else if (
        method === 'video' ||
        (method === 'start' && /\btracing$/.test(node.expression.expression.getText(source)))
      ) {
        report(node, `${method}() capture in a spec (configure video and trace in playwright.config.ts)`);
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(source);

  return findings;
}

const branch = currentBranch();

if (process.env.EVIDENCE_CHECK_FORCE !== '1' && !ENFORCED_BRANCHES.includes(branch)) {
  console.log(
    `check-no-evidence: skipped on branch '${branch || 'unknown'}' (enforced on ${ENFORCED_BRANCHES.join(', ')})`,
  );
  process.exit(0);
}

const args = process.argv.slice(2);
const files = (
  args.length ? args.filter((f) => f.startsWith(`${SPEC_ROOT}/`) && f.endsWith('.ts')) : listSpecs(SPEC_ROOT)
)
  .map((f) => f.split(path.sep).join('/'))
  .filter((f) => !ALLOWLIST.has(f) && fs.existsSync(f));
const findings = files.flatMap(check);

if (findings.length) {
  console.error(findings.join('\n'));
  console.error(`\ncheck-no-evidence: ${findings.length} finding(s) on branch '${branch}'.\n${HOW_TO}`);
  process.exit(1);
}

console.log(`check-no-evidence: ${files.length} file(s) clean on branch '${branch}'`);
