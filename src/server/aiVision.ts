/** Preserve image parts when adapting Gemini-shaped content for a chat gateway. */
export function gatewayUserContent(contents: unknown, fallbackText: string): string | Record<string, unknown>[] {
  const parts: Record<string, unknown>[] = [];
  let hasImages = false;
  function visit(value: any) {
    if (typeof value === 'string') { parts.push({ type: 'text', text: value }); return; }
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== 'object') return;
    if (typeof value.text === 'string') parts.push({ type: 'text', text: value.text });
    if (value.inlineData && typeof value.inlineData.data === 'string' && /^image\/(jpeg|png|webp)$/.test(value.inlineData.mimeType)) {
      hasImages = true;
      parts.push({ type: 'image_url', image_url: { url: `data:${value.inlineData.mimeType};base64,${value.inlineData.data}`, detail: 'high' } });
    }
    if (value.parts) visit(value.parts);
  }
  visit(contents);
  return hasImages ? parts : fallbackText;
}
