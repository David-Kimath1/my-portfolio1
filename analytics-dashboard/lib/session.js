const crypto = require("node:crypto");

const SESSION_COOKIE = "__Host-analytics-session";
const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;

function getSessionSigningKey(config) {
    return crypto.createHmac("sha256", config.sessionSecret)
        .update(`${config.username}\0${config.password}`)
        .digest();
}

function getAuthConfiguration() {
    const username = process.env.ANALYTICS_DASHBOARD_USER;
    const password = process.env.ANALYTICS_DASHBOARD_PASSWORD;
    const sessionSecret = process.env.ANALYTICS_SESSION_SECRET;
    const rpId = process.env.WEBAUTHN_RP_ID;
    const origin = process.env.WEBAUTHN_ORIGIN;

    if (
        !username ||
        username.includes(":") ||
        Buffer.byteLength(username, "utf8") > 64 ||
        !password ||
        password.length < 16 ||
        !sessionSecret ||
        sessionSecret.length < 32
    ) {
        return null;
    }

    let parsedOrigin;
    try {
        parsedOrigin = new URL(origin);
    } catch {
        return null;
    }
    if (
        parsedOrigin.protocol !== "https:" ||
        parsedOrigin.origin !== origin ||
        parsedOrigin.hostname !== rpId ||
        !/^[a-z0-9.-]+$/.test(rpId || "")
    ) {
        return null;
    }

    return { username, password, sessionSecret, rpId, origin };
}

function timingSafeEqual(left, right) {
    const leftBuffer = Buffer.from(left);
    const rightBuffer = Buffer.from(right);
    return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function isValidRecoveryCredentials(username, password, config = getAuthConfiguration()) {
    return Boolean(
        config &&
        typeof username === "string" &&
        typeof password === "string" &&
        timingSafeEqual(username, config.username) &&
        timingSafeEqual(password, config.password)
    );
}

function createSessionToken(authMethod, config = getAuthConfiguration(), now = Date.now()) {
    if (!config || !["passkey", "recovery"].includes(authMethod)) {
        throw new Error("Dashboard session configuration is invalid.");
    }
    const payload = Buffer.from(JSON.stringify({
        username: config.username,
        authMethod,
        expiresAt: Math.floor(now / 1000) + SESSION_MAX_AGE_SECONDS
    })).toString("base64url");
    const signature = crypto.createHmac("sha256", getSessionSigningKey(config)).update(payload).digest("base64url");
    return `${payload}.${signature}`;
}

function setSessionCookie(res, authMethod, config = getAuthConfiguration()) {
    const token = createSessionToken(authMethod, config);
    res.setHeader(
        "Set-Cookie",
        `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; HttpOnly; Secure; SameSite=Strict`
    );
}

function clearSessionCookie(res) {
    res.setHeader(
        "Set-Cookie",
        `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`
    );
}

function getSession(req, config = getAuthConfiguration(), now = Date.now()) {
    if (!config || typeof req.headers?.cookie !== "string") return null;
    const prefix = `${SESSION_COOKIE}=`;
    const token = req.headers.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix))?.slice(prefix.length);
    if (!token) return null;

    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra !== undefined) return null;
    const expectedSignature = crypto.createHmac("sha256", getSessionSigningKey(config)).update(payload).digest("base64url");
    if (!timingSafeEqual(signature, expectedSignature)) return null;

    let session;
    try {
        session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    } catch {
        return null;
    }
    if (
        session.username !== config.username ||
        !["passkey", "recovery"].includes(session.authMethod) ||
        !Number.isInteger(session.expiresAt) ||
        session.expiresAt <= Math.floor(now / 1000)
    ) {
        return null;
    }
    return session;
}

function hasExpectedOrigin(req, config = getAuthConfiguration()) {
    return Boolean(config && req.headers?.origin === config.origin);
}

module.exports = {
    SESSION_COOKIE,
    clearSessionCookie,
    createSessionToken,
    getAuthConfiguration,
    getSession,
    hasExpectedOrigin,
    isValidRecoveryCredentials,
    setSessionCookie
};
