import BigNumber from 'bignumber.js';

export class BigNumberTransformer {
  to(value: BigNumber | number | string | null): string | null {
    if (value === null || value === undefined) return null;
    return new BigNumber(value).toFixed(4);
  }

  from(value: string | null): BigNumber | null {
    if (value === null || value === undefined) return null;
    return new BigNumber(value);
  }
}