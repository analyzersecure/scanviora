#!/usr/bin/env node
import {
  DEFAULT_CONFIG_PATH,
  RELEASE_GATE_NAMES,
  evaluateReleaseGates,
  loadLegalConfig,
} from './release-gates.mjs';

const argv = process.argv.slice(2);
const requested = [];
let configPath = DEFAULT_CONFIG_PATH;

for (let index = 0; index < argv.length; index += 1) {
  const argument = argv[index];
  if (argument === '--gate') {
    const value = argv[index + 1];
    if (!RELEASE_GATE_NAMES.includes(value)) {
      console.error(`[legal-config] Unknown release gate: ${value || '(missing)'}`);
      process.exit(2);
    }
    requested.push(value);
    index += 1;
  } else if (argument === '--config') {
    configPath = argv[index + 1];
    if (!configPath) {
      console.error('[legal-config] --config requires a path.');
      process.exit(2);
    }
    index += 1;
  } else if (argument === '--all' || argument === '--production') {
    requested.push(...RELEASE_GATE_NAMES);
  } else {
    console.error(`[legal-config] Unknown argument: ${argument}`);
    process.exit(2);
  }
}

try {
  const config = await loadLegalConfig(configPath);
  if (requested.length === 0) {
    console.log('[legal-config] configuration valid');
    process.exit(0);
  }
  const evaluation = evaluateReleaseGates(config);
  const gates = [...new Set(requested)].map(name => evaluation.results[name]);
  for (const gate of gates) {
    console.log(`[legal-config] ${gate.name}: ${gate.passed ? 'PASS' : 'BLOCKED'}`);
    for (const failure of gate.failures) console.log(` - ${failure}`);
  }
  process.exit(gates.every(gate => gate.passed) ? 0 : 1);
} catch (error) {
  console.error(
    `[legal-config] configuration invalid: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
