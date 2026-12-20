const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const {
    SESSION_COOKIE,
    clearSessionCookie,
    createSessionToken,
    getAuthConfiguration,
    getSession,
    hasExpectedOrigin,
    isValidRecoveryCredentials,
    setSessionCookie
} = require("./session.js");

const originalEnv = {
    username: process.env.ANALYTICS_DASHBOARD_USER,
    password: process.env.ANALYTICS_DASHBOARD_PASSWORD,
    secret: process.env.ANALYTICS_SESSION_SECRET,
    rpId: process.env.WEBAUTHN_RP_ID,
    origin: process.env.WEBAUTHN_ORIGIN
};

function configure() {
    process.env.ANALYTICS_DASHBOARD_USER = "portfolio-owner";
    process.env.ANALYTICS_DASHBOARD_PASSWORD = "correct horse battery staple";
    process.env.ANALYTICS_SESSION_SECRET = "session-secret-".repeat(4);
    process.env.WEBAUTHN_RP_ID = "my-portfolio1-analytics-dashboard.vercel.app";
    process.env.WEBAUTHN_ORIGIN = "https://my-portfolio1-analytics-dashboard.vercel.app";
}

afterEach(() => {
    const variables = [
        ["ANALYTICS_DASHBOARD_USER", originalEnv.username],
        ["ANALYTICS_DASHBOARD_PASSWORD", originalEnv.password],
        ["ANALYTICS_SESSION_SECRET", originalEnv.secret],
        ["WEBAUTHN_RP_ID", originalEnv.rpId],
        ["WEBAUTHN_ORIGIN", originalEnv.origin]
    ];
    for (const [name, value] of variables) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
    }
});

test("dashboard sessions are signed, expire, and require the configured origin", () => {
    configure();
    const config = getAuthConfiguration();
    const token = createSessionToken("passkey", config, 1_800_000_000_000);
    const request = {
        headers: {
            cookie: `${SESSION_COOKIE}=${token}`,
            origin: config.origin
        }
    };

    assert.equal(getSession(request, config, 1_800_000_000_000).authMethod, "passkey");
    assert.equal(getSession(request, config, 1_900_000_000_000), null);
    assert.equal(hasExpectedOrigin(request, config), true);
    assert.equal(hasExpectedOrigin({ headers: { origin: "https://attacker.example" } }, config), false);
    assert.equal(getSession({
        headers: { cookie: `${SESSION_COOKIE}=${token.slice(0, -1)}x` }
    }, config), null);
});

test("recovery credentials are compared exactly and never required for passkey sessions", () => {
    configure();
    const config = getAuthConfiguration();

    assert.equal(isValidRecoveryCredentials("portfolio-owner", "correct horse battery staple", config), true);
    assert.equal(isValidRecoveryCredentials("portfolio-owner", "wrong password", config), false);
    assert.equal(isValidRecoveryCredentials("other-user", "correct horse battery staple", config), false);
});

test("changing recovery credentials invalidates existing sessions", () => {
    configure();
    const token = createSessionToken("recovery");
    process.env.ANALYTICS_DASHBOARD_PASSWORD = "a different recovery password";

    assert.equal(getSession({ headers: { cookie: `${SESSION_COOKIE}=${token}` } }), null);
});

test("session cookies are host-only, secure and HTTP-only", () => {
    configure();
    const headers = {};
    const response = { setHeader: (name, value) => { headers[name] = value; } };

    setSessionCookie(response, "recovery");
    assert.match(headers["Set-Cookie"], /^__Host-analytics-session=/);
    assert.match(headers["Set-Cookie"], /HttpOnly; Secure; SameSite=Strict/);

    clearSessionCookie(response);
    assert.match(headers["Set-Cookie"], /Max-Age=0/);
});
