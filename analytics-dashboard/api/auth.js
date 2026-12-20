const crypto = require("node:crypto");
const { callAppsScript, getAppsScriptUrl } = require("../lib/apps-script");
const {
    clearSessionCookie,
    getAuthConfiguration,
    getSession,
    hasExpectedOrigin,
    isValidRecoveryCredentials,
    setSessionCookie
} = require("../lib/session");

function respond(res, statusCode, payload) {
    res.statusCode = statusCode;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.end(JSON.stringify(payload));
}

function parseBody(body) {
    if (typeof body === "string") {
        try {
            body = JSON.parse(body);
        } catch {
            return null;
        }
    }
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
}

function validOptionsConfiguration(config) {
    return Boolean(
        config &&
        process.env.ANALYTICS_ADMIN_TOKEN &&
        process.env.ANALYTICS_ADMIN_TOKEN.length >= 32 &&
        getAppsScriptUrl()
    );
}

function requireSession(req, res, config) {
    if (!getSession(req, config)) {
        respond(res, 401, { message: "Sign in to continue." });
        return false;
    }
    return true;
}

async function loadPasskeys() {
    const result = await callAppsScript("getDashboardPasskeys");
    if (!Array.isArray(result.passkeys)) throw new Error("Stored dashboard passkeys are invalid.");
    return result.passkeys;
}

async function storeChallenge(purpose, challenge) {
    const challengeId = crypto.randomBytes(24).toString("base64url");
    await callAppsScript("createDashboardChallenge", { challengeId, challenge, purpose });
    return challengeId;
}

async function consumeChallenge(challengeId, purpose) {
    if (typeof challengeId !== "string" || !/^[A-Za-z0-9_-]{20,80}$/.test(challengeId)) {
        return null;
    }
    let result;
    try {
        result = await callAppsScript("consumeDashboardChallenge", { challengeId, purpose });
    } catch (error) {
        if (/challenge expired/i.test(error.message)) return null;
        throw error;
    }
    return typeof result.challenge === "string" ? result.challenge : null;
}

async function authHandler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return respond(res, 405, { message: "Method not allowed." });
    }

    const config = getAuthConfiguration();
    if (!validOptionsConfiguration(config)) {
        console.error("Dashboard authentication is missing valid server configuration.");
        return respond(res, 500, { message: "Dashboard authentication is not configured." });
    }
    if (!hasExpectedOrigin(req, config)) {
        return respond(res, 403, { message: "Requests must come from the dashboard." });
    }

    const data = parseBody(req.body);
    if (!data || typeof data.action !== "string") {
        return respond(res, 400, { message: "Invalid authentication request." });
    }

    if (data.action === "recovery-login") {
        const validCredentials = isValidRecoveryCredentials(data.username, data.password, config);
        try {
            const attempt = await callAppsScript("recordDashboardRecoveryAttempt", { success: validCredentials });
            if (attempt.locked) {
                res.setHeader("Retry-After", String(attempt.retryAfter));
                return respond(res, 429, { message: "Too many recovery attempts. Wait a little, then try again." });
            }
        } catch (error) {
            console.error("Recovery sign-in could not be checked:", error?.message || "Unknown error");
            return respond(res, 502, { message: "Recovery sign-in is temporarily unavailable." });
        }
        if (!validCredentials) {
            return respond(res, 401, { message: "Those recovery credentials were not accepted." });
        }
        setSessionCookie(res, "recovery", config);
        return respond(res, 200, { authenticated: true, method: "recovery" });
    }

    if (data.action === "logout") {
        clearSessionCookie(res);
        return respond(res, 200, { authenticated: false });
    }

    try {
        const { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } =
            await import("@simplewebauthn/server");

        if (data.action === "passkey-options") {
            const passkeys = await loadPasskeys();
            if (!passkeys.length) {
                return respond(res, 409, { message: "No passkey is registered yet. Use recovery login to add one." });
            }
            const options = await generateAuthenticationOptions({
                rpID: config.rpId,
                allowCredentials: passkeys.map((passkey) => ({
                    id: passkey.id,
                    transports: passkey.transports
                })),
                userVerification: "required"
            });
            const challengeId = await storeChallenge("authentication", options.challenge);
            return respond(res, 200, { options, challengeId });
        }

        if (data.action === "passkey-verify") {
            const challenge = await consumeChallenge(data.challengeId, "authentication");
            if (!challenge || !data.response || typeof data.response.id !== "string") {
                return respond(res, 401, { message: "Passkey sign-in expired or was invalid. Try again." });
            }
            const passkeys = await loadPasskeys();
            const passkey = passkeys.find((item) => item.id === data.response.id);
            if (!passkey) return respond(res, 401, { message: "That passkey is not registered for this dashboard." });

            let verification;
            try {
                verification = await verifyAuthenticationResponse({
                    response: data.response,
                    expectedChallenge: challenge,
                    expectedOrigin: config.origin,
                    expectedRPID: config.rpId,
                    credential: {
                        id: passkey.id,
                        publicKey: Buffer.from(passkey.publicKey, "base64url"),
                        counter: passkey.counter,
                        transports: passkey.transports
                    },
                    requireUserVerification: true
                });
            } catch {
                return respond(res, 401, { message: "Passkey verification failed. Try again or use recovery login." });
            }
            if (!verification.verified) {
                return respond(res, 401, { message: "Passkey verification failed. Try again or use recovery login." });
            }

            await callAppsScript("saveDashboardPasskey", {
                passkey: {
                    ...passkey,
                    counter: verification.authenticationInfo.newCounter
                }
            });
            setSessionCookie(res, "passkey", config);
            return respond(res, 200, { authenticated: true, method: "passkey" });
        }

        if (data.action === "registration-options") {
            if (!requireSession(req, res, config)) return;
            const passkeys = await loadPasskeys();
            const options = await generateRegistrationOptions({
                rpName: "Portfolio Analytics",
                rpID: config.rpId,
                userID: Buffer.from(config.username, "utf8"),
                userName: config.username,
                userDisplayName: "Portfolio owner",
                attestationType: "none",
                authenticatorSelection: {
                    residentKey: "preferred",
                    userVerification: "required"
                },
                excludeCredentials: passkeys.map((passkey) => ({
                    id: passkey.id,
                    transports: passkey.transports
                }))
            });
            const challengeId = await storeChallenge("registration", options.challenge);
            return respond(res, 200, { options, challengeId });
        }

        if (data.action === "registration-verify") {
            if (!requireSession(req, res, config)) return;
            const challenge = await consumeChallenge(data.challengeId, "registration");
            if (!challenge || !data.response || typeof data.response !== "object") {
                return respond(res, 400, { message: "Passkey setup expired or was invalid. Try again." });
            }

            let verification;
            try {
                verification = await verifyRegistrationResponse({
                    response: data.response,
                    expectedChallenge: challenge,
                    expectedOrigin: config.origin,
                    expectedRPID: config.rpId,
                    requireUserVerification: true
                });
            } catch {
                return respond(res, 400, { message: "Passkey verification failed. Try setting it up again." });
            }
            if (!verification.verified || !verification.registrationInfo?.credential) {
                return respond(res, 400, { message: "Passkey verification failed. Try setting it up again." });
            }

            const credential = verification.registrationInfo.credential;
            const label = typeof data.label === "string"
                ? data.label.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80)
                : "";
            await callAppsScript("saveDashboardPasskey", {
                passkey: {
                    id: credential.id,
                    publicKey: Buffer.from(credential.publicKey).toString("base64url"),
                    counter: credential.counter,
                    transports: credential.transports || [],
                    label: label || "Device passkey"
                }
            });
            return respond(res, 201, { saved: true });
        }

        if (data.action === "list-passkeys") {
            if (!requireSession(req, res, config)) return;
            const passkeys = await loadPasskeys();
            return respond(res, 200, {
                passkeys: passkeys.map(({ id, label, createdAt }) => ({ id, label, createdAt }))
            });
        }

        if (data.action === "remove-passkey") {
            if (!requireSession(req, res, config)) return;
            if (typeof data.id !== "string") return respond(res, 400, { message: "Invalid passkey ID." });
            await callAppsScript("deleteDashboardPasskey", { id: data.id });
            return respond(res, 200, { removed: true });
        }

        return respond(res, 400, { message: "Unknown authentication action." });
    } catch (error) {
        console.error("Dashboard authentication request failed:", error?.message || "Unknown error");
        return respond(res, 502, { message: "Dashboard authentication is temporarily unavailable." });
    }
}

module.exports = authHandler;
