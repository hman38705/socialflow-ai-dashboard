import { describe, expect, it } from 'vitest';
import { options } from './load-test.js';

const DURATION_UNITS = {
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
};

function parseDuration(duration) {
  if (typeof duration === 'number') {
    return duration;
  }

  if (typeof duration !== 'string' || duration.trim() === '') {
    throw new Error(`Invalid k6 duration: ${duration}`);
  }

  const matches = [...duration.trim().matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g)];
  const consumed = matches.map((match) => match[0]).join('');

  if (matches.length === 0 || consumed !== duration.trim()) {
    throw new Error(`Invalid k6 duration: ${duration}`);
  }

  return matches.reduce(
    (total, [, value, unit]) => total + Number(value) * DURATION_UNITS[unit],
    0,
  );
}

function getScenarioStartTime(scenario) {
  return scenario.startTime ? parseDuration(scenario.startTime) : 0;
}

function getScenarioDuration(scenario) {
  if (Array.isArray(scenario.stages)) {
    return scenario.stages.reduce(
      (total, stage) => total + parseDuration(stage.duration),
      0,
    );
  }

  if (scenario.duration !== undefined) {
    return parseDuration(scenario.duration);
  }

  throw new Error('Scenario has neither stages nor duration');
}

function getScenarioEndTime(scenario) {
  return getScenarioStartTime(scenario) + getScenarioDuration(scenario);
}

describe('k6 scenario start offsets', () => {
  const scenarios = options.scenarios;

  it('parses k6 duration strings', () => {
    expect(parseDuration('30s')).toBe(30 * 1000);
    expect(parseDuration('1m')).toBe(60 * 1000);
    expect(parseDuration('5m40s')).toBe((5 * 60 + 40) * 1000);
    expect(parseDuration('1h2m3s')).toBe((60 * 60 + 2 * 60 + 3) * 1000);
  });

  it('starts the load scenario at or after the smoke scenario ends', () => {
    const smokeEnd = getScenarioEndTime(scenarios.smoke);
    const loadStart = getScenarioStartTime(scenarios.load);

    expect(loadStart).toBeGreaterThanOrEqual(smokeEnd);
  });

  it('starts the ai_concurrency scenario at or after the load scenario ends', () => {
    const loadEnd = getScenarioEndTime(scenarios.load);
    const aiConcurrencyStart = getScenarioStartTime(scenarios.ai_concurrency);

    expect(aiConcurrencyStart).toBeGreaterThanOrEqual(loadEnd);
  });
});