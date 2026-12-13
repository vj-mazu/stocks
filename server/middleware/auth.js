const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { resolveEffectiveRole } = require('../utils/roleResolver');

// In-memory user cache — avoids DB hit on every request (30s TTL)
const userCache = new Map();
const USER_CACHE_TTL = 30 * 1000; // 30 seconds

const auth = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ error: 'Access denied. No token provided.' });
    }

    const JWT_SECRET = process.env.JWT_SECRET;
    if (!JWT_SECRET) {
      return res.status(500).json({ error: 'Server authentication configuration missing' });
    }
    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch (jwtError) {
      if (jwtError.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'Token has expired. Please login again.' });
      }
      if (jwtError.name === 'JsonWebTokenError') {
        return res.status(401).json({ error: 'Invalid token. Please login again.' });
      }
      throw jwtError;
    }

    // The token only proves WHO the user is. Their role, staff type and active
    // status are always taken from the database (cached for 30s), so demoting
    // or deactivating a user takes effect within 30 seconds, not when the
    // token expires.
    const cacheKey = decoded.userId;
    let profile = null;
    const cached = userCache.get(cacheKey);
    if (cached && Date.now() - cached.time < USER_CACHE_TTL) {
      profile = cached.profile;
    } else {
      profile = await User.findOne({
        where: { id: decoded.userId, isActive: true },
        attributes: ['id', 'username', 'role', 'staffType', 'subRole', 'fullName'],
        raw: true
      });
      if (!profile) {
        userCache.delete(cacheKey);
        return res.status(401).json({ error: 'User account not found or inactive. Please contact admin.' });
      }
      userCache.set(cacheKey, { time: Date.now(), profile });
    }

    const user = {
      ...decoded,
      username: profile.username,
      role: profile.role,
      staffType: profile.staffType || null,
      subRole: profile.subRole || null,
      fullName: profile.fullName || decoded.fullName || null
    };
    user.effectiveRole = resolveEffectiveRole(user);
    req.user = user;
    return next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    res.status(401).json({ error: 'Token is not valid.' });
  }
};

// Export cache invalidation for logout/deactivation flows
const invalidateUserCache = (userId) => {
  if (userId) userCache.delete(userId);
  else userCache.clear();
};

// Role-based authorization middleware
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Access denied. Please login.' });
    }

    const userRoles = [req.user.role, req.user.effectiveRole].filter(Boolean);
    if (userRoles.includes('ceo')) {
      userRoles.push('manager');
    }
    if (userRoles.includes('md')) {
      userRoles.push('admin');
    }
    if (!roles.some(role => userRoles.includes(role))) {
      return res.status(403).json({ error: 'Access denied. Insufficient permissions.' });
    }

    next();
  };
};

module.exports = { auth, authorize, invalidateUserCache };
