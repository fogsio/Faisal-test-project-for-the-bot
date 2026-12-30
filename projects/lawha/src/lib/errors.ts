import { PROVIDER_LABELS } from './constants';
import { AllProvidersFailedError, type FailureKind, type ProviderFailure } from './types';

/** Short Arabic reason for one failed provider. */
export const FAILURE_REASONS: Record<FailureKind, string> = {
  'rate-limit': 'الخدمة المجانية مزدحمة الآن أو تسمح بعدد محدود من الصور كل فترة.',
  quota: 'انتهت الحصة المجانية لهذه الخدمة مؤقتاً.',
  auth: 'المفتاح غير صالح أو انتهت صلاحيته.',
  network: 'تعذّر الوصول إلى الخدمة. قد يكون الاتصال ضعيفاً أو محجوباً.',
  timeout: 'لم ترد الخدمة في الوقت المحدد.',
  server: 'الخدمة متوقفة مؤقتاً أو حدث خطأ عندها.',
  'bad-response': 'أرسلت الخدمة رداً غير متوقع.',
  cancelled: 'تم الإلغاء.',
};

export interface FailureReport {
  title: string;
  message: string;
  details: string[];
}

/** Turns the provider failures into one clear Arabic report for the UI. */
export function describeAllFailed(error: AllProvidersFailedError): FailureReport {
  const failures = error.failures;
  const unique = new Map<string, ProviderFailure>();
  for (const failure of failures) {
    const key = `${failure.providerId}:${failure.kind}`;
    if (!unique.has(key)) unique.set(key, failure);
  }
  const list = [...unique.values()];
  const details = list.map((failure) => `${PROVIDER_LABELS[failure.providerId] ?? failure.providerId}: ${FAILURE_REASONS[failure.kind]}`);

  let message = 'حدث خطأ غير متوقع. أعد المحاولة بعد قليل.';
  if (list.length > 0 && list.every((failure) => failure.kind === 'network')) {
    message = 'تعذّر الاتصال بخدمات التوليد. تحقّق من اتصالك بالإنترنت ثم أعد المحاولة.';
  } else if (list.some((failure) => failure.kind === 'auth')) {
    message = 'المفتاح المحفوظ في «متقدم» غير صالح. صحّحه أو امسحه، أو استخدم الوضع المجاني.';
  } else if (list.some((failure) => failure.kind === 'rate-limit' || failure.kind === 'quota')) {
    message = 'الخدمات المجانية مزدحمة أو وصلت حدّها الآن. انتظر قليلاً ثم أعد المحاولة، أو جرّب محرّكاً آخر.';
  } else if (list.some((failure) => failure.kind === 'timeout')) {
    message = 'استغرقت الخدمة وقتاً أطول من اللازم. أعد المحاولة، أو جرّب محرّكاً آخر.';
  } else if (list.every((failure) => failure.kind === 'server')) {
    message = 'خدمات التوليد المجانية تواجه مشكلة مؤقتة. أعد المحاولة بعد قليل.';
  }

  return { title: 'تعذّر توليد الصورة', message, details };
}
