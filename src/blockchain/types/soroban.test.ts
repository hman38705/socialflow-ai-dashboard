import { ContractCallType, ContractInvocationParams } from './soroban';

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