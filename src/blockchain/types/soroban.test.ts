import { describe, expect, it } from 'vitest';
import type {
  ContractInvocationResult,
  ContractSimulationResult,
  WasmDeploymentResult,
} from './soroban';

describe('Soroban contract result types', () => {
  it('constructs a successful ContractSimulationResult with cost fields', () => {
    const result: ContractSimulationResult = {
      success: true,
      cost: {
        cpuInstructions: 1_000_000,
        memoryBytes: 2_048,
      },
      minResourceFee: '1000',
    };

    expect(result.success).toBe(true);
    expect(result.cost).toBeDefined();
    expect(result.cost?.cpuInstructions).toBe(1_000_000);
    expect(result.cost?.memoryBytes).toBe(2_048);
    expect(result.minResourceFee).toBe('1000');
  });

  it('accepts optional result, error and event fields on a ContractSimulationResult', () => {
    const withResult: ContractSimulationResult = {
      success: true,
      result: 'AAAA',
      events: ['event-1'],
    };

    const withoutOptional: ContractSimulationResult = {
      success: false,
      error: 'simulation failed',
    };

    expect(withResult.result).toBe('AAAA');
    expect(withResult.events).toEqual(['event-1']);
    expect(withoutOptional.error).toBe('simulation failed');
    expect(withoutOptional.result).toBeUndefined();
  });

  it('constructs a failed ContractInvocationResult with error and errorType', () => {
    const result: ContractInvocationResult = {
      success: false,
      error: 'HostError: contract trapped',
      errorType: 'HostError',
    };

    expect(result.success).toBe(false);
    expect(result.error).toBe('HostError: contract trapped');
    expect(result.errorType).toBe('HostError');
    expect(result.transactionHash).toBeUndefined();
  });

  it('constructs a successful ContractInvocationResult with a transaction hash', () => {
    const result: ContractInvocationResult = {
      success: true,
      transactionHash: 'a'.repeat(64),
      result: 'AAAA',
    };

    expect(result.success).toBe(true);
    expect(result.transactionHash).toBe('a'.repeat(64));
    expect(result.result).toBe('AAAA');
    expect(result.error).toBeUndefined();
    expect(result.errorType).toBeUndefined();
  });

  it('accepts optional event fields on a ContractInvocationResult', () => {
    const result: ContractInvocationResult = {
      success: true,
      transactionHash: 'b'.repeat(64),
      events: ['event-1', 'event-2'],
    };

    expect(result.events).toEqual(['event-1', 'event-2']);
  });

  it('constructs a WasmDeploymentResult matching its declared shape', () => {
    const result: WasmDeploymentResult = {
      success: true,
      wasmHash: 'c'.repeat(64),
      transactionHash: 'd'.repeat(64),
    };

    expect(result.success).toBe(true);
    expect(result.wasmHash).toBe('c'.repeat(64));
    expect(result.transactionHash).toBe('d'.repeat(64));
  });
});