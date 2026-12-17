import { describe, expect, expectTypeOf, it } from 'vitest';
import type { WasmDeploymentResult } from './soroban';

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