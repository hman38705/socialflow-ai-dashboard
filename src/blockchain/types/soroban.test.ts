import { describe, expect, it } from 'vitest';
import { xdr } from '@stellar/stellar-sdk';
import type { ContractInvocationParams, SorobanConfig } from './soroban';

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