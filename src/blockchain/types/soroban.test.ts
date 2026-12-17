import { describe, it, expectTypeOf } from 'vitest';
import type {
  ContractSimulationResult,
  ContractInvocationResult,
  WasmDeploymentResult,
} from './soroban';

describe('soroban types', () => {
  describe('ContractSimulationResult', () => {
    it('types cost fields as strings', () => {
      const result: ContractSimulationResult = {
        success: true,
        cost: {
          cpuInstructions: '1000000',
          memoryBytes: '2048',
        },
      };

      expectTypeOf(result.cost.cpuInstructions).toEqualTypeOf<string>();
      expectTypeOf(result.cost.memoryBytes).toEqualTypeOf<string>();
    });

    it('accepts optional error and events fields', () => {
      const withError: ContractSimulationResult = {
        success: false,
        cost: {
          cpuInstructions: '0',
          memoryBytes: '0',
        },
        error: 'simulation failed',
      };

      const withEvents: ContractSimulationResult = {
        success: true,
        cost: {
          cpuInstructions: '1000000',
          memoryBytes: '2048',
        },
        events: [],
      };

      expectTypeOf(withError.error).toEqualTypeOf<string | undefined>();
      expectTypeOf(withEvents.events).toEqualTypeOf<unknown[] | undefined>();
    });
  });

  describe('ContractInvocationResult', () => {
    it('accepts optional fields as declared', () => {
      const minimal: ContractInvocationResult = {
        success: true,
      };

      const full: ContractInvocationResult = {
        success: true,
        transactionHash: 'abc123',
        result: 'ok',
        events: [],
        error: 'boom',
        errorType: 'contract',
      };

      expectTypeOf(minimal.transactionHash).toEqualTypeOf<string | undefined>();
      expectTypeOf(minimal.result).toEqualTypeOf<unknown>();
      expectTypeOf(minimal.events).toEqualTypeOf<unknown[] | undefined>();
      expectTypeOf(minimal.error).toEqualTypeOf<string | undefined>();
      expectTypeOf(minimal.errorType).toEqualTypeOf<string | undefined>();
      expectTypeOf(full.transactionHash).toEqualTypeOf<string | undefined>();
    });
  });

  describe('WasmDeploymentResult', () => {
    it('accepts optional fields as declared', () => {
      const minimal: WasmDeploymentResult = {
        success: true,
      };

      const full: WasmDeploymentResult = {
        success: true,
        contractId: 'CABC123',
        wasmHash: 'deadbeef',
        transactionHash: 'abc123',
        error: 'deploy failed',
        errorType: 'wasm',
      };

      expectTypeOf(minimal.contractId).toEqualTypeOf<string | undefined>();
      expectTypeOf(minimal.wasmHash).toEqualTypeOf<string | undefined>();
      expectTypeOf(minimal.transactionHash).toEqualTypeOf<string | undefined>();
      expectTypeOf(minimal.error).toEqualTypeOf<string | undefined>();
      expectTypeOf(minimal.errorType).toEqualTypeOf<string | undefined>();
      expectTypeOf(full.contractId).toEqualTypeOf<string | undefined>();
    });
  });
});