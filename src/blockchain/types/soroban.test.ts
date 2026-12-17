import { describe, expect, it, expectTypeOf } from 'vitest';
import { xdr } from '@stellar/stellar-sdk';
import {
  ContractCallType,
  ContractInvocationParams,
  ContractSimulationResult,
  ContractInvocationResult,
  WasmDeploymentResult,
} from './soroban';
import type { SorobanConfig } from './soroban';

type AssertRequired<T, K extends keyof T> = {} extends Pick<T, K> ? never : true;

const _rpcUrlRequired: AssertRequired<SorobanConfig, 'rpcUrl'> = true;
const _networkPassphraseRequired: AssertRequired<SorobanConfig, 'networkPassphrase'> = true;
const _contractIdRequired: AssertRequired<ContractInvocationParams, 'contractId'> = true;
const _methodRequired: AssertRequired<ContractInvocationParams, 'method'> = true;

describe('SorobanConfig', () => {
  it('constructs a valid config and exposes both required fields', () => {
    const config: SorobanConfig = {
      rpcUrl: 'https://soroban-testnet.stellar.org',
      networkPassphrase: 'Test SDF Network ; September 2015',
    };

    expect(config.rpcUrl).toBe('https://soroban-testnet.stellar.org');
    expect(config.networkPassphrase).toBe('Test SDF Network ; September 2015');
  });
});

describe('ContractInvocationParams', () => {
  it('constructs valid invocation params and exposes its fields', () => {
    const params: ContractInvocationParams = {
      contractId: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
      method: 'transfer',
      args: [] as xdr.ScVal[],
    };

    expect(params.contractId).toBe('CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC');
    expect(params.method).toBe('transfer');
    expect(params.args).toEqual([]);
  });
});

describe('ContractCallType', () => {
  it('has the expected string values', () => {
    expect(ContractCallType.READ_ONLY).toBe('READ_ONLY');
    expect(ContractCallType.STATE_CHANGING).toBe('STATE_CHANGING');
  });

  it('has distinct values', () => {
    expect(ContractCallType.READ_ONLY).not.toBe(ContractCallType.STATE_CHANGING);
  });

  it('exposes exactly the expected keys and values', () => {
    const keys = Object.keys(ContractCallType).filter((key) =>
      Number.isNaN(Number(key)),
    );
    const values = keys.map(
      (key) => ContractCallType[key as keyof typeof ContractCallType],
    );

    expect(keys.sort()).toEqual(['READ_ONLY', 'STATE_CHANGING']);
    expect(values.sort()).toEqual(['READ_ONLY', 'STATE_CHANGING']);
  });

  it('can be used as an exhaustive discriminant over ContractInvocationParams', () => {
    type ParamsWithCallType = ContractInvocationParams & {
      callType: ContractCallType;
    };

    const describeCall = (params: ParamsWithCallType): string => {
      switch (params.callType) {
        case ContractCallType.READ_ONLY:
          return 'simulate';
        case ContractCallType.STATE_CHANGING:
          return 'submit';
        default: {
          const exhaustiveCheck: never = params.callType;
          throw new Error(`Unexpected call type: ${String(exhaustiveCheck)}`);
        }
      }
    };

    const readOnlyParams = {
      callType: ContractCallType.READ_ONLY,
    } as ParamsWithCallType;
    const stateChangingParams = {
      callType: ContractCallType.STATE_CHANGING,
    } as ParamsWithCallType;

    expect(describeCall(readOnlyParams)).toBe('simulate');
    expect(describeCall(stateChangingParams)).toBe('submit');
  });
});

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
});