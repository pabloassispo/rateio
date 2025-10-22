const PIX_KEY_REGEX = /^(?:(?:\+?\d{1,3})?\d{10,11}|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|[0-9a-fA-F]{32}|[\w.-]{10,140})$/;

export function isValidPixKey(key: string): boolean {
  if (!key) {
    return false;
  }
  return PIX_KEY_REGEX.test(key.trim());
}
