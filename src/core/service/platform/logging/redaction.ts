let secrets: string[] = [];

/** Exact configured credentials also get removed from otherwise curated metadata. */
export function setLogSecrets(values: (string | undefined)[]) {
  secrets = values.filter((value): value is string => !!value);
}

export function sensitiveField(key: string) {
  return /token|secret|password|passphrase|authorization|cookie|prompt|body|(?:api|private)[_-]?key|credential/i.test(
    key,
  );
}

/** Redact before limiting the text so a cut cannot expose part of a credential. */
export function redactText(value: string) {
  let result = value;

  for (const secret of secrets) {
    result = result.replaceAll(secret, "[redacted]");
  }

  return result.replace(/Bearer\s+[^\s]+/gi, "Bearer [redacted]");
}
