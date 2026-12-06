const jwt = require("jsonwebtoken");
const User = require("../models/User");

const normalizeRole = (role) => (role === "equipment" ? "equipment_owner" : role);

const extractToken = (req) => {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  if (req.cookies?.agrolink_token) {
    return req.cookies.agrolink_token;
  }
  return null;
};

// Verifies the Bearer/cookie token, loads the user fresh from MongoDB (so deactivated accounts,
// logout revocations, and password changes take effect immediately) and attaches it as req.user.
const protect = async (req, res, next) => {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ success: false, message: "Not authorized - no token" });
    }
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
      const expired = error.name === "TokenExpiredError";
      return res.status(401).json({
        success: false,
        code: expired ? "TOKEN_EXPIRED" : "TOKEN_INVALID",
        message: expired ? "Session expired. Please log in again." : "Invalid token",
      });
    }

    const user = await User.findById(decoded.id).select("-password");
    if (!user || !user.isActive) {
      return res.status(401).json({ success: false, code: "USER_INACTIVE", message: "User not found or inactive" });
    }
    if ((decoded.tv ?? 0) !== (user.tokenVersion ?? 0)) {
      return res.status(401).json({ success: false, code: "TOKEN_REVOKED", message: "Session is no longer valid. Please log in again." });
    }

    user.role = normalizeRole(user.role);
    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
};

const authorize = (...roles) => (req, res, next) => {
  const userRole = normalizeRole(req.user?.role);
  if (!req.user || !roles.includes(userRole)) {
    return res.status(403).json({ success: false, message: `Role ${userRole || "unknown"} not authorized` });
  }
  return next();
};

module.exports = { protect, authorize, normalizeRole };
