const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { db } = require('./db');

const SESSION_COOKIE = 'np_session';
// Keep an active browser signed in, while still requiring a fresh login after
// two weeks without activity. The 30-day cookie is renewed during use.
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;
const SESSION_IDLE_MS = 1000 * 60 * 60 * 24 * 14;
const secretPath = path.join(__dirname, '..', 'data', 'cookie_secret');

function userAgentFingerprint(userAgent) {
  const normalized = String(userAgent || '')
    .replace(/(Chrome|Chromium|Firefox|Version|Safari|Edg|OPR)\/\d+(?:\.\d+)*/gi, '$1')
    .replace(/\b\d+_\d+(?:_\d+)*\b/g, 'os-version');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

function loadCookieSecret() {
  if (process.env.NEXUSPANEL_COOKIE_SECRET) return process.env.NEXUSPANEL_COOKIE_SECRET;
  if (fs.existsSync(secretPath)) return fs.readFileSync(secretPath, 'utf8').trim();
  const secret = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(secretPath), { recursive: true });
  fs.writeFileSync(secretPath, secret, { mode: 0o600 });
  return secret;
}

const COOKIE_SECRET = loadCookieSecret();

const permissions = {
  VIEW_ONLY: 0,
  POWER_SERVERS: 5,
  VIEW_CONSOLE: 20,
  SEND_COMMANDS: 40,
  MANAGE_SERVERS: 60,
  MANAGE_FILES: 80,
  MANAGE_ADMINS: 100,
};

const capabilities = Object.freeze({
  SERVER_START: 'server.start',
  SERVER_STOP: 'server.stop',
  SERVER_RESTART: 'server.restart',
  SERVER_KILL: 'server.kill',
  CONSOLE_VIEW: 'console.view',
  CONSOLE_COMMAND: 'console.command',
  SERVER_MANAGE: 'server.manage',
  SOFTWARE_MANAGE: 'software.manage',
  PROPERTIES_MANAGE: 'properties.manage',
  WHITELIST_MANAGE: 'whitelist.manage',
  PLUGINS_MANAGE: 'plugins.manage',
  FILES_MANAGE: 'files.manage',
  BACKUPS_MANAGE: 'backups.manage',
  OPTIMIZER_MANAGE: 'optimizer.manage',
  NETWORK_MANAGE: 'network.manage',
  ADMINS_MANAGE: 'admins.manage',
  SECURITY_VIEW: 'security.view',
  SETTINGS_MANAGE: 'settings.manage',
  TIMEZONE_MANAGE: 'timezone.manage',
});
const capabilityValues = new Set(Object.values(capabilities));

function normalizePermissionKeys(value) {
  if (!Array.isArray(value)) return null;
  return [...new Set(value.map((key) => String(key)).filter((key) => capabilityValues.has(key)))];
}

function permissionKeysForUser(user) {
  if (!user || user.permissions_json == null) return null;
  try {
    return normalizePermissionKeys(JSON.parse(user.permissions_json)) || [];
  } catch {
    return [];
  }
}

function hasPermission(user, permission, fallbackLevel = 0) {
  if (!user) return false;
  if (user.role === 'owner') return true;
  const keys = permissionKeysForUser(user);
  if (keys !== null) return keys.includes(permission);
  return Number(user.access_level || 0) >= Number(fallbackLevel || 0);
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const [algorithm, salt, original] = String(storedHash || '').split(':');
  if (algorithm !== 'scrypt' || !salt || !original) return false;

  const derived = crypto.scryptSync(password, salt, 64);
  const originalBuffer = Buffer.from(original, 'hex');
  return originalBuffer.length === derived.length && crypto.timingSafeEqual(originalBuffer, derived);
}

function sign(value) {
  return crypto.createHmac('sha256', COOKIE_SECRET).update(value).digest('base64url');
}

function encodeSession(id) {
  return `${id}.${sign(id)}`;
}

function decodeSession(cookieValue) {
  const [id, signature, extra] = String(cookieValue || '').split('.');
  if (!id || !signature || extra !== undefined) return null;
  const provided = Buffer.from(signature);
  const expected = Buffer.from(sign(id));
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected) ? id : null;
}

function parseCookies(header) {
  return String(header || '')
    .split(';')
    .map((item) => item.trim())
    .filter(Boolean)
    .reduce((cookies, item) => {
      const index = item.indexOf('=');
      if (index === -1) return cookies;
      const name = item.slice(0, index);
      try { cookies[name] = decodeURIComponent(item.slice(index + 1)); }
      catch { /* Malformed unrelated cookies must not invalidate a valid session. */ }
      return cookies;
    }, Object.create(null));
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    accessLevel: user.access_level,
    permissionKeys: permissionKeysForUser(user),
    expiresAt: user.expires_at || 0,
  };
}

/**
 * Password strength policy. Requires length plus a mix of character classes so
 * a 12-char all-lowercase password is rejected. Returns null when valid, or a
 * human-readable reason when not.
 */
function passwordPolicyError(password) {
  const value = String(password || '');
  if (value.length < 12) return 'Password must be at least 12 characters.';
  if (value.length > 256) return 'Password must be at most 256 characters.';
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((pattern) => pattern.test(value)).length;
  if (classes < 3) return 'Password must include at least 3 of: lowercase, uppercase, numbers, symbols.';
  if (/^(.)\1+$/.test(value)) return 'Password cannot be a single repeated character.';
  if (/^(?:password|123456|qwerty|letmein|admin|nexuspanel)/i.test(value)) return 'Password is too common.';
  return null;
}

/**
 * Email validation. Rejects control characters, whitespace, and malformed
 * addresses before they reach the database.
 */
function emailPolicyError(email) {
  const value = String(email || '').trim();
  if (!value) return 'A valid email is required.';
  if (value.length > 254) return 'Email must be at most 254 characters.';
  if (/[\s\u0000-\u001f\u007f]/.test(value)) return 'Email must not contain spaces or control characters.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'Enter a valid email address.';
  return null;
}

function createUser({ email, name, password, role = 'admin', accessLevel = 0, permissionKeys = null, expiresAt = 0 }) {
  const normalizedEmail = normalizeEmail(email);
  const emailError = emailPolicyError(normalizedEmail);
  if (emailError) throw new Error(emailError);
  const cleanName = String(name || '').trim();
  if (cleanName.length < 2) throw new Error('Name must be at least 2 characters.');
  if (cleanName.length > 100) throw new Error('Name must be at most 100 characters.');
  const passwordError = passwordPolicyError(password);
  if (passwordError) throw new Error(passwordError);

  const cleanRole = role === 'owner' ? 'owner' : 'admin';
  const cleanAccessLevel = cleanRole === 'owner' ? 100 : Math.max(0, Math.min(100, Number(accessLevel) || 0));
  const cleanPermissionKeys = cleanRole === 'owner' ? null : normalizePermissionKeys(permissionKeys);
  const cleanExpiresAt = cleanRole === 'owner' ? 0 : Math.max(0, Number(expiresAt) || 0);

  const result = db.prepare(`
    INSERT INTO users (email, name, password_hash, role, access_level, permissions_json, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    normalizedEmail,
    cleanName,
    hashPassword(password),
    cleanRole,
    cleanAccessLevel,
    cleanPermissionKeys === null ? null : JSON.stringify(cleanPermissionKeys),
    cleanExpiresAt,
  );

  return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid));
}

function createSession(userId, { userAgent = '', ip = '' } = {}) {
  const id = crypto.randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const now = Date.now();
  const userAgentHash = userAgent ? userAgentFingerprint(userAgent) : '';
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND id NOT IN (SELECT id FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 4)').run(userId, userId);
  db.prepare('INSERT INTO sessions (id, user_id, expires_at, last_seen_at, user_agent_hash, user_agent, ip) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, userId, expiresAt, now, userAgentHash, String(userAgent).slice(0, 420), String(ip).slice(0, 80));
  return encodeSession(id);
}

function clearSession(cookieValue) {
  const id = decodeSession(cookieValue);
  if (id) db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
}

function setSessionCookie(res, value, { secure = false } = {}) {
  const useSecureCookie = secure || process.env.NEXUSPANEL_SECURE_COOKIE === '1';
  const maxAge = SESSION_TTL_MS;
  const expiresDate = new Date(Date.now() + maxAge);
  
  let cookieStr = `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict`;
  if (useSecureCookie) cookieStr += '; Secure';
  cookieStr += `; Expires=${expiresDate.toUTCString()}; Max-Age=${Math.floor(maxAge / 1000)}`;
  
  res.setHeader('Set-Cookie', cookieStr);
}

function clearSessionCookie(res) {
  const cookieStr = `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0`;
  res.setHeader('Set-Cookie', cookieStr);
}

function authMiddleware(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  const sessionId = decodeSession(cookies[SESSION_COOKIE]);
  if (!sessionId) {
    if (cookies[SESSION_COOKIE]) clearSessionCookie(res);
    return next();
  }

  const row = db.prepare(`
    SELECT users.*, sessions.id AS session_id, sessions.last_seen_at AS session_last_seen_at,
      sessions.user_agent_hash AS session_user_agent_hash,
      sessions.ip AS session_ip, sessions.ip_changed_at AS session_ip_changed_at,
      sessions.expires_at AS session_expires_at
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.id = ?
  `).get(sessionId);

  const now = Date.now();
  const requestAgentHash = userAgentFingerprint(req.headers['user-agent'] || '');
  const requestIp = String(req.ip || req.socket.remoteAddress || '').slice(0, 80);
  const idleExpired = row && Number(row.session_last_seen_at || 0) && now - Number(row.session_last_seen_at) > SESSION_IDLE_MS;
  const agentMismatch = row?.session_user_agent_hash && row.session_user_agent_hash !== requestAgentHash;
  const sessionExpired = row && Number(row.session_expires_at || 0) <= now;
  const accountExpired = row && row.role !== 'owner' && Number(row.expires_at || 0) > 0 && Number(row.expires_at) <= now;
  if (accountExpired) {
    db.prepare('DELETE FROM users WHERE id = ? AND role != ?').run(row.id, 'owner');
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    clearSessionCookie(res);
  } else if (!row || sessionExpired || idleExpired || agentMismatch) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    clearSessionCookie(res);
  } else if (row) {
    req.user = row;
    const ipChanged = Boolean(row.session_ip && requestIp && row.session_ip !== requestIp);
    if (ipChanged || now - Number(row.session_last_seen_at || 0) > 5 * 60 * 1000) {
      db.prepare(`UPDATE sessions SET last_seen_at = ?, expires_at = ?,
        ip = ?, ip_changed_at = CASE WHEN ? THEN ? ELSE ip_changed_at END WHERE id = ?`)
        .run(now, now + SESSION_TTL_MS, requestIp || row.session_ip || '', ipChanged ? 1 : 0, now, sessionId);
      req.user.session_ip_changed_at = ipChanged ? now : row.session_ip_changed_at;
      setSessionCookie(res, encodeSession(sessionId), { secure: req.secure });
    }
  }
  next();
}

function authRequired(res) {
  clearSessionCookie(res);
  return res.status(401).json({ error: 'Your session expired. Sign in again.', code: 'AUTH_REQUIRED' });
}

function requireAuth(req, res, next) {
  if (!req.user) return authRequired(res);
  next();
}

function requireAccess(level) {
  return (req, res, next) => {
    if (!req.user) return authRequired(res);
    if (req.user.access_level < level) return res.status(403).json({ error: 'Not enough access.' });
    next();
  };
}

function requirePermission(permission, fallbackLevel = 0) {
  return (req, res, next) => {
    if (!req.user) return authRequired(res);
    if (!hasPermission(req.user, permission, fallbackLevel)) {
      return res.status(403).json({ error: 'This account does not have that permission.' });
    }
    next();
  };
}

// AI sessions remain subordinate to the authenticated panel login.
function panelSessionDeadline(db, id, userId) {
  const row = db.prepare('SELECT sessions.expires_at, sessions.last_seen_at, users.role FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.id = ? AND sessions.user_id = ?').get(id, userId);
  if (!row || row.role !== 'owner') return 0;
  return Math.min(Number(row.expires_at || 0), Number(row.last_seen_at || 0) + SESSION_IDLE_MS);
}

module.exports = {
  panelSessionDeadline,
  SESSION_COOKIE,
  capabilities,
  permissions,
  authMiddleware,
  clearSession,
  clearSessionCookie,
  createSession,
  createUser,
  emailPolicyError,
  hashPassword,
  hasPermission,
  normalizePermissionKeys,
  passwordPolicyError,
  parseCookies,
  permissionKeysForUser,
  publicUser,
  requireAccess,
  requireAuth,
  requirePermission,
  setSessionCookie,
  verifyPassword,
};
