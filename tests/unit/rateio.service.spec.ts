import { calculateProgress } from '../../src/services/rateio.service.js';

describe('calculateProgress', () => {
  it('returns zero when there are no participants', () => {
    const result = calculateProgress([], 10000);
    expect(result.contributed_cents).toBe(0);
    expect(result.progress_percentage).toBe(0);
  });

  it('caps progress at 100%', () => {
    const result = calculateProgress(
      [
        { contributed_cents: 6000 } as any,
        { contributed_cents: 6000 } as any
      ],
      10000
    );

    expect(result.contributed_cents).toBe(12000);
    expect(result.progress_percentage).toBe(100);
  });

  it('calculates percentage correctly', () => {
    const result = calculateProgress(
      [
        { contributed_cents: 2000 } as any,
        { contributed_cents: 3000 } as any
      ],
      10000
    );

    expect(result.contributed_cents).toBe(5000);
    expect(result.progress_percentage).toBe(50);
  });
});
