import { describe, expect, it } from 'vitest';
import { PROVIDER_LABELS } from '../src/lib/constants';
import { describeAllFailed, FAILURE_REASONS } from '../src/lib/errors';
import { AllProvidersFailedError, type FailureKind, type ProviderFailure, type ProviderId } from '../src/lib/types';

const ALL_PROVIDERS: ProviderId[] = ['pollinations', 'huggingface-space', 'pollinations-key', 'huggingface-key'];

function failed(failures: ProviderFailure[]): AllProvidersFailedError {
  return new AllProvidersFailedError(failures);
}

describe('Arabic error messages', () => {
  it('has a non-empty Arabic reason for every failure kind', () => {
    const kinds: FailureKind[] = [
      'rate-limit',
      'quota',
      'auth',
      'network',
      'timeout',
      'server',
      'bad-response',
      'cancelled',
    ];
    for (const kind of kinds) {
      const reason = FAILURE_REASONS[kind];
      expect(reason.length).toBeGreaterThan(10);
      expect(/[\u0600-\u06FF]/.test(reason)).toBe(true);
    }
  });

  it('has an Arabic label for every provider', () => {
    for (const id of ALL_PROVIDERS) {
      expect(PROVIDER_LABELS[id].length).toBeGreaterThan(0);
    }
  });

  it('reports a network hint when every provider is unreachable', () => {
    const report = describeAllFailed(
      failed([
        { providerId: 'pollinations', kind: 'network', message: 'Failed to fetch' },
        { providerId: 'huggingface-space', kind: 'network', message: 'Failed to fetch' },
      ]),
    );
    expect(report.title).toBe('تعذّر توليد الصورة');
    expect(report.message).toContain('الإنترنت');
    expect(report.details).toHaveLength(2);
    expect(report.details[0]).toContain('Pollinations');
    expect(report.details[1]).toContain('Hugging Face');
  });

  it('reports crowding when providers are rate-limited or out of quota', () => {
    const report = describeAllFailed(
      failed([
        { providerId: 'pollinations', kind: 'rate-limit', message: 'FREE_LIMIT' },
        { providerId: 'huggingface-space', kind: 'quota', message: 'GPU quota' },
      ]),
    );
    expect(report.message).toContain('مزدحمة');
    expect(report.details.join(' ')).toContain('الحصة المجانية');
  });

  it('points to the advanced key section when a key is rejected', () => {
    const report = describeAllFailed(
      failed([
        { providerId: 'huggingface-key', kind: 'auth', message: '401' },
        { providerId: 'pollinations', kind: 'network', message: 'offline' },
      ]),
    );
    expect(report.message).toContain('متقدم');
  });

  it('handles server and timeout failures and removes duplicate details', () => {
    const report = describeAllFailed(
      failed([
        { providerId: 'pollinations', kind: 'server', message: '500' },
        { providerId: 'pollinations', kind: 'server', message: '500 again' },
        { providerId: 'huggingface-space', kind: 'timeout', message: 'slow' },
      ]),
    );
    expect(report.message).toContain('وقتاً أطول');
    expect(report.details).toHaveLength(2);

    const serverOnly = describeAllFailed(
      failed([
        { providerId: 'pollinations', kind: 'server', message: '500' },
        { providerId: 'huggingface-space', kind: 'server', message: '503' },
      ]),
    );
    expect(serverOnly.message).toContain('مشكلة مؤقتة');
  });

  it('falls back to a generic Arabic message for unknown failures', () => {
    const report = describeAllFailed(failed([{ providerId: 'pollinations', kind: 'bad-response', message: 'weird' }]));
    expect(report.title).toBe('تعذّر توليد الصورة');
    expect(report.message.length).toBeGreaterThan(10);
    expect(report.details[0]).toContain('رداً غير متوقع');
  });
});
