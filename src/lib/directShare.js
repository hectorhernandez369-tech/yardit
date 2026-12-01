export async function shareWithAutoCopy({ title, text = '', url = '' }, navigatorRef = globalThis.navigator) {
  const fullMessage = url && !text.includes(url) ? [text, url].filter(Boolean).join('\n\n') : text;
  let copyResult = Promise.resolve(false);
  try {
    const clipboard = navigatorRef?.clipboard;
    if (typeof clipboard?.writeText === 'function') {
      copyResult = Promise.resolve(clipboard.writeText(fullMessage)).then(() => true, () => false);
    }
  } catch { /* Clipboard restrictions must not prevent native sharing. */ }

  let nativeResult = Promise.resolve('unavailable');
  const failed = error => error?.name === 'AbortError' ? 'cancelled' : 'unavailable';
  try {
    if (typeof navigatorRef?.share === 'function') {
      // Both browser APIs run in the original click stack, before any await.
      nativeResult = Promise.resolve(navigatorRef.share({ title, text, url })).then(() => 'shared', failed);
    }
  } catch (error) { nativeResult = Promise.resolve(failed(error)); }

  const [copied, nativeStatus] = await Promise.all([copyResult, nativeResult]);
  const status = nativeStatus === 'shared' || nativeStatus === 'cancelled'
    ? nativeStatus : copied ? 'copied' : 'unavailable';
  return { status, copied };
}
