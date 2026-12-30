'use strict';

class ProbeError extends Error {
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'ProbeError';
    this.code = code;
    this.inputUrl = options.inputUrl;
    this.details = options.details;
    this.warnings = options.warnings || [];
  }

  toJSON() {
    const payload = {
      schemaVersion: 1,
      status: 'error',
      error: {
        code: this.code,
        message: this.message,
      },
    };

    if (this.inputUrl !== undefined) {
      payload.inputUrl = this.inputUrl;
    }

    if (this.details !== undefined) {
      payload.details = this.details;
    }

    if (this.warnings.length > 0) {
      payload.warnings = this.warnings;
    }

    return payload;
  }
}

module.exports = {
  ProbeError,
};
