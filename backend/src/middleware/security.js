const rateLimit = require("express-rate-limit");

// Parse HTTP Cookie header without external dependencies
const parseCookies = (req, _res, next) => {
  req.cookies = {};
  const header = req.headers?.cookie;
  if (!header || typeof header !== "string") return next();
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      req.cookies[key] = decodeURIComponent(val);
    } catch {
      req.cookies[key] = val;
    }
  }
  next();
};

// Recursively sanitize objects to prevent NoSQL operator injection ($gt, $where, etc.), prototype pollution, and null bytes
const sanitizeValue = (val) => {
  if (typeof val === "string") {
    return val.replace(/\0/g, "");
  }
  if (Array.isArray(val)) {
    return val.map(sanitizeValue);
  }
  if (val && typeof val === "object") {
    const clean = {};
    for (const [k, v] of Object.entries(val)) {
      if (k.startsWith("$") || k === "__proto__" || k === "constructor" || k === "prototype") continue;
      clean[k] = sanitizeValue(v);
    }
    return clean;
  }
  return val;
};

const sanitizeInput = (req, _res, next) => {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === "object") {
    req.query = sanitizeValue(req.query);
  }
  if (req.params && typeof req.params === "object") {
    req.params = sanitizeValue(req.params);
  }
  next();
};

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.API_RATE_LIMIT) || 600,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === "test",
  message: { success: false, message: "Too many requests. Please slow down and try again shortly." },
});

const sensitiveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.SENSITIVE_RATE_LIMIT) || 90,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === "test",
  message: { success: false, message: "Too many sensitive requests. Please wait a few minutes." },
});

module.exports = { parseCookies, sanitizeInput, sanitizeValue, apiLimiter, sensitiveLimiter };
