import { describe, expect, expectTypeOf, it } from 'vitest';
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

describe('WasmDeploymentResult type contract', () => {
  it('allows a success result with contractId, wasmHash and transactionHash', () => {
    const success: WasmDeploymentResult = {
      success: true,
      contractId: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM',
      wasmHash: 'a'.repeat(64),
      transactionHash: 'b'.repeat(64),
    };

    expect(success.success).toBe(true);
    expect(success.contractId).toBeDefined();
    expect(success.wasmHash).toBeDefined();
    expect(success.transactionHash).toBeDefined();
    expect(success.error).toBeUndefined();

    expectTypeOf(success.contractId).toEqualTypeOf<string | undefined>();
    expectTypeOf(success.wasmHash).toEqualTypeOf<string | undefined>();
    expectTypeOf(success.transactionHash).toEqualTypeOf<string | undefined>();
    expectTypeOf(success.error).toEqualTypeOf<string | undefined>();
  });

  it('allows a failure result with error and without contractId or transactionHash', () => {
    const failure: WasmDeploymentResult = {
      success: false,
      error: 'Deployment failed',
    };

    expect(failure.success).toBe(false);
    expect(failure.error).toBe('Deployment failed');
    expect(failure.contractId).toBeUndefined();
    expect(failure.wasmHash).toBeUndefined();
    expect(failure.transactionHash).toBeUndefined();

    expectTypeOf(failure.error).toEqualTypeOf<string | undefined>();
    expectTypeOf(failure.contractId).toEqualTypeOf<string | undefined>();
    expectTypeOf(failure.transactionHash).toEqualTypeOf<string | undefined>();
  });

  it('keeps contractId, wasmHash, transactionHash and error optional', () => {
    const minimalSuccess: WasmDeploymentResult = { success: true };
    const minimalFailure: WasmDeploymentResult = { success: false };

    expect(minimalSuccess.success).toBe(true);
    expect(minimalSuccess.contractId).toBeUndefined();
    expect(minimalSuccess.wasmHash).toBeUndefined();
    expect(minimalSuccess.transactionHash).toBeUndefined();
    expect(minimalSuccess.error).toBeUndefined();

    expect(minimalFailure.success).toBe(false);
    expect(minimalFailure.error).toBeUndefined();

    expectTypeOf<WasmDeploymentResult['contractId']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<WasmDeploymentResult['wasmHash']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<WasmDeploymentResult['transactionHash']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<WasmDeploymentResult['error']>().toEqualTypeOf<string | undefined>();
  });

  it('requires the success field', () => {
    expectTypeOf<WasmDeploymentResult['success']>().toEqualTypeOf<boolean>();

    // @ts-expect-error - success is a required field
    const missingSuccess: WasmDeploymentResult = {
      contractId: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM',
    };

    expect(missingSuccess).toBeDefined();
  });

  it('rejects non-string values for optional fields', () => {
    // @ts-expect-error - contractId must be a string when provided
    const invalidContractId: WasmDeploymentResult = { success: true, contractId: 123 };
    // @ts-expect-error - wasmHash must be a string when provided
    const invalidWasmHash: WasmDeploymentResult = { success: true, wasmHash: 123 };
    // @ts-expect-error - transactionHash must be a string when provided
    const invalidTransactionHash: WasmDeploymentResult = { success: true, transactionHash: 123 };
    // @ts-expect-error - error must be a string when provided
    const invalidError: WasmDeploymentResult = { success: false, error: 123 };

    expect(invalidContractId).toBeDefined();
    expect(invalidWasmHash).toBeDefined();
    expect(invalidTransactionHash).toBeDefined();
    expect(invalidError).toBeDefined();
  });
});