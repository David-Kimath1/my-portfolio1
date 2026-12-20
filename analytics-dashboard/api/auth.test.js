const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const authHandler = require("./auth.js");
const { SESSION_COOKIE, createSessionToken, getAuthConfiguration } = require("../lib/session.js");

const originalEnv = {
    appsScriptUrl: process.env.APPS_SCRIPT_URL,
    adminToken: process.env.ANALYTICS_ADMIN_TOKEN,
    username: process.env.ANALYTICS_DASHBOARD_USER,
    password: process.env.ANALYTICS_DASHBOARD_PASSWORD,
    sessionSecret: process.env.ANALYTICS_SESSION_SECRET,
    rpId: process.env.WEBAUTHN_RP_ID,
    origin: process.env.WEBAUTHN_ORIGIN
};
const originalFetch = global.fetch;
const testUsername = "portfolio-owner";
const testPassword = "correct horse battery staple";
const testAdminToken = "d".repeat(64);
const testOrigin = "https://my-portfolio1-analytics-dashboard.vercel.app";

function createResponse() {
    return {
        statusCode: 0,
        headers: {},
        body: "",
        setHeader(name, value) {
            this.headers[name] = value;
        },
        end(body) {
            this.body = body;
        }
    };
}

function configure() {
    process.env.APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-deployment/exec";
    process.env.ANALYTICS_ADMIN_TOKEN = testAdminToken;
    process.env.ANALYTICS_DASHBOARD_USER = testUsername;
    process.env.ANALYTICS_DASHBOARD_PASSWORD = testPassword;
    process.env.ANALYTICS_SESSION_SECRET = "session-secret-".repeat(4);
    process.env.WEBAUTHN_RP_ID = "my-portfolio1-analytics-dashboard.vercel.app";
    process.env.WEBAUTHN_ORIGIN = testOrigin;
}

function sessionHeaders() {
    return {
        origin: testOrigin,
        cookie: `${SESSION_COOKIE}=${createSessionToken("recovery", getAuthConfiguration())}`
    };
}

afterEach(() => {
    const variables = [
        ["APPS_SCRIPT_URL", originalEnv.appsScriptUrl],
        ["ANALYTICS_ADMIN_TOKEN", originalEnv.adminToken],
        ["ANALYTICS_DASHBOARD_USER", originalEnv.username],
        ["ANALYTICS_DASHBOARD_PASSWORD", originalEnv.password],
        ["ANALYTICS_SESSION_SECRET", originalEnv.sessionSecret],
        ["WEBAUTHN_RP_ID", originalEnv.rpId],
        ["WEBAUTHN_ORIGIN", originalEnv.origin]
    ];
    for (const [name, value] of variables) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
    }
    global.fetch = originalFetch;
});

test("recovery sign-in issues an HTTP-only session cookie without echoing credentials", async () => {
    configure();
    global.fetch = async (_url, options) => {
        const payload = new URLSearchParams(options.body);
        assert.equal(payload.get("action"), "recordDashboardRecoveryAttempt");
        assert.equal(payload.get("success"), "true");
        assert.equal(payload.has("password"), false);
        return { ok: true, text: async () => JSON.stringify({ locked: false }) };
    };
    const response = createResponse();

    await authHandler({
        method: "POST",
        headers: { origin: testOrigin },
        body: { action: "recovery-login", username: testUsername, password: testPassword }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.match(response.headers["Set-Cookie"], /HttpOnly; Secure; SameSite=Strict/);
    assert.equal(response.body.includes(testPassword), false);
});

test("incorrect recovery credentials and foreign origins are rejected", async () => {
    configure();
    global.fetch = async (_url, options) => {
        const payload = new URLSearchParams(options.body);
        assert.equal(payload.get("action"), "recordDashboardRecoveryAttempt");
        assert.equal(payload.get("success"), "false");
        return { ok: true, text: async () => JSON.stringify({ locked: false }) };
    };
    const rejectedPassword = createResponse();
    await authHandler({
        method: "POST",
        headers: { origin: testOrigin },
        body: { action: "recovery-login", username: testUsername, password: "incorrect password" }
    }, rejectedPassword);
    assert.equal(rejectedPassword.statusCode, 401);

    const rejectedOrigin = createResponse();
    await authHandler({
        method: "POST",
        headers: { origin: "https://attacker.example" },
        body: { action: "recovery-login", username: testUsername, password: testPassword }
    }, rejectedOrigin);
    assert.equal(rejectedOrigin.statusCode, 403);
});

test("passkey sign-in is unavailable until a passkey has been registered", async () => {
    configure();
    global.fetch = async (_url, options) => {
        assert.equal(new URLSearchParams(options.body).get("action"), "getDashboardPasskeys");
        return { ok: true, text: async () => JSON.stringify({ passkeys: [] }) };
    };
    const response = createResponse();

    await authHandler({
        method: "POST",
        headers: { origin: testOrigin },
        body: { action: "passkey-options" }
    }, response);

    assert.equal(response.statusCode, 409);
    assert.match(JSON.parse(response.body).message, /Use recovery login to add one/);
});

test("passkey sign-in creates a random challenge and stores it server-side", async () => {
    configure();
    const calls = [];
    global.fetch = async (_url, options) => {
        const payload = new URLSearchParams(options.body);
        calls.push(payload);
        if (payload.get("action") === "getDashboardPasskeys") {
            return {
                ok: true,
                text: async () => JSON.stringify({
                    passkeys: [{
                        id: "credential_id_123456789",
                        publicKey: "public_key_base64url_123456",
                        counter: 0,
                        transports: ["internal"],
                        label: "Laptop"
                    }]
                })
            };
        }
        return { ok: true, text: async () => JSON.stringify({ success: true }) };
    };
    const response = createResponse();

    await authHandler({
        method: "POST",
        headers: { origin: testOrigin },
        body: { action: "passkey-options" }
    }, response);

    const result = JSON.parse(response.body);
    const storedChallenge = calls.find((payload) => payload.get("action") === "createDashboardChallenge");
    assert.equal(response.statusCode, 200);
    assert.match(result.challengeId, /^[A-Za-z0-9_-]{32}$/);
    assert.equal(result.options.rpId, "my-portfolio1-analytics-dashboard.vercel.app");
    assert.equal(storedChallenge.get("challengeId"), result.challengeId);
    assert.equal(storedChallenge.get("challenge"), result.options.challenge);
    assert.equal(storedChallenge.get("purpose"), "authentication");
    assert.equal(response.body.includes(testAdminToken), false);
});

test("passkey enrollment requires a signed-in session", async () => {
    configure();
    global.fetch = async () => {
        throw new Error("Unauthenticated passkey setup must not reach Apps Script");
    };
    const response = createResponse();

    await authHandler({
        method: "POST",
        headers: { origin: testOrigin },
        body: { action: "registration-options" }
    }, response);

    assert.equal(response.statusCode, 401);
});

test("passkey management returns labels but never public keys", async () => {
    configure();
    global.fetch = async (_url, options) => {
        assert.equal(new URLSearchParams(options.body).get("action"), "getDashboardPasskeys");
        return {
            ok: true,
            text: async () => JSON.stringify({
                passkeys: [{
                    id: "credential_id_123456789",
                    publicKey: "public_key_base64url_123456",
                    counter: 1,
                    transports: ["internal"],
                    label: "Laptop",
                    createdAt: "2026-12-20T00:00:00.000Z"
                }]
            })
        };
    };
    const response = createResponse();

    await authHandler({
        method: "POST",
        headers: sessionHeaders(),
        body: { action: "list-passkeys" }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body), {
        passkeys: [{ id: "credential_id_123456789", label: "Laptop", createdAt: "2026-12-20T00:00:00.000Z" }]
    });
    assert.equal(response.body.includes("publicKey"), false);
});
