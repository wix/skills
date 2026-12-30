'use strict';

const { ProbeError } = require('./errors');

function normalizeUrl(inputUrl) {
  if (typeof inputUrl !== 'string' || inputUrl.trim() === '') {
    throw new ProbeError('invalid_url', 'URL is required', { inputUrl });
  }

  const trimmed = inputUrl.trim();
  let parsed;

  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ProbeError('invalid_url', 'URL must be a valid absolute URL', { inputUrl: trimmed });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ProbeError('invalid_url', 'URL must use http or https', { inputUrl: trimmed });
  }

  parsed.hash = '';

  const explicitPath = parsed.pathname !== '/' || parsed.search !== '';
  const originUrl = new URL(parsed.origin);

  return {
    inputUrl: trimmed,
    normalizedUrl: explicitPath ? parsed.toString() : originUrl.toString(),
    origin: originUrl.toString(),
    explicitPath,
  };
}

module.exports = {
  normalizeUrl,
};
