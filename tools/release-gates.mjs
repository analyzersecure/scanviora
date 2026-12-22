#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

export const RELEASE_GATE_NAMES = Object.freeze([
  'PUBLIC_WEBSITE_RELEASE',
  'APPLICATION_CORE_RELEASE',
  'GOOGLE_DRIVE_RESTRICTED_ACCESS_RELEASE',
  'GEMINI_DOCUMENT_PROCESSING_RELEASE',
]);

export const DEFAULT_CONFIG_PATH = path.join(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  'public',
  'legal',
  'legal-config.js',
);

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(value));
}

function gateConfig(config, name) {
  const gate = config?.releaseGates?.[name];
  return gate && typeof gate === 'object' && !Array.isArray(gate) ? gate : null;
}

function configuredBlockers(gate) {
  return Array.isArray(gate?.blockers)
    ? gate.blockers.map(text).filter(Boolean)
    : ['The gate blocker list is missing or invalid.'];
}

function validatePublicFacts(config, failures) {
  if (!text(config?.serviceName)) failures.push('serviceName is required.');

  const operatorName = text(config?.operatorName);
  if (!operatorName) {
    failures.push("The verified operator's legal name is required and must be supplied by the developer.");
  } else if (/^(secure|operator|test|synthetic|example|changeme)$/i.test(operatorName)) {
    failures.push('The operator name is a placeholder and cannot be released.');
  }
  if (config?.operatorIdentityVerified !== true) {
    failures.push('Verified operator identity is required.');
  }

  if (!['individual', 'company'].includes(config?.operatorType)) {
    failures.push('operatorType must be "individual" or "company".');
  }
  if (config?.operatorType === 'company') {
    if (!text(config.registeredAddress)) failures.push('registeredAddress is required for a company operator.');
    if (!text(config.registrationNumber)) failures.push('registrationNumber is required for a company operator.');
  }

  for (const key of [
    'generalEmail',
    'supportEmail',
    'privacyEmail',
    'securityEmail',
    'notificationsEmail',
  ]) {
    if (!validEmail(config?.[key])) failures.push(`${key} must be a valid contact address.`);
  }
  if (config?.contactMonitoringConfirmed !== true) {
    failures.push('Public contact inbox monitoring must be confirmed.');
  }
  if (config?.emailDeliveryVerified !== true) {
    failures.push('Contact-address delivery must be verified.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text(config?.effectiveDate))) {
    failures.push('effectiveDate must use YYYY-MM-DD.');
  }
  if (config?.legalDisclosuresApproved !== true) {
    failures.push('The public legal disclosures must be approved and accurate for the deployed service.');
  }
}

function evaluateGate(config, name) {
  const failures = [];
  const gate = gateConfig(config, name);
  validatePublicFacts(config, failures);

  if (!gate) {
    failures.push(`${name} configuration is missing.`);
  } else {
    if (gate.approved !== true) failures.push(`${name} has not been approved.`);
    failures.push(...configuredBlockers(gate));
  }

  if (name === 'GOOGLE_DRIVE_RESTRICTED_ACCESS_RELEASE') {
    const compliance = config?.compliance ?? {};
    if (compliance.googleLimitedUseVerified !== true) {
      failures.push('Google Limited Use evidence is not verified.');
    }
    if (compliance.googleRestrictedScopeVerification !== 'verified') {
      failures.push('Google restricted-scope verification is not verified.');
    }
    if (compliance.casaAssessment !== 'verified') {
      failures.push('The applicable CASA assessment is not verified.');
    }
  }

  if (name === 'GEMINI_DOCUMENT_PROCESSING_RELEASE') {
    const compliance = config?.compliance ?? {};
    if (compliance.googleLimitedUseVerified !== true) {
      failures.push('Google Limited Use evidence is not verified.');
    }
    if (!['paid', 'unpaid'].includes(compliance.geminiServiceTier)) {
      failures.push('The actual Gemini service tier is not verified.');
    }
    if (compliance.geminiDataProcessingTermsVerified !== true) {
      failures.push('Applicable Gemini data-processing terms are not verified.');
    }
    if (compliance.geminiDocumentProcessingApproved !== true) {
      failures.push('Gemini document processing is not approved.');
    }
  }

  return {
    name,
    passed: failures.length === 0,
    failures: [...new Set(failures)],
  };
}

export function evaluateReleaseGates(config) {
  const results = Object.fromEntries(
    RELEASE_GATE_NAMES.map(name => [name, evaluateGate(config, name)]),
  );
  return {
    results,
    passed: RELEASE_GATE_NAMES.every(name => results[name].passed),
  };
}

export async function loadLegalConfig(configPath = DEFAULT_CONFIG_PATH) {
  const source = await readFile(configPath, 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(source, sandbox, {
    filename: configPath,
    timeout: 2_000,
  });
  const config = sandbox.window.SCANVIORA_LEGAL_CONFIG;
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('SCANVIORA_LEGAL_CONFIG must export an object.');
  }
  return config;
}

function parseArguments(argv) {
  const options = {
    all: false,
    json: false,
    configPath: DEFAULT_CONFIG_PATH,
    gates: [],
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--all') {
      options.all = true;
    } else if (argument === '--json') {
      options.json = true;
    } else if (argument === '--config') {
      const value = argv[index + 1];
      if (!value) throw new Error('--config requires a path.');
      options.configPath = path.resolve(value);
      index += 1;
    } else if (argument === '--gate') {
      const value = argv[index + 1];
      if (!value) throw new Error('--gate requires a gate name.');
      if (!RELEASE_GATE_NAMES.includes(value)) throw new Error(`Unknown release gate: ${value}`);
      options.gates.push(value);
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  if (!options.all && options.gates.length === 0) {
    throw new Error('Choose --gate NAME, repeat --gate for multiple gates, or use --all.');
  }
  return options;
}

async function main() {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
  } catch (error) {
    console.error(`[release-gates] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
    return;
  }

  const config = await loadLegalConfig(options.configPath);
  const evaluation = evaluateReleaseGates(config);
  const requested = options.all
    ? RELEASE_GATE_NAMES
    : [...new Set(options.gates)];
  const results = requested.map(name => evaluation.results[name]);

  if (options.json) {
    console.log(JSON.stringify({ gates: results }, null, 2));
  } else {
    for (const result of results) {
      console.log(`[release-gates] ${result.name}: ${result.passed ? 'PASS' : 'BLOCKED'}`);
      for (const failure of result.failures) console.log(` - ${failure}`);
    }
  }
  if (results.some(result => !result.passed)) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
